import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const envFile = resolve(import.meta.dirname, '../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const required = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Environment variable ${name} is not set (see server/.env.example).`);
  return v;
};

export const env = {
  port: Number(process.env.PORT ?? 8787),
  /** Public URL of the site (the front end). In dev, Vite proxies /api to this server. */
  baseUrl: process.env.BETTER_AUTH_URL ?? 'http://localhost:5178',
  secret: required('BETTER_AUTH_SECRET'),
  databasePath: resolve(import.meta.dirname, '..', process.env.DATABASE_PATH ?? 'data/app.db'),
  /** libSQL database: Turso in production (libsql://…); without it, the local file DATABASE_PATH */
  get databaseUrl() {
    return process.env.DATABASE_URL || `file:${this.databasePath.replace(/\\/g, '/')}`;
  },
  databaseToken: process.env.DATABASE_AUTH_TOKEN || undefined,
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
  /** E-mails that become admin on sign-up (comma-separated). If empty, the first user becomes admin. */
  adminEmails: (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  /** CurseForge API key (https://console.curseforge.com). Without it, Modrinth only. */
  curseforgeKey: process.env.CURSEFORGE_API_KEY?.trim() || undefined,
  /** Text search on CurseForge (off by default: without it, mods come in by project ID) */
  curseforgeSearch: process.env.CURSEFORGE_SEARCH === '1',
  /**
   * .jar of Workbench Sync, shipped in the kit and in the Prism zip (built in the mod's project). Default:
   * server/data/workbench-sync.jar if it exists, otherwise the one in the repository (server/assets).
   */
  get syncJarPath() {
    if (process.env.SYNC_JAR) return resolve(import.meta.dirname, '..', process.env.SYNC_JAR);
    const local = resolve(import.meta.dirname, '..', 'data/workbench-sync.jar');
    return existsSync(local) ? local : resolve(import.meta.dirname, '..', 'assets/workbench-sync.jar');
  },
  /** Pack configs and extra files, stored by content */
  blobDir: resolve(import.meta.dirname, '..', process.env.BLOB_DIR ?? 'data/blobs'),
  /** Supabase Storage (production): without it, files stay in blobDir */
  supabaseUrl: process.env.SUPABASE_URL || undefined,
  supabaseServiceKey: process.env.SUPABASE_SERVICE_KEY || undefined,
  supabaseBucket: process.env.SUPABASE_BUCKET || 'files',
  /** Secret of the daily maintenance call (Vercel sends it as Authorization: Bearer) */
  cronSecret: process.env.CRON_SECRET || undefined,
  production: process.env.NODE_ENV === 'production' || process.argv.includes('--prod'),
};
