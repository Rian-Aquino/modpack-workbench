/** Published versions of a modpack: immutable snapshots of the mod list, served to launchers. */

import type { Loader, VersionFile } from './mods.ts';
import { diffFiles, filesDiffSize, type FilesDiff, type PackFile } from './packFiles.ts';
import { sameInstanceSettings, type InstanceSettings } from './instance.ts';
import type { OwnDelivery } from './ownMods.ts';

export type VersionChannel = 'stable' | 'test';
export const CHANNELS: VersionChannel[] = ['stable', 'test'];
/** A mod inside a published version, with everything the launcher needs to download it. */
export interface PackVersionMod {
  modId: string;
  projectId: string;
  slug: string;
  name: string;
  versionId: string;
  versionNumber: string;
  /** Where it goes: client, server or both (no information from the platform = both) */
  side: 'client' | 'server' | 'both';
  /**
   * CurseForge mods store only the file name and the sha1 (empty `url`, `size` 0): the API terms don't allow
   * storing the rest. The server fills in `url`, `size` and, when the author doesn't allow downloads by other apps,
   * `manualUrl` (with an empty `url`) when it builds the manifest.
   */
  file: { url: string; filename: string; size: number; sha1: string; sha512?: string; manualUrl?: string };
  /**
   * Custom mod (outside the platforms) and how it reaches the player. `versionId` is the .jar's sha512. For the
   * ones delivered through the server, `file.url` is empty and the link is built with the manifest.
   */
  own?: OwnDelivery;
  /** Mod ID read from the .jar (custom mods) */
  ownKey?: string;
}

/** Can Workbench Sync deliver the file? (direct link or a page to download by hand, and a hash to verify) */
export const deliverableFile = (f?: VersionFile | null): f is VersionFile => !!f && !!(f.url || f.manualUrl) && !!(f.sha512 || f.sha1);

export interface PackVersion {
  id: string;
  packId: string;
  /** Number chosen by the dev (e.g. 1.4.0), unique within the pack */
  number: string;
  channel: VersionChannel;
  /** Notes written by the dev; the change list is computed by comparing with the previous version */
  notes: string;
  /** Pack name at publishing time */
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion: string;
  mods: PackVersionMod[];
  /** Configs and extra files (old versions: empty) */
  files: PackFile[];
  /** Recommendations for the instance (memory, Java arguments) */
  instance: InstanceSettings;
  createdAt: number;
}

export interface PublishRequest {
  number: string;
  channel: VersionChannel;
  notes: string;
  /** modId -> versionId chosen for each mod of the pack */
  versions: Record<string, string>;
}

export const MAX_NOTES = 5000;
export const MAX_NUMBER = 40;

/** What is enough to compare two versions (a published one, or the pack's current draft). */
export interface VersionSnapshot {
  mcVersion: string;
  loader: string;
  loaderVersion: string;
  mods: { modId: string; name: string; versionId: string; versionNumber: string }[];
  files: PackFile[];
  instance: InstanceSettings;
}

export interface VersionDiff {
  added: { modId: string; name: string; versionNumber: string }[];
  removed: { modId: string; name: string; versionNumber: string }[];
  updated: { modId: string; name: string; from: string; to: string }[];
  /** [before, after] when it changed */
  mc?: [string, string];
  loader?: [string, string];
  loaderVersion?: [string, string];
  /** Configs and extra files (only when one changed) */
  files?: FilesDiff;
  /** [before, after] of the instance recommendations, when they changed */
  instance?: [InstanceSettings, InstanceSettings];
}

export function diffVersions(prev: VersionSnapshot | null, cur: VersionSnapshot): VersionDiff {
  const before = new Map((prev?.mods ?? []).map((m) => [m.modId, m]));
  const after = new Map(cur.mods.map((m) => [m.modId, m]));
  const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
  const d: VersionDiff = {
    added: cur.mods
      .filter((m) => !before.has(m.modId))
      .map(({ modId, name, versionNumber }) => ({ modId, name, versionNumber }))
      .sort(byName),
    removed: [...before.values()]
      .filter((m) => !after.has(m.modId))
      .map(({ modId, name, versionNumber }) => ({ modId, name, versionNumber }))
      .sort(byName),
    updated: cur.mods
      .filter((m) => before.has(m.modId) && before.get(m.modId)!.versionId !== m.versionId)
      .map((m) => ({ modId: m.modId, name: m.name, from: before.get(m.modId)!.versionNumber, to: m.versionNumber }))
      .sort(byName),
  };
  const files = diffFiles(prev?.files ?? [], cur.files);
  if (filesDiffSize(files)) d.files = files;
  if (prev && !sameInstanceSettings(prev.instance, cur.instance)) d.instance = [prev.instance ?? {}, cur.instance ?? {}];
  if (prev) {
    if (prev.mcVersion !== cur.mcVersion) d.mc = [prev.mcVersion, cur.mcVersion];
    if (prev.loader !== cur.loader) d.loader = [prev.loader, cur.loader];
    if (prev.loaderVersion !== cur.loaderVersion) d.loaderVersion = [prev.loaderVersion, cur.loaderVersion];
  }
  return d;
}

export const diffSize = (d: VersionDiff) =>
  d.added.length + d.removed.length + d.updated.length + (d.mc ? 1 : 0) + (d.loader ? 1 : 0) + (d.loaderVersion ? 1 : 0) + filesDiffSize(d.files) + (d.instance ? 1 : 0);

export type Bump = 'patch' | 'minor' | 'major';
/** Next number from the last one (1.2.3 → 1.2.4 / 1.3.0 / 2.0.0). With no previous version: 1.0.0. */
export function suggestNumber(last: string | undefined, bump: Bump): string {
  if (!last) return '1.0.0';
  const m = last.match(/^v?(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return '';
  const [maj, min, pat] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (bump === 'major') return `${maj + 1}.0.0`;
  if (bump === 'minor') return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}

/** Suggests the kind of change: mods removed or MC/loader changed → major; new mods → minor; otherwise patch. */
export function suggestBump(d: VersionDiff): Bump {
  if (d.mc || d.loader || d.removed.length) return 'major';
  if (d.added.length) return 'minor';
  return 'patch';
}
