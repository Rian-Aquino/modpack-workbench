import { env } from './env.ts';
import type { Loader } from '../../shared/mods.ts';

/**
 * Cliente da API do CurseForge (https://docs.curseforge.com/rest-api/). Exige chave (CURSEFORGE_API_KEY);
 * sem ela, o site funciona só com o Modrinth.
 *
 * Os termos da API proíbem salvar ou guardar em cache o que vem dela (como o packwiz faz, guardamos só os IDs;
 * veja "CurseForge" em mods.ts).
 */

const API = 'https://api.curseforge.com/v1';
export const MINECRAFT_GAME_ID = 432;
export const MODS_CLASS_ID = 6;

export const curseforgeEnabled = () => !!env.curseforgeKey;
export const curseforgeSearchEnabled = () => curseforgeEnabled() && env.curseforgeSearch;

export const CF_LOADER: Record<Loader, number> = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
/** Nomes de loader que aparecem em `gameVersions` dos arquivos */
export const CF_LOADER_NAMES: Record<string, Loader> = { Forge: 'forge', NeoForge: 'neoforge', Fabric: 'fabric', Quilt: 'quilt' };
const LOADER_BY_TYPE: Record<number, Loader> = { 1: 'forge', 4: 'fabric', 5: 'quilt', 6: 'neoforge' };
export const cfLoaderOfType = (t: number | null | undefined) => (t ? LOADER_BY_TYPE[t] : undefined);

const MAX_CONCURRENT = 4;
let active = 0;
const queue: (() => void)[] = [];

async function acquire() {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  if (!env.curseforgeKey) throw new Error('CurseForge não configurado (falta CURSEFORGE_API_KEY no server/.env)');
  for (let attempt = 0; ; attempt++) {
    await acquire();
    let res: Response;
    try {
      res = await fetch(API + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-api-key': env.curseforgeKey, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } finally {
      release();
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      continue;
    }
    if (res.status === 403)
      throw new Error(
        path.startsWith('/mods/search')
          ? 'a chave do CurseForge funciona, mas não tem acesso à busca (o CurseForge libera a busca só para algumas chaves)'
          : 'o CurseForge recusou a chave da API (CURSEFORGE_API_KEY)',
      );
    if (!res.ok) throw new Error(`CurseForge respondeu ${res.status} em ${path.split('?')[0]}`);
    return (await res.json()) as T;
  }
}

export interface CfFileIndex {
  gameVersion: string;
  fileId: number;
  filename: string;
  releaseType: number;
  modLoader: number | null;
}

export interface CfMod {
  id: number;
  gameId: number;
  classId: number | null;
  name: string;
  slug: string;
  summary: string;
  links: { websiteUrl: string | null };
  downloadCount: number;
  logo: { thumbnailUrl: string | null; url: string | null } | null;
  categories: { id: number; name: string; slug: string }[];
  latestFiles: CfFile[];
  latestFilesIndexes: CfFileIndex[];
  allowModDistribution: boolean | null;
}

export interface CfFile {
  id: number;
  modId: number;
  isAvailable: boolean;
  displayName: string;
  fileName: string;
  releaseType: number;
  hashes: { value: string; algo: number }[];
  fileDate: string;
  fileLength: number;
  downloadUrl: string | null;
  gameVersions: string[];
  dependencies: { modId: number; relationType: number }[];
  isServerPack: boolean | null;
  fileFingerprint?: number;
}

interface Paged<T> {
  data: T[];
  pagination: { index: number; pageSize: number; resultCount: number; totalCount: number };
}

const PAGE = 50;
/** A API não devolve além de index + pageSize = 10.000 */
const MAX_RESULTS = 10_000;

export const curseforge = {
  async mods(ids: number[]): Promise<CfMod[]> {
    const out: CfMod[] = [];
    for (let i = 0; i < ids.length; i += 200) out.push(...(await call<{ data: CfMod[] }>('/mods', { modIds: ids.slice(i, i + 200), filterPcOnly: true })).data);
    // só mods de Minecraft (não modpacks, resource packs etc.: o Workbench Sync põe tudo em mods/)
    return out.filter((m) => m.gameId === MINECRAFT_GAME_ID && m.classId === MODS_CLASS_ID);
  },

  /** Todos os arquivos do mod (as páginas depois da primeira são pedidas em paralelo). */
  async files(modId: number): Promise<CfFile[]> {
    const first = await call<Paged<CfFile>>(`/mods/${modId}/files?index=0&pageSize=${PAGE}`);
    const total = Math.min(first.pagination.totalCount, MAX_RESULTS);
    const rest: Promise<Paged<CfFile>>[] = [];
    for (let index = PAGE; index < total; index += PAGE) rest.push(call<Paged<CfFile>>(`/mods/${modId}/files?index=${index}&pageSize=${Math.min(PAGE, MAX_RESULTS - index)}`));
    return [...first.data, ...(await Promise.all(rest)).flatMap((p) => p.data)];
  },

  /** Identifica arquivos pela impressão digital (murmur2 do CurseForge). Devolve fingerprint -> arquivo. */
  async fingerprints(fps: number[]): Promise<Map<number, CfFile>> {
    const out = new Map<number, CfFile>();
    for (let i = 0; i < fps.length; i += 500) {
      const r = await call<{ data: { exactMatches: { id: number; file: CfFile }[] } }>(`/fingerprints/${MINECRAFT_GAME_ID}`, { fingerprints: fps.slice(i, i + 500) });
      for (const m of r.data.exactMatches ?? []) if (m.file?.fileFingerprint != null) out.set(m.file.fileFingerprint, m.file);
    }
    return out;
  },

  /** Arquivos específicos pelo ID (com o link de download do momento). */
  async filesByIds(fileIds: number[]): Promise<CfFile[]> {
    const out: CfFile[] = [];
    for (let i = 0; i < fileIds.length; i += 500) out.push(...(await call<{ data: CfFile[] }>('/mods/files', { fileIds: fileIds.slice(i, i + 500) })).data);
    return out;
  },

  async search(query: string, opts: { loader?: string; mc?: string; offset?: number; limit?: number }) {
    const limit = Math.min(opts.limit ?? 20, PAGE);
    const offset = Math.min(opts.offset ?? 0, MAX_RESULTS - limit);
    const params = new URLSearchParams({
      gameId: String(MINECRAFT_GAME_ID),
      classId: String(MODS_CLASS_ID),
      // 2 = popularidade (o CurseForge não tem ordem por relevância)
      sortField: '2',
      sortOrder: 'desc',
      index: String(offset),
      pageSize: String(limit),
    });
    if (query.trim()) params.set('searchFilter', query.trim());
    if (opts.mc) params.set('gameVersion', opts.mc);
    // a API pede o loader junto com a versão do MC; com vários (pack com Sinytra Connector), vale o do pack
    const loader = opts.loader?.split(',')[0] as Loader | undefined;
    if (loader && opts.mc && CF_LOADER[loader]) params.set('modLoaderType', String(CF_LOADER[loader]));
    const r = await call<Paged<CfMod>>(`/mods/search?${params}`);
    return { hits: r.data, total: Math.min(r.pagination.totalCount, MAX_RESULTS) };
  },
};
