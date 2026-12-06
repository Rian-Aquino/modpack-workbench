/**
 * Runs the migrations and exits: `npm run migrate`. On Vercel it runs in the build (the function doesn't migrate on
 * each cold start), against the Turso database in DATABASE_URL — only for production deployments, so a preview of an
 * unfinished branch never changes the real database.
 */
import { env } from './env.ts';

if (process.env.VERCEL && process.env.VERCEL_ENV !== 'production') {
  console.log(`[db] ${process.env.VERCEL_ENV} deployment: migrations skipped`);
  process.exit(0);
}
if (process.env.VERCEL && !process.env.DATABASE_URL) {
  console.error('[db] DATABASE_URL is not set: configure the Turso database in the Vercel project (see the README).');
  process.exit(1);
}
const { migrate } = await import('./migrate.ts');
console.log(`[db] migrating ${env.databaseUrl.replace(/\?.*$/, '')}…`);
await migrate();
console.log('[db] up to date');
process.exit(0);
