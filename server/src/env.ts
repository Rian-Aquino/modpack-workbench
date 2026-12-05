import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const envFile = resolve(import.meta.dirname, '../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const required = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente ${name} não definida (veja server/.env.example).`);
  return v;
};

export const env = {
  port: Number(process.env.PORT ?? 8787),
  /** URL pública do site (o front). Em dev, o Vite faz proxy de /api para este servidor. */
  baseUrl: process.env.BETTER_AUTH_URL ?? 'http://localhost:5178',
  secret: required('BETTER_AUTH_SECRET'),
  databasePath: resolve(import.meta.dirname, '..', process.env.DATABASE_PATH ?? 'data/app.db'),
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
  /** E-mails que viram admin ao se cadastrar (separados por vírgula). Se vazio, o primeiro usuário vira admin. */
  adminEmails: (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  /** Chave da API do CurseForge (https://console.curseforge.com). Sem ela, só Modrinth. */
  curseforgeKey: process.env.CURSEFORGE_API_KEY?.trim() || undefined,
  /** Busca por texto no CurseForge (desligada por padrão: sem ela, os mods entram pelo ID do projeto) */
  curseforgeSearch: process.env.CURSEFORGE_SEARCH === '1',
  /** .jar do mod Workbench Sync, distribuído no kit (compilado no projeto do mod) */
  syncJarPath: resolve(import.meta.dirname, '..', process.env.SYNC_JAR ?? 'data/workbench-sync.jar'),
  /** Configs e arquivos extras dos packs, guardados pelo conteúdo */
  blobDir: resolve(import.meta.dirname, '..', process.env.BLOB_DIR ?? 'data/blobs'),
  production: process.env.NODE_ENV === 'production' || process.argv.includes('--prod'),
};
