export type Loader = 'neoforge' | 'fabric' | 'forge' | 'quilt';
export const LOADERS: Loader[] = ['neoforge', 'fabric', 'forge', 'quilt'];

export type ModSource = 'modrinth' | 'curseforge' | 'manual';
export type SideSupport = 'required' | 'optional' | 'unsupported' | 'unknown';

export interface Mod {
  /** `mr-<projectId>` para Modrinth, `cf-<slug>` para CurseForge sem vínculo, `m-<uuid>` para manual */
  id: string;
  name: string;
  slug?: string;
  source: ModSource;
  modrinthId?: string;
  curseforgeSlug?: string;
  url: string;
  /** Links extras (ex.: CurseForge quando o mod é do Modrinth) */
  altUrls?: string[];
  description?: string;
  iconUrl?: string;
  /** Categorias vindas da fonte (Modrinth) */
  categories: string[];
  loaders: string[];
  gameVersions: string[];
  clientSide?: SideSupport;
  serverSide?: SideSupport;
  /** IDs de FeatureTag */
  featureTags: string[];
  notes: string;
  /** Pasta de origem nos favoritos do navegador, se importado de lá */
  bookmarkFolder?: string;
  /** Precisa de revisão (ex.: vínculo CurseForge→Modrinth feito por slug) */
  needsReview?: boolean;
  importError?: string;
  createdAt: number;
  updatedAt: number;
  projectSyncedAt?: number;
  versionsSyncedAt?: number;
  /** Resumo das dependências (da versão mais nova de cada loader), usado no grafo */
  depSummary?: DepSummary[];
}

export interface DepSummary {
  projectId: string;
  type: DepType;
  loaders: string[];
}

export type DepType = 'required' | 'optional' | 'incompatible' | 'embedded';

export interface VersionDep {
  projectId?: string;
  versionId?: string;
  fileName?: string;
  type: DepType;
}

export interface VersionFile {
  url: string;
  filename: string;
  primary: boolean;
  size: number;
  sha1?: string;
  sha512?: string;
}

export interface ModVersion {
  id: string;
  modId: string;
  name: string;
  versionNumber: string;
  versionType: 'release' | 'beta' | 'alpha';
  gameVersions: string[];
  loaders: string[];
  datePublished: string;
  deps: VersionDep[];
  files: VersionFile[];
}

export interface FeatureTag {
  id: string;
  name: string;
  color: string;
  description?: string;
  /** Se true, ter 2+ mods com essa feature no mesmo pack gera aviso de duplicidade */
  exclusive: boolean;
}

export type RelationType = 'requires' | 'optional' | 'conflicts';

/** Relação definida pelo usuário (complementa as dependências vindas do Modrinth) */
export interface UserRelation {
  id: string;
  fromModId: string;
  toModId: string;
  type: RelationType;
  note?: string;
}

/** Projeto referenciado como dependência mas que não está no catálogo */
export interface ProjectRef {
  id: string; // modrinth project id
  title: string;
  slug: string;
  iconUrl?: string;
}

export interface Pack {
  id: string;
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion?: string;
  modIds: string[];
  /** modId -> versionId fixado manualmente */
  pinned: Record<string, string>;
  /** IDs de avisos ignorados pelo usuário */
  ignoredWarnings: string[];
  notes: string;
  createdAt: number;
  updatedAt: number;
}
