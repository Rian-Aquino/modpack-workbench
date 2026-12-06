import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { env } from './env.ts';
import { db } from './db.ts';

/**
 * Social login providers. To enable one, set <NAME>_CLIENT_ID and <NAME>_CLIENT_SECRET
 * in server/.env. To support a new Better Auth provider (e.g. twitch, gitlab), just
 * add its name to this list and a label/icon in src/pages/Login.tsx.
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

const countUsers = async () =>
  Number(
    (
      await db
        .selectFrom('user')
        .select((eb) => eb.fn.countAll().as('n'))
        .executeTakeFirst()
    )?.n ?? 0,
  );

export const auth = betterAuth({
  appName: 'Modpack Workbench',
  baseURL: env.baseUrl,
  secret: env.secret,
  database: { db, type: 'sqlite' },
  trustedOrigins: [env.baseUrl],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    // No e-mail server yet: the reset link shows up in the server log.
    sendResetPassword: async ({ user, url }) => {
      console.log(`[auth] password reset for ${user.email}: ${url}`);
    },
  },
  socialProviders: socialProviders(),
  account: {
    // same e-mail via Google and via password = same account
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
          const isAdmin = env.adminEmails.length ? env.adminEmails.includes(email) : (await countUsers()) === 0;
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
    console.log(`[db] authentication tables updated (${[...toBeCreated, ...toBeAdded].map((t) => t.table).join(', ')})`);
  }
}

export type SessionUser = { id: string; email: string; name: string; role: string };
