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
  production: process.env.NODE_ENV === 'production' || process.argv.includes('--prod'),
};
