import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Kysely, sql, type Generated } from 'kysely';
import { env } from './env.ts';
import { ENGLISH_TAGS } from './englishTags.ts';
import { LibsqlDialect, openLibsql } from './libsql.ts';

/**
 * The database is SQLite through libSQL: a local file in development (server/data/app.db) or a Turso database
 * in production (DATABASE_URL=libsql://…). The SQL is the same in both.
 */
if (env.databaseUrl.startsWith('file:')) mkdirSync(dirname(env.databasePath), { recursive: true });
export const libsql = await openLibsql(env.databaseUrl, env.databaseToken);

// Better Auth tables (user, session, account, verification) are created by Better Auth itself.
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
  /** JSON PackFile[]: configs and extra files of the draft */
  files: string;
  /** JSON string[]: paths (or folders, ending in "/") that the instance doesn't send to the draft */
  ignored_files: string;
  /** JSON InstanceSettings: recommended memory and Java arguments */
  instance_settings: string;
  /** JSON OwnMod[]: .jar files outside Modrinth and CurseForge */
  own_mods: string;
  /** invitation code for editors (null = invitations off) */
  invite_token: string | null;
  /** code of the manifest's secret link (so the launcher downloads without signing in) */
  share_token: string;
  created_at: number;
  updated_at: number;
}

export interface PackVersionTable {
  id: string;
  pack_id: string;
  number: string;
  channel: string;
  notes: string;
  name: string;
  mc_version: string;
  loader: string;
  loader_version: string;
  /** JSON PackVersionMod[] */
  mods: string;
  /** JSON PackFile[] */
  files: string;
  /** JSON InstanceSettings */
  instance_settings: string;
  created_by: string;
  created_at: number;
}

/** Developer key: lets an instance's Workbench Sync send the mod list to the pack's draft. */
export interface PackDevKeyTable {
  pack_id: string;
  user_id: string;
  /** sha256 of the key (the key itself only goes in the kit) */
  key_hash: string;
  created_at: number;
  last_used_at: number | null;
}

/** Editors of a pack (the owner is in pack.user_id). */
export interface PackMemberTable {
  pack_id: string;
  user_id: string;
  created_at: number;
}

/**
 * What an editor's instance last sent to the draft (see shared/devPush.ts): the base used to merge
 * their changes with the other editors' changes.
 */
export interface PackDevBaseTable {
  pack_id: string;
  user_id: string;
  /** published version the instance had installed when it sent */
  version_id: string;
  /** JSON DevSnapshot */
  snapshot: string;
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
  pack_version: PackVersionTable;
  pack_dev_key: PackDevKeyTable;
  pack_member: PackMemberTable;
  pack_dev_base: PackDevBaseTable;
  mod_tag_vote: ModTagVoteTable;
  pair_claim: PairClaimTable;
  pair_vote: PairVoteTable;
  audit_log: AuditTable;
  app_migration: MigrationTable;
}

export const db = new Kysely<DB>({ dialect: new LibsqlDialect(libsql) });

/** Migrations of the app tables, in order. Never edit one that was already applied — add a new one. */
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
    // the server becomes the catalog: it stores the platform data, versions and each account's packs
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
      await db
        .updateTable('mod')
        .set({ project_id: sql`substr(id, 4)` })
        .execute();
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
    // "Client only" / "Server only" became a property of the mod (side), coming from the platform.
    // The tags are deprecated (they disappear from searches and chips); the old votes are kept.
    name: '003_side_tags_to_mod_env',
    up: async (db) => {
      await db.updateTable('tag').set({ status: 'deprecated', updated_at: Date.now() }).where('id', 'in', ['client-only', 'server-only']).execute();
    },
  },
  {
    // published pack versions (immutable) and the secret link launchers use to download them
    name: '004_pack_versions',
    up: async (db) => {
      await db.schema.alterTable('pack').addColumn('share_token', 'text').execute();
      for (const { id } of await db.selectFrom('pack').select('id').execute()) await db.updateTable('pack').set({ share_token: newShareToken() }).where('id', '=', id).execute();
      await db.schema.createIndex('pack_share_token').on('pack').column('share_token').unique().execute();

      await db.schema
        .createTable('pack_version')
        .addColumn('id', 'text', (c) => c.primaryKey())
        .addColumn('pack_id', 'text', (c) => c.notNull().references('pack.id').onDelete('cascade'))
        .addColumn('number', 'text', (c) => c.notNull())
        .addColumn('channel', 'text', (c) => c.notNull())
        .addColumn('notes', 'text', (c) => c.notNull().defaultTo(''))
        .addColumn('name', 'text', (c) => c.notNull())
        .addColumn('mc_version', 'text', (c) => c.notNull())
        .addColumn('loader', 'text', (c) => c.notNull())
        .addColumn('loader_version', 'text', (c) => c.notNull())
        .addColumn('mods', 'text', (c) => c.notNull())
        .addColumn('created_by', 'text', (c) => c.notNull())
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addUniqueConstraint('pack_version_number', ['pack_id', 'number'])
        .execute();
      await db.schema.createIndex('pack_version_pack').on('pack_version').columns(['pack_id', 'created_at']).execute();
    },
  },
  {
    // CurseForge API terms: nothing that comes from it may be stored. From CurseForge the database now keeps only
    // IDs (the mod row, for votes and relations) and, in published versions, name, file and sha1 — like
    // packwiz. Download links, sizes and versions are fetched from the API when needed.
    name: '005_curseforge_ids_only',
    up: async (db) => {
      await db.deleteFrom('mod_version').where('mod_id', 'like', 'cf-%').execute();
      await db
        .deleteFrom('mod')
        .where('source', '=', 'curseforge')
        .where('id', 'not in', db.selectFrom('mod_tag_vote').select('mod_id'))
        .where('id', 'not in', db.selectFrom('pair_claim').select('mod_a'))
        .where('id', 'not in', db.selectFrom('pair_claim').select('mod_b'))
        .execute();
      await db
        .updateTable('mod')
        .set({
          name: '',
          slug: null,
          icon_url: null,
          description: '',
          url: '',
          categories: '[]',
          loaders: '[]',
          game_versions: '[]',
          client_side: 'unknown',
          server_side: 'unknown',
          downloads: 0,
          project_synced_at: null,
          versions_synced_at: null,
          dep_summary: '[]',
        })
        .where('source', '=', 'curseforge')
        .execute();
      for (const v of await db.selectFrom('pack_version').select(['id', 'mods']).execute()) {
        const mods = JSON.parse(v.mods) as { modId: string; slug: string; file: Record<string, unknown> }[];
        if (!mods.some((m) => m.modId.startsWith('cf-'))) continue;
        for (const m of mods)
          if (m.modId.startsWith('cf-')) {
            m.slug = '';
            m.file = { url: '', filename: m.file.filename, size: 0, sha1: m.file.sha1 };
          }
        await db
          .updateTable('pack_version')
          .set({ mods: JSON.stringify(mods) })
          .where('id', '=', v.id)
          .execute();
      }
    },
  },
  {
    // Workbench Sync developer mode: the instance sends its mods to the pack's draft
    name: '006_pack_dev_keys',
    up: async (db) => {
      await db.schema
        .createTable('pack_dev_key')
        .addColumn('pack_id', 'text', (c) => c.notNull().references('pack.id').onDelete('cascade'))
        .addColumn('user_id', 'text', (c) => c.notNull().references('user.id').onDelete('cascade'))
        .addColumn('key_hash', 'text', (c) => c.notNull().unique())
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addColumn('last_used_at', 'integer')
        .addPrimaryKeyConstraint('pack_dev_key_pk', ['pack_id', 'user_id'])
        .execute();
    },
  },
  {
    // developer mode, phase 2: configs and extra files in the draft and in versions
    name: '007_pack_files',
    up: async (db) => {
      await db.schema
        .alterTable('pack')
        .addColumn('files', 'text', (c) => c.notNull().defaultTo('[]'))
        .execute();
      await db.schema
        .alterTable('pack')
        .addColumn('ignored_files', 'text', (c) => c.notNull().defaultTo('[]'))
        .execute();
      await db.schema
        .alterTable('pack_version')
        .addColumn('files', 'text', (c) => c.notNull().defaultTo('[]'))
        .execute();
    },
  },
  {
    // recommendations for the launcher instance (memory and Java arguments), used in the Prism zip
    name: '008_instance_settings',
    up: async (db) => {
      await db.schema
        .alterTable('pack')
        .addColumn('instance_settings', 'text', (c) => c.notNull().defaultTo('{}'))
        .execute();
      await db.schema
        .alterTable('pack_version')
        .addColumn('instance_settings', 'text', (c) => c.notNull().defaultTo('{}'))
        .execute();
    },
  },
  {
    // custom mods (.jar files outside the platforms) and several editors per pack
    name: '009_own_mods_and_editors',
    up: async (db) => {
      await db.schema
        .alterTable('pack')
        .addColumn('own_mods', 'text', (c) => c.notNull().defaultTo('[]'))
        .execute();
      await db.schema.alterTable('pack').addColumn('invite_token', 'text').execute();
      await db.schema.createIndex('pack_invite').on('pack').column('invite_token').unique().execute();
      await db.schema
        .createTable('pack_member')
        .addColumn('pack_id', 'text', (c) => c.notNull().references('pack.id').onDelete('cascade'))
        .addColumn('user_id', 'text', (c) => c.notNull().references('user.id').onDelete('cascade'))
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addPrimaryKeyConstraint('pack_member_pk', ['pack_id', 'user_id'])
        .execute();
      await db.schema.createIndex('pack_member_user').on('pack_member').column('user_id').execute();
      // activity log of each pack
      await db.schema.createIndex('audit_entity').on('audit_log').columns(['entity', 'entity_id', 'id']).execute();
      await db.schema
        .createTable('pack_dev_base')
        .addColumn('pack_id', 'text', (c) => c.notNull().references('pack.id').onDelete('cascade'))
        .addColumn('user_id', 'text', (c) => c.notNull().references('user.id').onDelete('cascade'))
        .addColumn('version_id', 'text', (c) => c.notNull())
        .addColumn('snapshot', 'text', (c) => c.notNull())
        .addColumn('updated_at', 'integer', (c) => c.notNull())
        .addPrimaryKeyConstraint('pack_dev_base_pk', ['pack_id', 'user_id'])
        .execute();
    },
  },
  {
    // the platform went English: the default tags (seeded in Portuguese) get English names and descriptions.
    // Ids and votes stay; a name or description a moderator already changed is left alone.
    name: '010_english_tags',
    up: async (db) => {
      const now = Date.now();
      for (const [id, ptName, enName, ptDescription, enDescription] of ENGLISH_TAGS) {
        await db.updateTable('tag').set({ name: enName, updated_at: now }).where('id', '=', id).where('name', '=', ptName).execute();
        if (ptDescription !== enDescription) await db.updateTable('tag').set({ description: enDescription, updated_at: now }).where('id', '=', id).where('description', '=', ptDescription).execute();
      }
    },
  },
];

/** Random code of a pack's secret link (24 characters, URL-safe). */
export const newShareToken = () => randomBytes(18).toString('base64url');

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
    console.log(`[db] migration applied: ${m.name}`);
  }
}

const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

/**
 * Turso doesn't keep `PRAGMA foreign_keys` from one request to the next, so the ON DELETE CASCADE / SET NULL of every
 * table (the app's and Better Auth's) are also done by triggers. Where SQLite already did them (local database), the
 * trigger finds nothing left to do. Idempotent: runs after every migration.
 */
export async function ensureCascadeTriggers() {
  const tables = await sql<{ name: string }>`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`.execute(db);
  let created = 0;
  for (const { name: child } of tables.rows) {
    const fks = await sql<{ id: number; table: string; from: string; to: string | null; on_delete: string }>`select * from pragma_foreign_key_list(${child})`.execute(db);
    const byId = new Map<number, typeof fks.rows>();
    for (const fk of fks.rows) byId.set(fk.id, [...(byId.get(fk.id) ?? []), fk]);
    for (const cols of byId.values()) {
      const action = cols[0].on_delete.toUpperCase();
      if (action !== 'CASCADE' && action !== 'SET NULL') continue;
      const parent = cols[0].table;
      let to = cols.map((c) => c.to);
      if (to.some((t) => !t)) {
        const pk = await sql<{ name: string; pk: number }>`select name, pk from pragma_table_info(${parent}) where pk > 0 order by pk`.execute(db);
        to = pk.rows.map((r) => r.name);
      }
      const where = cols.map((c, i) => `${quote(c.from)} = OLD.${quote(to[i]!)}`).join(' AND ');
      const body = action === 'CASCADE' ? `DELETE FROM ${quote(child)} WHERE ${where}` : `UPDATE ${quote(child)} SET ${cols.map((c) => `${quote(c.from)} = NULL`).join(', ')} WHERE ${where}`;
      const trigger = `fk_${child}_${cols.map((c) => c.from).join('_')}_${action === 'CASCADE' ? 'del' : 'null'}`.replace(/[^\w]/g, '_');
      const exists = await sql<{ n: number }>`select count(*) as n from sqlite_master where type = 'trigger' and name = ${trigger}`.execute(db);
      if (exists.rows[0].n) continue;
      await sql.raw(`CREATE TRIGGER ${quote(trigger)} AFTER DELETE ON ${quote(parent)} FOR EACH ROW BEGIN ${body}; END`).execute(db);
      created++;
    }
  }
  if (created) console.log(`[db] ${created} cascade trigger(s) created`);
}

export async function audit(userId: string | null, action: string, entity: string, entityId: string, data: unknown = {}) {
  await db
    .insertInto('audit_log')
    .values({ user_id: userId, action, entity, entity_id: entityId, data: JSON.stringify(data), created_at: Date.now() })
    .execute();
}

export { sql };
