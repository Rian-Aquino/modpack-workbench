import { db, sql } from './db.ts';
import type { ModTable } from './db.ts';
import { LOADER_CATS, modrinth, type MrProject, type MrSearchHit, type MrVersion } from './modrinth.ts';
import { MIN_RATIO, MIN_VOTES } from '../../shared/community.ts';
import { ENV_SIDES, loaderMatches, modEnv, mrModId, type DepSummary, type DepType, type ModInfo, type ModSearchParams, type ModSearchResult, type ModVersion } from '../../shared/mods.ts';

/**
 * Catálogo do servidor: os mods entram aqui conforme são buscados, abertos, votados ou postos num pack.
 * Os dados vêm do Modrinth e são renovados quando ficam velhos.
 */

const PROJECT_MAX_AGE = 24 * 3600_000;
const VERSIONS_MAX_AGE = 6 * 3600_000;

const parse = <T,>(s: string | null | undefined, fallback: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};

export function rowToMod(r: ModTable): ModInfo {
  return {
    id: r.id,
    source: r.source === 'curseforge' ? 'curseforge' : 'modrinth',
    projectId: r.project_id,
    slug: r.slug ?? '',
    name: r.name,
    description: r.description,
    iconUrl: r.icon_url,
    url: r.url,
    categories: parse(r.categories, []),
    loaders: parse(r.loaders, []),
    gameVersions: parse(r.game_versions, []),
    clientSide: (r.client_side as ModInfo['clientSide']) ?? 'unknown',
    serverSide: (r.server_side as ModInfo['serverSide']) ?? 'unknown',
    downloads: r.downloads,
    versionsSyncedAt: r.versions_synced_at,
    depSummary: parse(r.dep_summary, []),
  };
}

const splitCats = (cats: string[]) => ({
  loaders: cats.filter((c) => ['fabric', 'forge', 'neoforge', 'quilt'].includes(c)),
  categories: [...new Set(cats.filter((c) => !LOADER_CATS.has(c)))],
});

async function upsertRow(row: Omit<ModTable, 'versions_synced_at' | 'dep_summary'>) {
  await db
    .insertInto('mod')
    .values({ ...row, versions_synced_at: null, dep_summary: '[]' })
    .onConflict((oc) =>
      oc.column('id').doUpdateSet({
        name: row.name,
        slug: row.slug,
        icon_url: row.icon_url,
        updated_at: row.updated_at,
        source: row.source,
        project_id: row.project_id,
        description: row.description,
        url: row.url,
        categories: row.categories,
        loaders: row.loaders,
        game_versions: row.game_versions,
        client_side: row.client_side,
        server_side: row.server_side,
        downloads: row.downloads,
        project_synced_at: row.project_synced_at,
      }),
    )
    .execute();
}

const projectUrl = (type: string, slug: string) => `https://modrinth.com/${type === 'mod' || !type ? 'mod' : type}/${slug}`;

async function upsertProject(p: MrProject) {
  const now = Date.now();
  const { categories } = splitCats([...(p.categories ?? []), ...(p.additional_categories ?? [])]);
  await upsertRow({
    id: mrModId(p.id),
    name: p.title,
    slug: p.slug,
    icon_url: p.icon_url,
    updated_at: now,
    source: 'modrinth',
    project_id: p.id,
    description: p.description ?? '',
    url: projectUrl(p.project_type, p.slug),
    categories: JSON.stringify(categories),
    loaders: JSON.stringify(p.loaders ?? []),
    game_versions: JSON.stringify(p.game_versions ?? []),
    client_side: p.client_side ?? 'unknown',
    server_side: p.server_side ?? 'unknown',
    downloads: p.downloads ?? 0,
    project_synced_at: now,
  });
}

async function upsertHit(h: MrSearchHit) {
  const now = Date.now();
  const { loaders, categories } = splitCats(h.categories ?? []);
  await upsertRow({
    id: mrModId(h.project_id),
    name: h.title,
    slug: h.slug,
    icon_url: h.icon_url,
    updated_at: now,
    source: 'modrinth',
    project_id: h.project_id,
    description: h.description ?? '',
    url: projectUrl(h.project_type, h.slug),
    categories: JSON.stringify(categories),
    loaders: JSON.stringify(loaders),
    game_versions: JSON.stringify(h.versions ?? []),
    client_side: h.client_side ?? 'unknown',
    server_side: h.server_side ?? 'unknown',
    downloads: h.downloads ?? 0,
    project_synced_at: now,
  });
}

/** Devolve os mods pedidos, buscando no Modrinth os que faltam (ou estão velhos). IDs desconhecidos são omitidos. */
export async function getMods(ids: string[]): Promise<ModInfo[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const rows = new Map<string, ModTable>();
  for (let i = 0; i < unique.length; i += 500)
    for (const r of await db.selectFrom('mod').selectAll().where('id', 'in', unique.slice(i, i + 500)).execute()) rows.set(r.id, r);
  const stale = unique.filter((id) => id.startsWith('mr-') && (!rows.has(id) || Date.now() - (rows.get(id)!.project_synced_at ?? 0) > PROJECT_MAX_AGE));
  if (stale.length) {
    try {
      for (const p of await modrinth.projects(stale.map((id) => id.slice(3)))) await upsertProject(p);
      for (let i = 0; i < stale.length; i += 500)
        for (const r of await db.selectFrom('mod').selectAll().where('id', 'in', stale.slice(i, i + 500)).execute()) rows.set(r.id, r);
    } catch (e) {
      // Modrinth fora do ar: segue com o que já temos
      console.warn('[mods] falha ao buscar projetos:', (e as Error).message);
    }
  }
  return unique.filter((id) => rows.has(id)).map((id) => rowToMod(rows.get(id)!));
}

/** Garante que o mod existe no banco (para votos e relações). */
export async function ensureMod(id: string): Promise<ModInfo | undefined> {
  return (await getMods([id]))[0];
}

function convertVersion(v: MrVersion): ModVersion {
  const f = v.files.find((x) => x.primary) ?? v.files[0];
  return {
    id: v.id,
    modId: mrModId(v.project_id),
    versionNumber: v.version_number,
    versionType: v.version_type,
    gameVersions: v.game_versions,
    loaders: v.loaders,
    datePublished: v.date_published,
    deps: v.dependencies.map((d) => ({ projectId: d.project_id ?? undefined, versionId: d.version_id ?? undefined, fileName: d.file_name ?? undefined, type: d.dependency_type })),
    file: f ? { url: f.url, filename: f.filename, size: f.size, sha1: f.hashes.sha1, sha512: f.hashes.sha512 } : null,
  };
}

const DEP_RANK: Record<DepType, number> = { required: 0, incompatible: 1, optional: 2, embedded: 3 };

/** Para cada loader pega a versão mais nova e junta as dependências (a mais "forte" vence). */
function summarizeDeps(versions: ModVersion[]): DepSummary[] {
  const newestByLoader = new Map<string, ModVersion>();
  for (const v of versions)
    for (const l of v.loaders) {
      const cur = newestByLoader.get(l);
      if (!cur || v.datePublished > cur.datePublished) newestByLoader.set(l, v);
    }
  const out = new Map<string, DepSummary>();
  for (const [loader, v] of newestByLoader)
    for (const d of v.deps) {
      if (!d.projectId || d.projectId === v.modId.slice(3)) continue;
      const cur = out.get(d.projectId);
      if (!cur) out.set(d.projectId, { projectId: d.projectId, type: d.type, loaders: [loader] });
      else {
        if (!cur.loaders.includes(loader)) cur.loaders.push(loader);
        if (DEP_RANK[d.type] < DEP_RANK[cur.type]) cur.type = d.type;
      }
    }
  return [...out.values()];
}

const syncing = new Map<string, Promise<void>>();

async function syncOne(modId: string) {
  const versions = (await modrinth.versions(modId.slice(3))).map(convertVersion);
  // dependências que só informam version_id: descobre o projeto
  const orphan = [...new Set(versions.flatMap((v) => v.deps.filter((d) => !d.projectId && d.versionId).map((d) => d.versionId!)))];
  if (orphan.length) {
    const map = new Map<string, string>();
    for (let i = 0; i < orphan.length; i += 100) for (const v of await modrinth.versionsByIds(orphan.slice(i, i + 100))) map.set(v.id, v.project_id);
    for (const v of versions) v.deps = v.deps.map((d) => (!d.projectId && d.versionId && map.has(d.versionId) ? { ...d, projectId: map.get(d.versionId) } : d));
  }
  const summary = summarizeDeps(versions);
  await db.transaction().execute(async (trx) => {
    await trx.deleteFrom('mod_version').where('mod_id', '=', modId).execute();
    for (let i = 0; i < versions.length; i += 200)
      await trx
        .insertInto('mod_version')
        .values(versions.slice(i, i + 200).map((v) => ({ id: v.id, mod_id: modId, date_published: v.datePublished, data: JSON.stringify(v) })))
        .onConflict((oc) => oc.column('id').doNothing())
        .execute();
    await trx.updateTable('mod').set({ versions_synced_at: Date.now(), dep_summary: JSON.stringify(summary) }).where('id', '=', modId).execute();
  });
  // dependências também entram no catálogo (nome e ícone para os avisos e o grafo)
  await getMods(summary.map((d) => mrModId(d.projectId)));
}

/** Baixa (ou renova) as versões dos mods do Modrinth informados. Falhas individuais são ignoradas. */
export async function syncVersions(modIds: string[]) {
  const mods = await getMods(modIds.filter((id) => id.startsWith('mr-')));
  const stale = mods.filter((m) => !m.versionsSyncedAt || Date.now() - m.versionsSyncedAt > VERSIONS_MAX_AGE);
  await Promise.all(
    stale.map((m) => {
      let p = syncing.get(m.id);
      if (!p) {
        p = syncOne(m.id)
          .catch((e) => console.warn(`[mods] versões de ${m.name}:`, (e as Error).message))
          .finally(() => syncing.delete(m.id));
        syncing.set(m.id, p);
      }
      return p;
    }),
  );
}

/** Versões já baixadas, filtradas pelo loader se informado. */
export async function getVersions(modIds: string[], loader?: string): Promise<Record<string, ModVersion[]>> {
  const out: Record<string, ModVersion[]> = {};
  for (let i = 0; i < modIds.length; i += 500) {
    const rows = await db.selectFrom('mod_version').select(['mod_id', 'data']).where('mod_id', 'in', modIds.slice(i, i + 500)).orderBy('date_published', 'desc').execute();
    for (const r of rows) {
      const v = parse<ModVersion | null>(r.data, null);
      if (!v || (loader && !loaderMatches(v.loaders, loader))) continue;
      (out[r.mod_id] ??= []).push(v);
    }
  }
  return out;
}

// ---------------- busca ----------------

/** IDs da tag e de todas as tags dentro dela (para filtrar por categoria). */
async function tagWithDescendants(tagId: string): Promise<string[]> {
  const all = await db.selectFrom('tag').select(['id', 'parent_id', 'alias_of']).execute();
  const ids = new Set([tagId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of all)
      if (!ids.has(t.id) && ((t.parent_id && ids.has(t.parent_id)) || (t.alias_of && ids.has(t.alias_of)))) {
        ids.add(t.id);
        grew = true;
      }
  }
  return [...ids];
}

/** Subconsulta: mods com tag aceita (opcionalmente só entre as tags informadas). */
function acceptedModIds(tagIds?: string[]) {
  let q = db
    .selectFrom('mod_tag_vote')
    .select('mod_id')
    .groupBy(['mod_id', 'tag_id'])
    .having(sql<boolean>`sum(case when value = 1 then 1 else 0 end) >= ${MIN_VOTES} and sum(case when value = 1 then 1.0 else 0 end) / count(*) >= ${MIN_RATIO}`);
  if (tagIds) q = q.where('tag_id', 'in', tagIds);
  // tags obsoletas não contam (ex.: "Só cliente", que virou a propriedade "lado" do mod)
  else q = q.where('tag_id', 'not in', db.selectFrom('tag').select('id').where('status', 'in', ['deprecated', 'rejected']));
  return q;
}

export async function searchMods(p: ModSearchParams): Promise<ModSearchResult> {
  const limit = Math.min(Math.max(p.limit ?? 20, 1), 100);
  const offset = Math.max(p.offset ?? 0, 0);

  // Sem filtro de tag: busca no Modrinth e guarda o que vier
  if (!p.tag && !p.untagged) {
    const r = await modrinth.search(p.q ?? '', { loader: p.loader, mc: p.mc, env: p.env, offset, limit });
    for (const h of r.hits) await upsertHit(h);
    const ids = r.hits.map((h) => mrModId(h.project_id));
    const rows = new Map((await db.selectFrom('mod').selectAll().where('id', 'in', ids.length ? ids : ['-']).execute()).map((x) => [x.id, x]));
    let hits = ids.filter((id) => rows.has(id)).map((id) => rowToMod(rows.get(id)!));
    // o índice de busca do Modrinth às vezes discorda do cadastro do projeto: vale o cadastro (é o que aparece no site)
    if (p.env) hits = hits.filter((m) => modEnv(m) === p.env);
    return { hits, total: r.total_hits, from: 'modrinth' };
  }

  // Com filtro de tag (ou "sem tag"): só o que o servidor já conhece
  let q = db.selectFrom('mod');
  if (p.tag) q = q.where('id', 'in', acceptedModIds(await tagWithDescendants(p.tag)));
  if (p.untagged) q = q.where('id', 'not in', acceptedModIds());
  const s = p.q?.trim().toLowerCase();
  if (s) q = q.where((eb) => eb.or([eb(eb.fn('lower', ['name']), 'like', `%${s}%`), eb('slug', 'like', `%${s}%`)]));
  if (p.loader) {
    const accepted = p.loader === 'quilt' ? ['quilt', 'fabric'] : [p.loader];
    q = q.where(sql<boolean>`exists (select 1 from json_each(mod.loaders) where value in (${sql.join(accepted)}))`);
  }
  if (p.mc) q = q.where(sql<boolean>`exists (select 1 from json_each(mod.game_versions) where value = ${p.mc})`);
  if (p.env) q = q.where('client_side', 'in', ENV_SIDES[p.env].client).where('server_side', 'in', ENV_SIDES[p.env].server);
  const total = Number((await q.select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirst())?.n ?? 0);
  const rows = await q.selectAll().orderBy('downloads', 'desc').orderBy('name').limit(limit).offset(offset).execute();
  return { hits: rows.map(rowToMod), total, from: 'server' };
}
