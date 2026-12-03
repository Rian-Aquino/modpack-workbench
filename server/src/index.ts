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

console.log(`[server] iniciando (porta ${env.port}, banco ${env.databasePath})…`);
await migrateAuth();
await migrateApp();
await seedTaxonomy();

const app = new Hono();
app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));
app.route('/api', api);

// Em produção o próprio servidor entrega o site compilado (npm run build → dist/)
const dist = resolve(import.meta.dirname, '../../dist');
if (env.production && existsSync(dist)) {
  const root = './dist';
  app.use('/*', serveStatic({ root }));
  app.get('*', serveStatic({ path: `${root}/index.html` }));
} else {
  // Em desenvolvimento o site roda no Vite: quem abrir a porta da API vai para lá
  app.get('*', (c) => (c.req.path.startsWith('/api') ? c.notFound() : c.redirect(env.baseUrl + c.req.path)));
}

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`[server] ouvindo em http://localhost:${info.port} (site: ${env.baseUrl})`);
});
