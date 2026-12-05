import { db, sql } from './db.ts';
import type { ModTable } from './db.ts';
import { LOADER_CATS, modrinth, type MrProject, type MrSearchHit, type MrVersion } from './modrinth.ts';
import { CF_LOADER_NAMES, cfLoaderOfType, curseforge, curseforgeEnabled, curseforgeSearchEnabled, type CfFile, type CfMod } from './curseforge.ts';
import { MIN_RATIO, MIN_VOTES } from '../../shared/community.ts';
import {
  cfModId,
  depModId,
  ENV_SIDES,
  loaderMatches,
  modEnv,
  mrModId,
  type DepSummary,
  type DepType,
  type ModInfo,
  type ModSearchParams,
  type ModSearchResult,
  type ModVersion,
  type SideSupport,
} from '../../shared/mods.ts';

/**
 * Catálogo do servidor: os mods entram aqui conforme são buscados, abertos, votados ou postos num pack.
 * Os dados do Modrinth (`mr-…`) ficam no banco e são renovados quando ficam velhos. Os do CurseForge (`cf-…`)
 * não: os termos da API proíbem guardá-los, então o banco tem só o ID (para votos e relações) e o resto vem
 * da API na hora, com um cache curto só na memória (veja "CurseForge" abaixo).
 */

const PROJECT_MAX_AGE = 24 * 3600_000;
const VERSIONS_MAX_AGE = 6 * 3600_000;

const parse = <T>(s: string | null | undefined, fallback: T): T => {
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

// ---------------- CurseForge ----------------

/** O CurseForge marca alguns arquivos com "Client"/"Server"; sem essa marca, o lado fica "não informado". */
function cfSides(files: CfFile[]): { client: SideSupport; server: SideSupport } {
  const marked = files.map((f) => ({ c: f.gameVersions.includes('Client'), s: f.gameVersions.includes('Server') })).filter((e) => e.c || e.s);
  if (!marked.length) return { client: 'unknown', server: 'unknown' };
  return { client: marked.some((e) => e.c) ? 'required' : 'unsupported', server: marked.some((e) => e.s) ? 'required' : 'unsupported' };
}

const cfUrl = (m: CfMod) => m.links?.websiteUrl || `https://www.curseforge.com/minecraft/mc-mods/${m.slug}`;

/** Tempo que os dados do CurseForge ficam na memória do servidor (nunca no banco). */
const CF_MEMORY_TTL = 10 * 60_000;
const cfModMemory = new Map<string, { mod: ModInfo; at: number }>();
const cfVersionMemory = new Map<string, { versions: ModVersion[]; summary: DepSummary[]; at: number }>();
const fresh = (e: { at: number } | undefined): e is { at: number } => !!e && Date.now() - e.at < CF_MEMORY_TTL;

// limpa o que venceu, para a memória não crescer sem fim
setInterval(() => {
  for (const m of [cfModMemory, cfVersionMemory] as Map<string, { at: number }>[]) for (const [k, e] of m) if (!fresh(e)) m.delete(k);
}, CF_MEMORY_TTL).unref();

function cfToModInfo(m: CfMod): ModInfo {
  const sides = cfSides(m.latestFiles ?? []);
  return {
    id: cfModId(m.id),
    source: 'curseforge',
    projectId: String(m.id),
    slug: m.slug,
    name: m.name,
    description: m.summary ?? '',
    iconUrl: m.logo?.thumbnailUrl ?? m.logo?.url ?? null,
    url: cfUrl(m),
    categories: [...new Set((m.categories ?? []).map((c) => c.slug))],
    loaders: [...new Set((m.latestFilesIndexes ?? []).map((i) => cfLoaderOfType(i.modLoader)).filter((l) => !!l))] as string[],
    gameVersions: [...new Set((m.latestFilesIndexes ?? []).map((i) => i.gameVersion))],
    clientSide: sides.client,
    serverSide: sides.server,
    downloads: m.downloadCount ?? 0,
    versionsSyncedAt: null,
    depSummary: [],
  };
}

/** Junta ao mod o que já se sabe das versões (resumo de dependências), se ainda estiver na memória. */
function withCfVersions(m: ModInfo): ModInfo {
  const v = cfVersionMemory.get(m.id);
  return fresh(v) ? { ...m, versionsSyncedAt: v.at, depSummary: v.summary } : m;
}

function rememberCfMods(mods: CfMod[]) {
  const now = Date.now();
  return mods.map((m) => {
    const info = cfToModInfo(m);
    cfModMemory.set(info.id, { mod: info, at: now });
    return withCfVersions(info);
  });
}

/** Mods do CurseForge pelo ID (`cf-…`), da memória ou da API. Os que a API não conhece são omitidos. */
async function cfMods(ids: string[]): Promise<Map<string, ModInfo>> {
  const out = new Map<string, ModInfo>();
  const need: string[] = [];
  for (const id of ids) {
    const e = cfModMemory.get(id);
    if (fresh(e)) out.set(id, withCfVersions(e.mod));
    else need.push(id);
  }
  if (need.length && curseforgeEnabled()) {
    try {
      for (const m of rememberCfMods(await curseforge.mods(need.map((id) => Number(id.slice(3)))))) out.set(m.id, m);
    } catch (e) {
      console.warn('[mods] falha ao buscar mods do CurseForge:', (e as Error).message);
      // fora do ar: usa o que ainda estiver na memória, mesmo vencido
      for (const id of need) if (cfModMemory.has(id)) out.set(id, withCfVersions(cfModMemory.get(id)!.mod));
    }
  }
  return out;
}

/** Linha só com o ID, para votos e relações apontarem para o mod (nenhum dado do CurseForge vai para o banco). */
async function ensureCfRow(id: string) {
  await db
    .insertInto('mod')
    .values({
      id,
      name: '',
      slug: null,
      icon_url: null,
      updated_at: Date.now(),
      source: 'curseforge',
      project_id: id.slice(3),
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
    .onConflict((oc) => oc.column('id').doNothing())
    .execute();
}

const CF_DEP: Record<number, DepType> = { 1: 'embedded', 2: 'optional', 3: 'required', 5: 'incompatible', 6: 'embedded' };

/** O CurseForge manda o link com o nome do arquivo cru (espaços etc.). */
function safeUrl(u: string) {
  try {
    return encodeURI(decodeURI(u));
  } catch {
    return encodeURI(u);
  }
}

function convertCfFile(f: CfFile, modUrl: string): ModVersion {
  const url = f.downloadUrl ? safeUrl(f.downloadUrl) : '';
  return {
    id: `cf-${f.id}`,
    modId: cfModId(f.modId),
    versionNumber: f.displayName.replace(/\.jar$/i, ''),
    versionType: f.releaseType === 2 ? 'beta' : f.releaseType === 3 ? 'alpha' : 'release',
    gameVersions: f.gameVersions.filter((v) => /^\d+\.\d+/.test(v)),
    loaders: [...new Set(f.gameVersions.map((v) => CF_LOADER_NAMES[v]).filter((l) => !!l))],
    datePublished: f.fileDate,
    deps: (f.dependencies ?? []).flatMap((d) => (CF_DEP[d.relationType] ? [{ projectId: String(d.modId), modId: cfModId(d.modId), type: CF_DEP[d.relationType] }] : [])),
    file: {
      url,
      filename: f.fileName,
      size: f.fileLength,
      sha1: f.hashes.find((h) => h.algo === 1)?.value?.toLowerCase(),
      // o autor não permite download por outros apps: o jogador baixa pela página
      manualUrl: url ? undefined : `${modUrl}/download/${f.id}`,
    },
  };
}

/** Devolve os mods pedidos, buscando no Modrinth/CurseForge os que faltam (ou estão velhos). IDs desconhecidos são omitidos. */
export async function getMods(ids: string[]): Promise<ModInfo[]> {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const mrIds = unique.filter((id) => id.startsWith('mr-'));
  const cfIds = unique.filter((id) => /^cf-\d+$/.test(id));
  const cf = cfIds.length ? await cfMods(cfIds) : new Map<string, ModInfo>();

  const rows = new Map<string, ModTable>();
  const load = async (list: string[]) => {
    for (let i = 0; i < list.length; i += 500)
      for (const r of await db
        .selectFrom('mod')
        .selectAll()
        .where('id', 'in', list.slice(i, i + 500))
        .execute())
        rows.set(r.id, r);
  };
  await load(mrIds);
  const stale = mrIds.filter((id) => !rows.has(id) || Date.now() - (rows.get(id)!.project_synced_at ?? 0) > PROJECT_MAX_AGE);
  if (stale.length) {
    try {
      for (const p of await modrinth.projects(stale.map((id) => id.slice(3)))) await upsertProject(p);
    } catch (e) {
      // fora do ar: segue com o que já temos
      console.warn('[mods] falha ao buscar projetos do Modrinth:', (e as Error).message);
    }
    await load(stale);
  }
  return unique.flatMap((id) => (rows.has(id) ? [rowToMod(rows.get(id)!)] : cf.has(id) ? [cf.get(id)!] : []));
}

/** Garante que o mod existe no banco (para votos e relações). */
export async function ensureMod(id: string): Promise<ModInfo | undefined> {
  const m = (await getMods([id]))[0];
  if (m?.source === 'curseforge') await ensureCfRow(m.id);
  return m;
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
      const id = depModId(d);
      if (!id || !d.projectId || id === v.modId) continue;
      const cur = out.get(id);
      if (!cur) out.set(id, { projectId: d.projectId, modId: id, type: d.type, loaders: [loader] });
      else {
        if (!cur.loaders.includes(loader)) cur.loaders.push(loader);
        if (DEP_RANK[d.type] < DEP_RANK[cur.type]) cur.type = d.type;
      }
    }
  return [...out.values()];
}

const syncing = new Map<string, Promise<void>>();

async function modrinthVersions(modId: string) {
  const versions = (await modrinth.versions(modId.slice(3))).map(convertVersion);
  // dependências que só informam version_id: descobre o projeto
  const orphan = [...new Set(versions.flatMap((v) => v.deps.filter((d) => !d.projectId && d.versionId).map((d) => d.versionId!)))];
  if (orphan.length) {
    const map = new Map<string, string>();
    for (let i = 0; i < orphan.length; i += 100) for (const v of await modrinth.versionsByIds(orphan.slice(i, i + 100))) map.set(v.id, v.project_id);
    for (const v of versions) v.deps = v.deps.map((d) => (!d.projectId && d.versionId && map.has(d.versionId) ? { ...d, projectId: map.get(d.versionId) } : d));
  }
  return versions;
}

/** Versões de um mod do CurseForge: da memória ou da API (nunca do banco). */
async function cfVersions(modId: string) {
  const e = cfVersionMemory.get(modId);
  if (fresh(e)) return e;
  let p = syncing.get(modId);
  if (!p) {
    p = (async () => {
      const mod = (await cfMods([modId])).get(modId);
      if (!mod) throw new Error('mod não encontrado no CurseForge');
      const files = await curseforge.files(Number(modId.slice(3)));
      const versions = files
        .filter((f) => f.isAvailable !== false && !f.isServerPack)
        .map((f) => convertCfFile(f, mod.url))
        .sort((a, b) => b.datePublished.localeCompare(a.datePublished));
      const summary = summarizeDeps(versions);
      cfVersionMemory.set(modId, { versions, summary, at: Date.now() });
      // dependências também (nome e ícone para os avisos e o grafo)
      await getMods(summary.map((d) => depModId(d)!));
    })().finally(() => syncing.delete(modId));
    syncing.set(modId, p);
  }
  await p;
  return cfVersionMemory.get(modId);
}

async function syncOne(modId: string) {
  const versions = await modrinthVersions(modId);
  const summary = summarizeDeps(versions);
  await db.transaction().execute(async (trx) => {
    await trx.deleteFrom('mod_version').where('mod_id', '=', modId).execute();
    for (let i = 0; i < versions.length; i += 200)
      await trx
        .insertInto('mod_version')
        .values(versions.slice(i, i + 200).map((v) => ({ id: v.id, mod_id: modId, date_published: v.datePublished, data: JSON.stringify(v) })))
        .onConflict((oc) => oc.column('id').doNothing())
        .execute();
    await trx
      .updateTable('mod')
      .set({ versions_synced_at: Date.now(), dep_summary: JSON.stringify(summary) })
      .where('id', '=', modId)
      .execute();
  });
  // dependências também entram no catálogo (nome e ícone para os avisos e o grafo)
  await getMods(summary.map((d) => depModId(d)!));
}

/** Baixa (ou renova) as versões dos mods informados. Falhas individuais são ignoradas. */
export async function syncVersions(modIds: string[]) {
  const mods = await getMods(modIds.filter((id) => id.startsWith('mr-')));
  const stale = mods.filter((m) => !m.versionsSyncedAt || Date.now() - m.versionsSyncedAt > VERSIONS_MAX_AGE);
  const cfIds = curseforgeEnabled() ? modIds.filter((id) => /^cf-\d+$/.test(id)) : [];
  await Promise.all([
    ...stale.map((m) => {
      let p = syncing.get(m.id);
      if (!p) {
        p = syncOne(m.id)
          .catch((e) => console.warn(`[mods] versões de ${m.name}:`, (e as Error).message))
          .finally(() => syncing.delete(m.id));
        syncing.set(m.id, p);
      }
      return p;
    }),
    ...cfIds.map((id) => cfVersions(id).catch((e) => console.warn(`[mods] versões de ${id}:`, (e as Error).message))),
  ]);
}

/** Versões dos mods, filtradas pelo loader se informado (um ou vários, separados por vírgula). */
export async function getVersions(modIds: string[], loader?: string): Promise<Record<string, ModVersion[]>> {
  const out: Record<string, ModVersion[]> = {};
  const loaders = loader ? loader.split(',').filter(Boolean) : [];
  const keep = (v: ModVersion | null): v is ModVersion => !!v && (!loaders.length || loaders.some((l) => loaderMatches(v.loaders, l)));
  const mrIds = modIds.filter((id) => !id.startsWith('cf-'));
  for (let i = 0; i < mrIds.length; i += 500) {
    const rows = await db
      .selectFrom('mod_version')
      .select(['mod_id', 'data'])
      .where('mod_id', 'in', mrIds.slice(i, i + 500))
      .orderBy('date_published', 'desc')
      .execute();
    for (const r of rows) {
      const v = parse<ModVersion | null>(r.data, null);
      if (keep(v)) (out[r.mod_id] ??= []).push(v);
    }
  }
  if (curseforgeEnabled())
    for (const id of modIds.filter((x) => /^cf-\d+$/.test(x))) {
      const e = await cfVersions(id).catch(() => undefined);
      const list = e?.versions.filter(keep) ?? [];
      if (list.length) out[id] = list;
    }
  return out;
}

// ---------------- identificar .jar (modo desenvolvedor do Workbench Sync) ----------------

/** Um .jar da pasta mods/ de uma instância, com os hashes que o Workbench Sync calcula. */
export interface LocalJar {
  name: string;
  size: number;
  sha1: string;
  sha512: string;
  /** Impressão digital do CurseForge (murmur2 sem espaços em branco) */
  fingerprint: number;
}

/** O que cada plataforma diz que o .jar é (a versão exata). */
export interface IdentifiedJar {
  jar: LocalJar;
  modrinth?: ModVersion;
  curseforge?: ModVersion;
}

/** Pergunta ao Modrinth (pelo sha512) e ao CurseForge (pela impressão digital) que mod e versão é cada .jar. */
export async function identifyJars(jars: LocalJar[]): Promise<IdentifiedJar[]> {
  const [mr, cf] = await Promise.all([
    modrinth.versionFiles(
      jars.map((j) => j.sha512),
      'sha512',
    ),
    curseforgeEnabled() ? curseforge.fingerprints(jars.map((j) => j.fingerprint)) : Promise.resolve(new Map<number, CfFile>()),
  ]);
  const cfMods = curseforgeEnabled() ? await getMods([...new Set([...cf.values()].map((f) => cfModId(f.modId)))]) : [];
  const cfUrls = new Map(cfMods.map((m) => [m.id, m.url]));
  return jars.map((jar) => {
    const v = mr[jar.sha512];
    const f = cf.get(jar.fingerprint);
    // a versão do Modrinth pode ter vários arquivos: vale o que bate com o .jar
    const mrFile = v?.files.find((x) => x.hashes.sha512 === jar.sha512);
    const mrVersion = v ? convertVersion(v) : undefined;
    if (mrVersion && mrFile) mrVersion.file = { url: mrFile.url, filename: mrFile.filename, size: mrFile.size, sha1: mrFile.hashes.sha1, sha512: mrFile.hashes.sha512 };
    return {
      jar,
      modrinth: mrVersion,
      // a impressão digital é de 32 bits: confere também o sha1, quando o CurseForge informa
      curseforge:
        f && (f.hashes.find((h) => h.algo === 1)?.value?.toLowerCase() ?? jar.sha1) === jar.sha1
          ? convertCfFile(f, cfUrls.get(cfModId(f.modId)) ?? `https://www.curseforge.com/minecraft/mc-mods/${f.modId}`)
          : undefined,
    };
  });
}

// ---------------- busca ----------------

/** IDs da tag e de todas as tags dentro dela (para filtrar por categoria). */
async function tagWithDescendants(tagId: string): Promise<string[]> {
  const all = await db.selectFrom('tag').select(['id', 'parent_id', 'alias_of']).execute();
  const ids = new Set([tagId]);
  for (let grew = true; grew;) {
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

/**
 * Versões pelo ID: as do Modrinth já baixadas pelo servidor; as do CurseForge (`cf-<arquivo>`) sempre direto da
 * API, com o link de download do momento (é por aqui que o manifesto do Workbench Sync pega os links).
 */
export async function getVersionsById(ids: string[]): Promise<ModVersion[]> {
  const out: ModVersion[] = [];
  const mrIds = ids.filter((id) => !id.startsWith('cf-'));
  for (let i = 0; i < mrIds.length; i += 500) {
    const rows = await db
      .selectFrom('mod_version')
      .select('data')
      .where('id', 'in', mrIds.slice(i, i + 500))
      .execute();
    out.push(...rows.map((r) => parse<ModVersion | null>(r.data, null)).filter((v): v is ModVersion => !!v));
  }
  const fileIds = ids.filter((id) => /^cf-\d+$/.test(id)).map((id) => Number(id.slice(3)));
  if (fileIds.length) {
    if (!curseforgeEnabled()) throw new Error('o CurseForge não está configurado neste servidor (falta CURSEFORGE_API_KEY)');
    const files = await curseforge.filesByIds(fileIds);
    const mods = await cfMods([...new Set(files.map((f) => cfModId(f.modId)))]);
    for (const f of files) out.push(convertCfFile(f, mods.get(cfModId(f.modId))?.url ?? `https://www.curseforge.com/minecraft/mc-mods/${f.modId}`));
  }
  return out;
}

/** Loaders aceitos por um filtro de busca ("neoforge,fabric"); Quilt também roda mods de Fabric. */
const searchLoaders = (loader: string) => [...new Set(loader.split(',').flatMap((l) => (l === 'quilt' ? ['quilt', 'fabric'] : [l])))];

export async function searchMods(p: ModSearchParams): Promise<ModSearchResult> {
  const limit = Math.min(Math.max(p.limit ?? 20, 1), 100);
  const offset = Math.max(p.offset ?? 0, 0);

  // Sem filtro de tag, no CurseForge
  if (!p.tag && !p.untagged && p.source === 'curseforge') {
    if (!curseforgeEnabled()) throw new Error('o CurseForge não está configurado neste servidor');
    if (!curseforgeSearchEnabled()) throw new Error('a busca do CurseForge está desligada neste servidor: adicione os mods pelo ID do projeto');
    const r = await curseforge.search(p.q ?? '', { loader: p.loader, mc: p.mc, offset, limit });
    let hits = rememberCfMods(r.hits);
    if (p.env) hits = hits.filter((m) => modEnv(m) === p.env);
    return { hits, total: r.total, from: 'curseforge' };
  }

  // Sem filtro de tag: busca no Modrinth e guarda o que vier
  if (!p.tag && !p.untagged) {
    const r = await modrinth.search(p.q ?? '', { loader: p.loader, mc: p.mc, env: p.env, offset, limit });
    for (const h of r.hits) await upsertHit(h);
    const ids = r.hits.map((h) => mrModId(h.project_id));
    const rows = new Map(
      (
        await db
          .selectFrom('mod')
          .selectAll()
          .where('id', 'in', ids.length ? ids : ['-'])
          .execute()
      ).map((x) => [x.id, x]),
    );
    let hits = ids.filter((id) => rows.has(id)).map((id) => rowToMod(rows.get(id)!));
    // o índice de busca do Modrinth às vezes discorda do cadastro do projeto: vale o cadastro (é o que aparece no site)
    if (p.env) hits = hits.filter((m) => modEnv(m) === p.env);
    return { hits, total: r.total_hits, from: 'modrinth' };
  }

  // Com filtro de tag (ou "sem tag"): só o que o servidor já conhece
  let q = db.selectFrom('mod');
  if (p.tag) q = q.where('id', 'in', acceptedModIds(await tagWithDescendants(p.tag)));
  if (p.untagged) q = q.where('id', 'not in', acceptedModIds());
  // do CurseForge o banco só tem o ID: os filtros são aplicados depois de buscar os dados na API
  const cfIds = curseforgeEnabled() ? (await q.select('id').where('source', '=', 'curseforge').execute()).map((r) => r.id) : [];
  const s = p.q?.trim().toLowerCase();
  const accepted = p.loader ? searchLoaders(p.loader) : [];
  const cfHits = [...(await cfMods(cfIds)).values()].filter(
    (m) =>
      (!s || m.name.toLowerCase().includes(s) || m.slug.includes(s)) &&
      (!accepted.length || m.loaders.some((l) => accepted.includes(l))) &&
      (!p.mc || m.gameVersions.includes(p.mc)) &&
      (!p.env || (ENV_SIDES[p.env].client.includes(m.clientSide) && ENV_SIDES[p.env].server.includes(m.serverSide))),
  );

  q = q.where('source', '!=', 'curseforge');
  if (s) q = q.where((eb) => eb.or([eb(eb.fn('lower', ['name']), 'like', `%${s}%`), eb('slug', 'like', `%${s}%`)]));
  if (p.loader) q = q.where(sql<boolean>`exists (select 1 from json_each(mod.loaders) where value in (${sql.join(accepted)}))`);
  if (p.mc) q = q.where(sql<boolean>`exists (select 1 from json_each(mod.game_versions) where value = ${p.mc})`);
  if (p.env) q = q.where('client_side', 'in', ENV_SIDES[p.env].client).where('server_side', 'in', ENV_SIDES[p.env].server);
  const total = Number((await q.select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirst())?.n ?? 0) + cfHits.length;
  // junta as duas listas na mesma ordem (mais baixados primeiro) e corta a página
  const rows = await q
    .selectAll()
    .orderBy('downloads', 'desc')
    .orderBy('name')
    .limit(offset + limit)
    .execute();
  const hits = [...rows.map(rowToMod), ...cfHits].sort((a, b) => b.downloads - a.downloads || a.name.localeCompare(b.name)).slice(offset, offset + limit);
  return { hits, total, from: 'server' };
}
