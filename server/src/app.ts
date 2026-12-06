import { Hono } from 'hono';
import { auth } from './auth.ts';
import { api } from './routes.ts';

/** The whole API (Better Auth + routes). Used by the local server (index.ts) and by the Vercel function (vercel.ts). */
export const app = new Hono();
app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));
app.route('/api', api);
