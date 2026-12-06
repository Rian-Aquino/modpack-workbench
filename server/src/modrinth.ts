import { ENV_SIDES, type DepType, type KnownEnv, type SideSupport } from '../../shared/mods.ts';

/** Modrinth API client used by the server (with a concurrency limit and backoff on 429). */

const API = 'https://api.modrinth.com/v2';
// Modrinth asks for a User-Agent that identifies the app.
const USER_AGENT = 'modpack-workbench/0.2 (self-hosted)';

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

async function get<T>(path: string, body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await acquire();
    let res: Response;
    try {
      const wait = pausedUntil - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      res = await fetch(API + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'User-Agent': USER_AGENT, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } finally {
      release();
    }
    if (res.status === 429 && attempt < 5) {
      const reset = Number(res.headers.get('X-Ratelimit-Reset') ?? '10');
      pausedUntil = Date.now() + Math.max(1, reset) * 1000;
      continue;
    }
    if (!res.ok) throw new Error(`Modrinth answered ${res.status} on ${path.split('?')[0]}`);
    const remaining = Number(res.headers.get('X-Ratelimit-Remaining') ?? '100');
    if (remaining < 10) pausedUntil = Date.now() + Number(res.headers.get('X-Ratelimit-Reset') ?? '5') * 1000;
    return (await res.json()) as T;
  }
}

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
  downloads: number;
}

export interface MrVersion {
  id: string;
  project_id: string;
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
  project_type: string;
  slug: string;
  title: string;
  description: string;
  categories: string[];
  versions: string[];
  downloads: number;
  icon_url: string | null;
  client_side: SideSupport;
  server_side: SideSupport;
}

const enc = (v: unknown) => encodeURIComponent(JSON.stringify(v));

let gameVersionCache: { at: number; list: string[] } | null = null;

export const modrinth = {
  /** Accepts IDs and/or slugs, in batches of 100. Those that don't exist are ignored. */
  async projects(idsOrSlugs: string[]): Promise<MrProject[]> {
    const out: MrProject[] = [];
    for (let i = 0; i < idsOrSlugs.length; i += 100) out.push(...(await get<MrProject[]>(`/projects?ids=${enc(idsOrSlugs.slice(i, i + 100))}`)));
    return out;
  },

  versions: (projectId: string) => get<MrVersion[]>(`/project/${encodeURIComponent(projectId)}/version?include_changelog=false`),

  versionsByIds: (ids: string[]) => get<MrVersion[]>(`/versions?ids=${enc(ids)}`),

  /** Versions by the hash of a file (identifies a .jar). Returns hash -> version; unknown ones are left out. */
  async versionFiles(hashes: string[], algorithm: 'sha1' | 'sha512'): Promise<Record<string, MrVersion>> {
    const out: Record<string, MrVersion> = {};
    for (let i = 0; i < hashes.length; i += 500) Object.assign(out, await get<Record<string, MrVersion>>('/version_files', { hashes: hashes.slice(i, i + 500), algorithm }));
    return out;
  },

  search(query: string, opts: { loader?: string; mc?: string; env?: KnownEnv; offset?: number; limit?: number }) {
    const facets: string[][] = [['project_type:mod']];
    if (opts.env) {
      facets.push(ENV_SIDES[opts.env].client.map((v) => `client_side:${v}`));
      facets.push(ENV_SIDES[opts.env].server.map((v) => `server_side:${v}`));
    }
    // one or several loaders ("neoforge,fabric" when the pack has Sinytra Connector); Quilt also runs Fabric mods
    if (opts.loader) facets.push([...new Set(opts.loader.split(',').flatMap((l) => (l === 'quilt' ? ['quilt', 'fabric'] : [l])))].map((l) => `categories:${l}`));
    if (opts.mc) facets.push([`versions:${opts.mc}`]);
    const index = query.trim() ? 'relevance' : 'downloads';
    return get<{ hits: MrSearchHit[]; total_hits: number }>(`/search?query=${encodeURIComponent(query)}&index=${index}&limit=${opts.limit ?? 20}&offset=${opts.offset ?? 0}&facets=${enc(facets)}`);
  },

  /** Minecraft versions (releases), newest to oldest. 6 h cache. */
  async gameVersions(): Promise<string[]> {
    if (gameVersionCache && Date.now() - gameVersionCache.at < 6 * 3600_000) return gameVersionCache.list;
    const list = await get<{ version: string; version_type: string; date: string }[]>('/tag/game_version');
    gameVersionCache = {
      at: Date.now(),
      list: list
        .filter((v) => v.version_type === 'release')
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((v) => v.version),
    };
    return gameVersionCache.list;
  },
};

/** Modrinth categories that are really loaders/platforms. */
export const LOADER_CATS = new Set([
  'fabric',
  'forge',
  'neoforge',
  'quilt',
  'liteloader',
  'modloader',
  'rift',
  'babric',
  'bukkit',
  'paper',
  'spigot',
  'velocity',
  'datapack',
  'iris',
  'optifine',
  'minecraft',
  'vanilla',
  'canvas',
  'folia',
  'purpur',
  'sponge',
  'bungeecord',
  'waterfall',
  'legacy-fabric',
  'nilloader',
  'ornithe',
  'java-agent',
]);
