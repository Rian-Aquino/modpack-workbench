/**
 * Manifest read by the Workbench Sync mod (the mod that makes the launcher instance match a published
 * version of the pack). The format is ours; incompatible changes bump `format`.
 */

import type { Loader } from './mods.ts';
import type { PackVersion, PackVersionMod, VersionChannel } from './packVersions.ts';
import type { InstanceSettings } from './instance.ts';

/**
 * 1: only files with a direct link and sha512 (Modrinth). 2: may have sha1 instead of sha512, and files
 * with an empty `url` and `manual` (CurseForge). 3: configs and extra files outside mods/ (the mod only overwrites
 * a config when the pack changed that file, and doesn't delete the ones that leave the pack). 4: `local` files, with
 * no link or page (a custom mod each player places by hand). The site sends the lowest format that works, so older
 * mods keep reading it.
 */
export const SYNC_FORMAT = 4;
export const SYNC_MOD_ID = 'workbench_sync';
export const SYNC_CONFIG_PATH = `config/${SYNC_MOD_ID}.json`;

export interface SyncFile {
  /** Path relative to the instance folder (e.g. mods/sodium-0.6.jar) */
  path: string;
  /** Empty when the file has to be downloaded by hand (see `manual`) */
  url: string;
  sha512?: string;
  sha1?: string;
  /** Page where the player downloads the file (the author doesn't allow downloads by other apps) */
  manual?: string;
  /** No link or page: the player gets the file from the pack builder and places it by hand (format 4) */
  local?: true;
  size: number;
  /**
   * Mod side. The client installs everything (server-only mods run on the single-player internal server);
   * the dedicated server skips the "client" ones. A required dependency inherits the side of whoever requires it.
   */
  side: 'client' | 'server' | 'both';
  /** Mod name and version (to show in the window) */
  name: string;
  version: string;
  /**
   * Platform project and version of the mod (mods from Modrinth / CurseForge only). Workbench Sync writes the
   * launcher's metadata with it (Prism's mods/.index), so the launcher knows the mod is installed and doesn't
   * download it again as someone else's dependency. Older clients ignore it.
   */
  project?: SyncProject;
}

export interface SyncProject {
  platform: 'modrinth' | 'curseforge';
  /** Modrinth project ID, or the CurseForge project number */
  id: string;
  /** Modrinth version ID, or the CurseForge file number */
  version: string;
  /** Modrinth slug (empty on CurseForge) */
  slug: string;
}

const syncProject = (m: PackVersionMod): SyncProject | undefined => {
  if (m.own || !m.projectId || !m.versionId) return undefined;
  if (m.modId.startsWith('cf-')) return { platform: 'curseforge', id: m.projectId, version: m.versionId.replace(/^cf-/, ''), slug: '' };
  if (m.modId.startsWith('mr-')) return { platform: 'modrinth', id: m.projectId, version: m.versionId, slug: m.slug };
  return undefined;
};

export interface SyncVersionInfo {
  id: string;
  number: string;
  channel: VersionChannel;
  notes: string;
  createdAt: number;
}

export interface SyncManifest {
  format: 1 | 2 | 3 | 4;
  pack: { name: string };
  version: SyncVersionInfo;
  /** Versions up to this one (newest first, max. 20) — the mod shows the notes of the ones the player doesn't have yet */
  history: SyncVersionInfo[];
  minecraft: string;
  loader: { type: Loader; version: string };
  files: SyncFile[];
  /** Recommendations for the instance (only when the dev filled them in; older mods ignore them) */
  instance?: InstanceSettings;
}

const info = (v: PackVersion): SyncVersionInfo => ({ id: v.id, number: v.number, channel: v.channel, notes: v.notes, createdAt: v.createdAt });

/** @param fileUrl download link of a file stored on the server (configs and custom mods), by hash */
export function toSyncManifest(v: PackVersion, history: PackVersion[], fileUrl: (sha512: string) => string): SyncManifest {
  const files: SyncFile[] = v.mods.map((m) => ({
    path: `mods/${m.file.filename}`,
    url: m.own === 'upload' && m.file.sha512 ? fileUrl(m.file.sha512) : m.own === 'local' ? '' : m.file.url,
    ...(m.file.sha512 ? { sha512: m.file.sha512 } : { sha1: m.file.sha1 }),
    ...(m.file.manualUrl && !m.file.url ? { manual: m.file.manualUrl } : {}),
    ...(m.own === 'local' ? { local: true as const } : {}),
    size: m.file.size,
    side: m.side,
    name: m.name,
    version: m.versionNumber,
    ...(syncProject(m) ? { project: syncProject(m) } : {}),
  }));
  const extras: SyncFile[] = (v.files ?? []).map((f) => ({
    path: f.path,
    url: fileUrl(f.sha512),
    sha512: f.sha512,
    size: f.size,
    side: 'both',
    name: f.path,
    version: '',
  }));
  return {
    format: files.some((f) => f.local) ? 4 : extras.length ? 3 : files.every((f) => f.url && f.sha512) ? 1 : 2,
    pack: { name: v.name },
    version: info(v),
    history: history.slice(0, 20).map(info),
    minecraft: v.mcVersion,
    loader: { type: v.loader, version: v.loaderVersion },
    files: [...files, ...extras],
    ...(v.instance && Object.keys(v.instance).length ? { instance: v.instance } : {}),
  };
}
