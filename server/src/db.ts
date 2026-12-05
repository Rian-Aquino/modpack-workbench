import { randomBytes } from 'node:crypto';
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
  /** JSON PackFile[]: configs e arquivos extras do rascunho */
  files: string;
  /** JSON string[]: caminhos (ou pastas, terminadas em "/") que a instância não manda para o rascunho */
  ignored_files: string;
  /** JSON InstanceSettings: memória e argumentos Java recomendados */
  instance_settings: string;
  /** JSON OwnMod[]: .jar fora do Modrinth e do CurseForge */
  own_mods: string;
  /** código do convite para editores (null = convites desligados) */
  invite_token: string | null;
  /** código do link secreto do manifesto (para o launcher baixar sem login) */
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

/** Chave de desenvolvedor: deixa o Workbench Sync de uma instância mandar a lista de mods para o rascunho do pack. */
export interface PackDevKeyTable {
  pack_id: string;
  user_id: string;
  /** sha256 da chave (a chave em si só vai no kit) */
  key_hash: string;
  created_at: number;
  last_used_at: number | null;
}

/** Editores de um pack (o dono fica em pack.user_id). */
export interface PackMemberTable {
  pack_id: string;
  user_id: string;
  created_at: number;
}

/**
 * O que a instância de um editor mandou por último para o rascunho (veja shared/devPush.ts): serve de base para
 * juntar as mudanças dele com as dos outros editores.
 */
export interface PackDevBaseTable {
  pack_id: string;
  user_id: string;
  /** versão publicada que a instância tinha instalada quando mandou */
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
    // "Só cliente" / "Só servidor" viraram uma propriedade do mod (lado), vinda da plataforma.
    // As tags ficam obsoletas (somem das buscas e chips); os votos antigos continuam guardados.
    name: '003_side_tags_to_mod_env',
    up: async (db) => {
      await db.updateTable('tag').set({ status: 'deprecated', updated_at: Date.now() }).where('id', 'in', ['client-only', 'server-only']).execute();
    },
  },
  {
    // versões publicadas dos packs (imutáveis) e o link secreto que os launchers usam para baixá-las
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
    // Termos da API do CurseForge: nada que vem dela pode ficar salvo. Do CurseForge o banco passa a guardar só
    // IDs (a linha do mod, para votos e relações) e, nas versões publicadas, nome, arquivo e sha1 — como o
    // packwiz. Links de download, tamanhos e versões são buscados na API quando precisa.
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
    // modo desenvolvedor do Workbench Sync: a instância manda os mods dela para o rascunho do pack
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
    // modo desenvolvedor, fase 2: configs e arquivos extras no rascunho e nas versões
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
    // recomendações para a instância do launcher (memória e argumentos Java), usadas no zip do Prism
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
    // mods próprios (.jar fora das plataformas) e vários editores por pack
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
      // registro de atividade de cada pack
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
];

/** Código aleatório do link secreto de um pack (24 caracteres, seguro para URL). */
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
    console.log(`[db] migração aplicada: ${m.name}`);
  }
}

export async function audit(userId: string | null, action: string, entity: string, entityId: string, data: unknown = {}) {
  await db
    .insertInto('audit_log')
    .values({ user_id: userId, action, entity, entity_id: entityId, data: JSON.stringify(data), created_at: Date.now() })
    .execute();
}

export { sql };
