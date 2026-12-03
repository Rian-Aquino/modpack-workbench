/** Tipos de mods, versões e packs compartilhados entre o site e a API. */

export type Loader = 'neoforge' | 'fabric' | 'forge' | 'quilt';
export const LOADERS: Loader[] = ['neoforge', 'fabric', 'forge', 'quilt'];

export type ModSource = 'modrinth' | 'curseforge';
export type SideSupport = 'required' | 'optional' | 'unsupported' | 'unknown';
export type DepType = 'required' | 'optional' | 'incompatible' | 'embedded';

/** Resumo das dependências (da versão mais nova de cada loader), usado no grafo e na ficha. */
export interface DepSummary {
  projectId: string;
  type: DepType;
  loaders: string[];
}

/** Um mod como o servidor conhece: dados da plataforma, guardados conforme os mods são usados. */
export interface ModInfo {
  /** `mr-<projectId>` para Modrinth, `cf-<id>` para CurseForge */
  id: string;
  source: ModSource;
  projectId: string;
  slug: string;
  name: string;
  description: string;
  iconUrl: string | null;
  url: string;
  /** Categorias da plataforma (sem os loaders) */
  categories: string[];
  loaders: string[];
  gameVersions: string[];
  clientSide: SideSupport;
  serverSide: SideSupport;
  downloads: number;
  /** null = versões ainda não baixadas pelo servidor */
  versionsSyncedAt: number | null;
  depSummary: DepSummary[];
}

export interface VersionDep {
  projectId?: string;
  versionId?: string;
  fileName?: string;
  type: DepType;
}

export interface VersionFile {
  url: string;
  filename: string;
  size: number;
  sha1?: string;
  sha512?: string;
}

export interface ModVersion {
  id: string;
  modId: string;
  versionNumber: string;
  versionType: 'release' | 'beta' | 'alpha';
  gameVersions: string[];
  loaders: string[];
  datePublished: string;
  deps: VersionDep[];
  /** Arquivo principal da versão */
  file: VersionFile | null;
}

export interface Pack {
  id: string;
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion: string;
  modIds: string[];
  /** modId -> versionId fixado manualmente */
  pinned: Record<string, string>;
  /** IDs de avisos ignorados */
  ignoredWarnings: string[];
  createdAt: number;
  updatedAt: number;
}

export type PackPatch = Partial<Pick<Pack, 'name' | 'mcVersion' | 'loader' | 'loaderVersion' | 'modIds' | 'pinned' | 'ignoredWarnings'>>;

export interface ModSearchParams {
  q?: string;
  loader?: string;
  mc?: string;
  /** Tag da comunidade (categorias incluem as tags dentro delas) */
  tag?: string;
  /** Só mods que o servidor conhece e ainda não têm tag aceita */
  untagged?: boolean;
  offset?: number;
  limit?: number;
}

export interface ModSearchResult {
  hits: ModInfo[];
  total: number;
  /** De onde veio a lista: busca no Modrinth ou banco do servidor (filtro por tag) */
  from: 'modrinth' | 'server';
}

export const mrModId = (projectId: string) => `mr-${projectId}`;
export const MOD_ID_RE = /^(mr|cf)-[\w.-]{1,80}$/;

/** A versão aceita o loader? (Quilt roda mods de Fabric) */
export function loaderMatches(versionLoaders: string[], loader: string) {
  if (versionLoaders.includes(loader)) return true;
  return loader === 'quilt' && versionLoaders.includes('fabric');
}
