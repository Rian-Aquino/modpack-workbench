import type { DepType, Mod, ModVersion, SideSupport } from './types';
import { mrModId } from './db';
import { suggestTags } from './featureKb';

const API = 'https://api.modrinth.com/v2';

// ---- rate limiting simples: no máximo N requisições simultâneas, e espera em 429 ----
const MAX_CONCURRENT = 4;
let active = 0;
const queue: (() => void)[] = [];
let pausedUntil = 0;

async function acquire() {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

async function get<T>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await acquire();
    let res: Response;
    try {
      const wait = pausedUntil - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      res = await fetch(API + path);
    } finally {
      release();
    }
    if (res.status === 429 && attempt < 5) {
      const reset = Number(res.headers.get('X-Ratelimit-Reset') ?? '10');
      pausedUntil = Date.now() + Math.max(1, reset) * 1000;
      continue;
    }
    if (res.status === 404) throw new NotFoundError(path);
    if (!res.ok) throw new Error(`Modrinth ${res.status} em ${path}`);
    const remaining = Number(res.headers.get('X-Ratelimit-Remaining') ?? '100');
    if (remaining < 10) {
      const reset = Number(res.headers.get('X-Ratelimit-Reset') ?? '5');
      pausedUntil = Date.now() + reset * 1000;
    }
    return (await res.json()) as T;
  }
}

export class NotFoundError extends Error {}

// ---- tipos da API (apenas o que usamos) ----
export interface MrProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  categories: string[];
  additional_categories?: string[];
  loaders: string[];
  game_versions: string[];
  client_side: SideSupport;
  server_side: SideSupport;
  icon_url: string | null;
  project_type: string;
}

interface MrVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  version_type: 'release' | 'beta' | 'alpha';
  game_versions: string[];
  loaders: string[];
  date_published: string;
  dependencies: { version_id: string | null; project_id: string | null; file_name: string | null; dependency_type: DepType }[];
  files: { url: string; filename: string; primary: boolean; size: number; hashes: { sha1?: string; sha512?: string } }[];
}

export interface MrSearchHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  categories: string[];
  icon_url: string | null;
  downloads: number;
  versions: string[];
  author: string;
}

const enc = (v: unknown) => encodeURIComponent(JSON.stringify(v));

export const modrinth = {
  project: (idOrSlug: string) => get<MrProject>(`/project/${encodeURIComponent(idOrSlug)}`),

  /** Aceita IDs e/ou slugs. Faz lotes de 100. Ignora silenciosamente os que não existem. */
  async projects(idsOrSlugs: string[]): Promise<MrProject[]> {
    const out: MrProject[] = [];
    for (let i = 0; i < idsOrSlugs.length; i += 100) {
      out.push(...(await get<MrProject[]>(`/projects?ids=${enc(idsOrSlugs.slice(i, i + 100))}`)));
    }
    return out;
  },

  versions: (projectId: string) => get<MrVersion[]>(`/project/${projectId}/version?include_changelog=false`),

  versionsByIds: (ids: string[]) => get<MrVersion[]>(`/versions?ids=${enc(ids)}`),

  search(query: string, opts: { loader?: string; mcVersion?: string; offset?: number } = {}) {
    const facets: string[][] = [['project_type:mod']];
    if (opts.loader) facets.push([`categories:${opts.loader}`]);
    if (opts.mcVersion) facets.push([`versions:${opts.mcVersion}`]);
    return get<{ hits: MrSearchHit[]; total_hits: number }>(
      `/search?query=${encodeURIComponent(query)}&limit=20&offset=${opts.offset ?? 0}&facets=${enc(facets)}`,
    );
  },

  gameVersions: () => get<{ version: string; version_type: string; date: string; major: boolean }[]>('/tag/game_version'),
};

const LOADER_CATS = new Set(['fabric', 'forge', 'neoforge', 'quilt', 'liteloader', 'modloader', 'rift', 'babric', 'bukkit', 'paper', 'spigot', 'velocity', 'datapack', 'iris', 'optifine', 'minecraft', 'vanilla', 'canvas']);

export function projectToMod(p: MrProject, existing?: Mod): Mod {
  const now = Date.now();
  const cats = [...new Set([...(p.categories ?? []), ...(p.additional_categories ?? [])])].filter((c) => !LOADER_CATS.has(c));
  return {
    id: mrModId(p.id),
    name: p.title,
    slug: p.slug,
    source: 'modrinth',
    modrinthId: p.id,
    url: `https://modrinth.com/${p.project_type === 'mod' ? 'mod' : p.project_type}/${p.slug}`,
    description: p.description,
    iconUrl: p.icon_url ?? undefined,
    categories: cats,
    loaders: p.loaders ?? [],
    gameVersions: p.game_versions ?? [],
    clientSide: p.client_side,
    serverSide: p.server_side,
    featureTags: existing?.featureTags?.length ? existing.featureTags : suggestTags(p.slug, cats),
    notes: existing?.notes ?? '',
    altUrls: existing?.altUrls,
    bookmarkFolder: existing?.bookmarkFolder,
    curseforgeSlug: existing?.curseforgeSlug,
    needsReview: existing?.needsReview,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    projectSyncedAt: now,
    versionsSyncedAt: existing?.versionsSyncedAt,
  };
}

export function convertVersion(v: MrVersion): ModVersion {
  return {
    id: v.id,
    modId: mrModId(v.project_id),
    name: v.name,
    versionNumber: v.version_number,
    versionType: v.version_type,
    gameVersions: v.game_versions,
    loaders: v.loaders,
    datePublished: v.date_published,
    deps: v.dependencies.map((d) => ({
      projectId: d.project_id ?? undefined,
      versionId: d.version_id ?? undefined,
      fileName: d.file_name ?? undefined,
      type: d.dependency_type,
    })),
    files: v.files.map((f) => ({ url: f.url, filename: f.filename, primary: f.primary, size: f.size, sha1: f.hashes.sha1, sha512: f.hashes.sha512 })),
  };
}
