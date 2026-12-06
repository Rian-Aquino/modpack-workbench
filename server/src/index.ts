import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { env } from './env.ts';
import { auth, migrateAuth } from './auth.ts';
import { migrateApp } from './db.ts';
import { seedTaxonomy } from './seed.ts';
import { api } from './routes.ts';

console.log(`[server] starting (port ${env.port}, database ${env.databasePath})…`);
await migrateAuth();
await migrateApp();
await seedTaxonomy();

const app = new Hono();
app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));
app.route('/api', api);

// In production the server itself serves the built site (npm run build → dist/)
const dist = resolve(import.meta.dirname, '../../dist');
if (env.production && existsSync(dist)) {
  const root = './dist';
  app.use('/*', serveStatic({ root }));
  app.get('*', serveStatic({ path: `${root}/index.html` }));
} else {
  // In development the site runs on Vite: whoever opens the API port is sent there
  app.get('*', (c) => (c.req.path.startsWith('/api') ? c.notFound() : c.redirect(env.baseUrl + c.req.path)));
}

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`[server] listening on http://localhost:${info.port} (site: ${env.baseUrl})`);
});
