import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import SQLite from 'better-sqlite3';
import { Kysely, SqliteDialect, sql, type Generated } from 'kysely';
import { env } from './env.ts';

mkdirSync(dirname(env.databasePath), { recursive: true });
export const sqlite = new SQLite(env.databasePath);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

// Tabelas do Better Auth (user, session, account, verification) são criadas por ele mesmo.
export interface UserTable {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface TagTable {
  id: string;
  name: string;
  description: string;
  parent_id: string | null;
  kind: string;
  status: string;
  alias_of: string | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
}

export interface ModTable {
  id: string;
  name: string;
  slug: string | null;
  icon_url: string | null;
  updated_at: number;
  source: string;
  project_id: string;
  description: string;
  url: string;
  /** JSON string[] */
  categories: string;
  /** JSON string[] */
  loaders: string;
  /** JSON string[] */
  game_versions: string;
  client_side: string;
  server_side: string;
  downloads: number;
  project_synced_at: number | null;
  versions_synced_at: number | null;
  /** JSON DepSummary[] */
  dep_summary: string;
}

export interface ModVersionTable {
  id: string;
  mod_id: string;
  date_published: string;
  /** JSON ModVersion */
  data: string;
}

export interface PackTable {
  id: string;
  user_id: string;
  name: string;
  mc_version: string;
  loader: string;
  loader_version: string;
  /** JSON string[] */
  mod_ids: string;
  /** JSON Record<string,string> */
  pinned: string;
  /** JSON string[] */
  ignored_warnings: string;
  created_at: number;
  updated_at: number;
}

export interface ModTagVoteTable {
  user_id: string;
  mod_id: string;
  tag_id: string;
  value: number;
  created_at: number;
}

export interface PairClaimTable {
  id: string;
  mod_a: string;
  mod_b: string;
  kind: string;
  note: string;
  source_url: string;
  created_by: string;
  created_at: number;
}

export interface PairVoteTable {
  user_id: string;
  claim_id: string;
  value: number;
  created_at: number;
}

export interface AuditTable {
  id: Generated<number>;
  user_id: string | null;
  action: string;
  entity: string;
  entity_id: string;
  data: string;
  created_at: number;
}

export interface MigrationTable {
  name: string;
  applied_at: number;
}

export interface DB {
  user: UserTable;
  tag: TagTable;
  mod: ModTable;
  mod_version: ModVersionTable;
  pack: PackTable;
  mod_tag_vote: ModTagVoteTable;
  pair_claim: PairClaimTable;
  pair_vote: PairVoteTable;
  audit_log: AuditTable;
  app_migration: MigrationTable;
}

export const db = new Kysely<DB>({ dialect: new SqliteDialect({ database: sqlite }) });

/** Migrações das tabelas do app, em ordem. Nunca edite uma já aplicada — adicione uma nova. */
const migrations: { name: string; up: (db: Kysely<any>) => Promise<void> }[] = [
  {
    name: '001_community_tags',
    async up(db) {
      await db.schema
        .createTable('tag')
        .addColumn('id', 'text', (c) => c.primaryKey())
        .addColumn('name', 'text', (c) => c.notNull())
        .addColumn('description', 'text', (c) => c.notNull().defaultTo(''))
        .addColumn('parent_id', 'text', (c) => c.references('tag.id').onDelete('set null'))
        .addColumn('kind', 'text', (c) => c.notNull())
        .addColumn('status', 'text', (c) => c.notNull().defaultTo('approved'))
        .addColumn('alias_of', 'text', (c) => c.references('tag.id').onDelete('set null'))
        .addColumn('created_by', 'text')
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addColumn('updated_at', 'integer', (c) => c.notNull())
        .execute();

      await db.schema
        .createTable('mod')
        .addColumn('id', 'text', (c) => c.primaryKey())
        .addColumn('name', 'text', (c) => c.notNull())
        .addColumn('slug', 'text')
        .addColumn('icon_url', 'text')
        .addColumn('updated_at', 'integer', (c) => c.notNull())
        .execute();

      await db.schema
        .createTable('mod_tag_vote')
        .addColumn('user_id', 'text', (c) => c.notNull().references('user.id').onDelete('cascade'))
        .addColumn('mod_id', 'text', (c) => c.notNull().references('mod.id').onDelete('cascade'))
        .addColumn('tag_id', 'text', (c) => c.notNull().references('tag.id').onDelete('cascade'))
        .addColumn('value', 'integer', (c) => c.notNull())
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addPrimaryKeyConstraint('mod_tag_vote_pk', ['user_id', 'mod_id', 'tag_id'])
        .execute();
      await db.schema.createIndex('mod_tag_vote_mod').on('mod_tag_vote').columns(['mod_id', 'tag_id']).execute();
      await db.schema.createIndex('mod_tag_vote_tag').on('mod_tag_vote').column('tag_id').execute();

      await db.schema
        .createTable('pair_claim')
        .addColumn('id', 'text', (c) => c.primaryKey())
        .addColumn('mod_a', 'text', (c) => c.notNull().references('mod.id').onDelete('cascade'))
        .addColumn('mod_b', 'text', (c) => c.notNull().references('mod.id').onDelete('cascade'))
        .addColumn('kind', 'text', (c) => c.notNull())
        .addColumn('note', 'text', (c) => c.notNull().defaultTo(''))
        .addColumn('source_url', 'text', (c) => c.notNull().defaultTo(''))
        .addColumn('created_by', 'text', (c) => c.notNull())
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addUniqueConstraint('pair_claim_unique', ['mod_a', 'mod_b', 'kind'])
        .execute();
      await db.schema.createIndex('pair_claim_b').on('pair_claim').column('mod_b').execute();

      await db.schema
        .createTable('pair_vote')
        .addColumn('user_id', 'text', (c) => c.notNull().references('user.id').onDelete('cascade'))
        .addColumn('claim_id', 'text', (c) => c.notNull().references('pair_claim.id').onDelete('cascade'))
        .addColumn('value', 'integer', (c) => c.notNull())
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addPrimaryKeyConstraint('pair_vote_pk', ['user_id', 'claim_id'])
        .execute();

      await db.schema
        .createTable('audit_log')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('user_id', 'text')
        .addColumn('action', 'text', (c) => c.notNull())
        .addColumn('entity', 'text', (c) => c.notNull())
        .addColumn('entity_id', 'text', (c) => c.notNull())
        .addColumn('data', 'text', (c) => c.notNull().defaultTo('{}'))
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .execute();
    },
  },
  {
    // o servidor passa a ser o catálogo: guarda os dados da plataforma, versões e os packs de cada conta
    name: '002_server_catalog_and_packs',
    async up(db) {
      const cols: [string, 'text' | 'integer', unknown][] = [
        ['source', 'text', 'modrinth'],
        ['project_id', 'text', ''],
        ['description', 'text', ''],
        ['url', 'text', ''],
        ['categories', 'text', '[]'],
        ['loaders', 'text', '[]'],
        ['game_versions', 'text', '[]'],
        ['client_side', 'text', 'unknown'],
        ['server_side', 'text', 'unknown'],
        ['downloads', 'integer', 0],
        ['project_synced_at', 'integer', null],
        ['versions_synced_at', 'integer', null],
        ['dep_summary', 'text', '[]'],
      ];
      for (const [name, type, def] of cols)
        await db.schema
          .alterTable('mod')
          .addColumn(name, type, (c) => (def === null ? c : c.notNull().defaultTo(def)))
          .execute();
      await db.updateTable('mod').set({ project_id: sql`substr(id, 4)` }).execute();
      await db.schema.createIndex('mod_downloads').on('mod').column('downloads').execute();

      await db.schema
        .createTable('mod_version')
        .addColumn('id', 'text', (c) => c.primaryKey())
        .addColumn('mod_id', 'text', (c) => c.notNull().references('mod.id').onDelete('cascade'))
        .addColumn('date_published', 'text', (c) => c.notNull())
        .addColumn('data', 'text', (c) => c.notNull())
        .execute();
      await db.schema.createIndex('mod_version_mod').on('mod_version').column('mod_id').execute();

      await db.schema
        .createTable('pack')
        .addColumn('id', 'text', (c) => c.primaryKey())
        .addColumn('user_id', 'text', (c) => c.notNull().references('user.id').onDelete('cascade'))
        .addColumn('name', 'text', (c) => c.notNull())
        .addColumn('mc_version', 'text', (c) => c.notNull())
        .addColumn('loader', 'text', (c) => c.notNull())
        .addColumn('loader_version', 'text', (c) => c.notNull().defaultTo(''))
        .addColumn('mod_ids', 'text', (c) => c.notNull().defaultTo('[]'))
        .addColumn('pinned', 'text', (c) => c.notNull().defaultTo('{}'))
        .addColumn('ignored_warnings', 'text', (c) => c.notNull().defaultTo('[]'))
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addColumn('updated_at', 'integer', (c) => c.notNull())
        .execute();
      await db.schema.createIndex('pack_user').on('pack').column('user_id').execute();
    },
  },
  {
    // "Só cliente" / "Só servidor" viraram uma propriedade do mod (lado), vinda da plataforma.
    // As tags ficam obsoletas (somem das buscas e chips); os votos antigos continuam guardados.
    name: '003_side_tags_to_mod_env',
    up: async (db) => {
      await db.updateTable('tag').set({ status: 'deprecated', updated_at: Date.now() }).where('id', 'in', ['client-only', 'server-only']).execute();
    },
  },
];

export async function migrateApp() {
  await db.schema
    .createTable('app_migration')
    .ifNotExists()
    .addColumn('name', 'text', (c) => c.primaryKey())
    .addColumn('applied_at', 'integer', (c) => c.notNull())
    .execute();
  const done = new Set((await db.selectFrom('app_migration').select('name').execute()).map((r) => r.name));
  for (const m of migrations) {
    if (done.has(m.name)) continue;
    await db.transaction().execute(async (trx) => {
      await m.up(trx);
      await trx.insertInto('app_migration').values({ name: m.name, applied_at: Date.now() }).execute();
    });
    console.log(`[db] migração aplicada: ${m.name}`);
  }
}

export async function audit(userId: string | null, action: string, entity: string, entityId: string, data: unknown = {}) {
  await db.insertInto('audit_log').values({ user_id: userId, action, entity, entity_id: entityId, data: JSON.stringify(data), created_at: Date.now() }).execute();
}

export { sql };
