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
  /** .jar of the Workbench Sync mod, shipped in the kit (built in the mod's project) */
  syncJarPath: resolve(import.meta.dirname, '..', process.env.SYNC_JAR ?? 'data/workbench-sync.jar'),
  /** Pack configs and extra files, stored by content */
  blobDir: resolve(import.meta.dirname, '..', process.env.BLOB_DIR ?? 'data/blobs'),
  production: process.env.NODE_ENV === 'production' || process.argv.includes('--prod'),
};
