/** Mod, version and pack types shared between the site and the API. */

import type { PackFile } from './packFiles.ts';
import type { InstanceSettings } from './instance.ts';
import type { OwnMod } from './ownMods.ts';

export type Loader = 'neoforge' | 'fabric' | 'forge' | 'quilt';
export const LOADERS: Loader[] = ['neoforge', 'fabric', 'forge', 'quilt'];

export type ModSource = 'modrinth' | 'curseforge';
export const SOURCES: ModSource[] = ['modrinth', 'curseforge'];
export type SideSupport = 'required' | 'optional' | 'unsupported' | 'unknown';
export type DepType = 'required' | 'optional' | 'incompatible' | 'embedded';

/** Dependency summary (from the newest version for each loader), used by the graph and the mod page. */
export interface DepSummary {
  projectId: string;
  /** Catalog ID (`mr-…` / `cf-…`); missing in old data, which is all from Modrinth */
  modId?: string;
  type: DepType;
  loaders: string[];
}

/** A mod as the server knows it: platform data, stored as mods get used. */
export interface ModInfo {
  /** `mr-<projectId>` for Modrinth, `cf-<id>` for CurseForge */
  id: string;
  source: ModSource;
  projectId: string;
  slug: string;
  name: string;
  description: string;
  iconUrl: string | null;
  url: string;
  /** Platform categories (without the loaders) */
  categories: string[];
  loaders: string[];
  gameVersions: string[];
  clientSide: SideSupport;
  serverSide: SideSupport;
  downloads: number;
  /** null = versions not downloaded by the server yet */
  versionsSyncedAt: number | null;
  depSummary: DepSummary[];
}

export interface VersionDep {
  projectId?: string;
  /** Catalog ID (`mr-…` / `cf-…`); missing in old data, which is all from Modrinth */
  modId?: string;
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
  /**
   * Page to download it by hand, when the author doesn't allow downloads by other apps (CurseForge).
   * In that case `url` is empty.
   */
  manualUrl?: string;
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
  /** Main file of the version */
  file: VersionFile | null;
}

export interface Pack {
  id: string;
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion: string;
  modIds: string[];
  /** modId -> versionId pinned by hand */
  pinned: Record<string, string>;
  /** IDs of dismissed warnings */
  ignoredWarnings: string[];
  /** Configs and extra files of the draft (they come from the instance in developer mode) */
  files: PackFile[];
  /** Paths (or folders, ending in "/") that the instance doesn't send to the draft */
  ignoredFiles: string[];
  /** Recommended memory and Java arguments for the instance */
  instanceSettings: InstanceSettings;
  /** .jar files outside Modrinth and CurseForge (see shared/ownMods.ts) */
  ownMods: OwnMod[];
  /** What the account can do: owner (everything) or editor (draft and versions) */
  role: PackRole;
  /** Owner's name (for editors) */
  ownerName: string;
  /** Code of the secret manifest link (only the owner sees it) */
  shareToken: string;
  createdAt: number;
  updatedAt: number;
}

/** Versions of a loader for an MC version, newest first. */
export interface LoaderVersions {
  versions: { version: string; stable: boolean }[];
  /** Suggested default: the newest stable one (on Forge, the "recommended" one) */
  recommended: string | null;
}

export type PackRole = 'owner' | 'editor';

export type PackPatch = Partial<Pick<Pack, 'name' | 'mcVersion' | 'loader' | 'loaderVersion' | 'modIds' | 'pinned' | 'ignoredWarnings' | 'files' | 'ignoredFiles' | 'instanceSettings' | 'ownMods'>>;

/** Who edits a pack (see the Versions tab). */
export interface PackMembers {
  owner: { id: string; name: string };
  editors: { id: string; name: string; since: number }[];
  /** Invitation code (only the owner sees it); null = invitations turned off */
  invite: string | null;
}

/** One line of the pack's activity log. */
export interface PackActivity {
  id: number;
  action: string;
  user: string;
  data: Record<string, unknown>;
  at: number;
}

export interface ModSearchParams {
  q?: string;
  /** Where to search by text (default: Modrinth). Filtering by tag uses the server's catalog, with both sources. */
  source?: ModSource;
  loader?: string;
  mc?: string;
  /** Community tag (categories include the tags inside them) */
  tag?: string;
  /** Only mods the server knows that have no accepted tag yet */
  untagged?: boolean;
  /** Side where the mod runs */
  env?: KnownEnv;
  offset?: number;
  limit?: number;
}

export interface ModSearchResult {
  hits: ModInfo[];
  total: number;
  /** Where the list came from: Modrinth search or the server's database (tag filter) */
  from: 'modrinth' | 'curseforge' | 'server';
}

export const mrModId = (projectId: string) => `mr-${projectId}`;
export const cfModId = (projectId: string | number) => `cf-${projectId}`;
/** Catalog ID of a dependency's mod (old data only has the Modrinth projectId). */
export const depModId = (d: { modId?: string; projectId?: string }) => d.modId ?? (d.projectId ? mrModId(d.projectId) : undefined);
export const SOURCE_LABEL: Record<ModSource, string> = { modrinth: 'Modrinth', curseforge: 'CurseForge' };
export const MOD_ID_RE = /^(mr|cf)-[\w.-]{1,80}$/;

/** Does the version accept the loader? (Quilt runs Fabric mods) */
export function loaderMatches(versionLoaders: string[], loader: string) {
  if (versionLoaders.includes(loader)) return true;
  return loader === 'quilt' && versionLoaders.includes('fabric');
}

// ---------------------------------------------------------------- side (client / server / both)

/**
 * Where the mod runs — a single property of each mod, computed from what the platform states
 * (Modrinth's `client_side` / `server_side`: required, optional or unsupported).
 */
export type ModEnv = 'client' | 'server' | 'both' | 'unknown';
export type KnownEnv = Exclude<ModEnv, 'unknown'>;
export const ENVS: KnownEnv[] = ['client', 'server', 'both'];

const supports = (s: SideSupport) => s === 'required' || s === 'optional';

export function modEnv(m: Pick<ModInfo, 'clientSide' | 'serverSide'>): ModEnv {
  const c = supports(m.clientSide);
  const s = supports(m.serverSide);
  if (c && m.serverSide === 'unsupported') return 'client';
  if (s && m.clientSide === 'unsupported') return 'server';
  if (c && s) return 'both';
  return 'unknown';
}

export type EnvDetail = 'client' | 'server' | 'bothRequired' | 'clientRequired' | 'serverRequired' | 'both' | 'unknown';

/** Which explanation of the side applies (the site translates it: `mods.envDetail.*`). */
export function envDetailKey(m: Pick<ModInfo, 'clientSide' | 'serverSide'>): EnvDetail {
  const { clientSide: c, serverSide: s } = m;
  switch (modEnv(m)) {
    case 'client':
      return 'client';
    case 'server':
      return 'server';
    case 'both':
      if (c === 'required' && s === 'required') return 'bothRequired';
      if (c === 'required') return 'clientRequired';
      if (s === 'required') return 'serverRequired';
      return 'both';
    default:
      return 'unknown';
  }
}

/** Equivalent filters in Modrinth's format (client_side / server_side). */
export const ENV_SIDES: Record<KnownEnv, { client: SideSupport[]; server: SideSupport[] }> = {
  client: { client: ['required', 'optional'], server: ['unsupported'] },
  server: { client: ['unsupported'], server: ['required', 'optional'] },
  both: { client: ['required', 'optional'], server: ['required', 'optional'] },
};
