import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { env } from './env.ts';
import { sqlite } from './db.ts';

/**
 * Provedores de login social. Para habilitar um, defina <NOME>_CLIENT_ID e <NOME>_CLIENT_SECRET
 * no server/.env. Para suportar um provedor novo do Better Auth (ex.: twitch, gitlab), basta
 * acrescentar o nome nesta lista e um rótulo/ícone em src/pages/Login.tsx.
 */
export const SUPPORTED_SOCIAL = ['google', 'discord', 'github', 'microsoft'] as const;

function socialProviders() {
  const out: Record<string, { clientId: string; clientSecret: string }> = {};
  for (const name of SUPPORTED_SOCIAL) {
    const clientId = process.env[`${name.toUpperCase()}_CLIENT_ID`];
    const clientSecret = process.env[`${name.toUpperCase()}_CLIENT_SECRET`];
    if (clientId && clientSecret) out[name] = { clientId, clientSecret };
  }
  return out;
}

export const enabledSocial = Object.keys(socialProviders());

const countUsers = () => (sqlite.prepare('select count(*) as n from user').get() as { n: number }).n;

export const auth = betterAuth({
  appName: 'Modpack Workbench',
  baseURL: env.baseUrl,
  secret: env.secret,
  database: sqlite,
  trustedOrigins: [env.baseUrl],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    // Sem servidor de e-mail ainda: o link de redefinição aparece no log do servidor.
    sendResetPassword: async ({ user, url }) => {
      console.log(`[auth] redefinição de senha para ${user.email}: ${url}`);
    },
  },
  socialProviders: socialProviders(),
  account: {
    // mesmo e-mail via Google e via senha = mesma conta
    accountLinking: { enabled: true, trustedProviders: [...SUPPORTED_SOCIAL] },
  },
  user: {
    additionalFields: {
      role: { type: 'string', required: false, defaultValue: 'user', input: false },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const email = user.email.toLowerCase();
          const isAdmin = env.adminEmails.length ? env.adminEmails.includes(email) : countUsers() === 0;
          return { data: { ...user, role: isAdmin ? 'admin' : 'user' } };
        },
      },
    },
  },
});

export async function migrateAuth() {
  const { runMigrations, toBeCreated, toBeAdded } = await getMigrations(auth.options);
  if (toBeCreated.length || toBeAdded.length) {
    await runMigrations();
    console.log(`[db] tabelas de autenticação atualizadas (${[...toBeCreated, ...toBeAdded].map((t) => t.table).join(', ')})`);
  }
}

export type SessionUser = { id: string; email: string; name: string; role: string };
