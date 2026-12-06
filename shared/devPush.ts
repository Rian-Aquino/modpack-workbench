/**
 * Workbench Sync developer mode: the pack builder's instance sends the list of .jar files in its mods/ folder
 * and the server turns it into the pack's draft (identifying each .jar on Modrinth and CurseForge).
 * The draft doesn't become a version by itself: versions are still published from the site.
 *
 * Phase 2: the instance also sends the configs (folders in FILE_ROOTS). Sending takes three steps: the preview says
 * what changes and which files the server doesn't have yet (`missingBlobs`); the instance sends those files to
 * POST /api/dev/blobs; and the push with `apply` saves the draft.
 *
 * Phase 3: .jar files no platform knows become custom mods (the .jar goes to the server through
 * PUT /api/dev/blobs/<sha512>), and several editors send changes to the same pack. The server keeps what each
 * editor's instance sent last (the "base") and applies only what the instance changed since then: what another
 * editor did in the draft stays. When both changed the same thing, the window shows the conflict and the sender
 * chooses (`keepDraft`).
 */

import type { FilesDiff, PackFile } from './packFiles.ts';
import type { JarMeta } from './ownMods.ts';

/** Developer kit file, inside the instance folder (outside config/, which will be synced some day) */
export const DEV_CONFIG_PATH = '.workbench_sync/dev.json';

export interface DevConfig {
  /** Where the instance sends the mod list */
  pushUrl: string;
  /** Developer key (goes in the Authorization header) */
  key: string;
  /** Pack name, to show in the window */
  pack: string;
}

export interface DevJar {
  name: string;
  size: number;
  sha1: string;
  sha512: string;
  /** CurseForge fingerprint (murmur2 without whitespace), unsigned */
  fingerprint: number;
  /** ID, name and version read from inside the .jar (used for custom mods) */
  meta?: JarMeta;
}

export interface DevPushRequest {
  /** false = only shows what would change; true = saves to the draft */
  apply: boolean;
  /** Published version installed in the instance (empty if none) */
  baseVersionId: string;
  mc: string;
  loader: string;
  loaderVersion: string;
  jars: DevJar[];
  /**
   * Instance configs (older mods don't send them: then the draft's files stay as they are). `untouched`: the file is
   * still as the mod generated it (or as the developer last chose to leave it out), so it says nothing about the pack.
   */
  files?: (PackFile & { untouched?: boolean })[];
  /**
   * New configs (not in the draft nor in the base) the developer chose to put in the pack. When present, the other new
   * configs stay out and come back as `candidates`; older mods don't send it, and then every new config goes in.
   */
  include?: string[];
  /** Conflicts where the sender prefers what is in the draft (keys from `DevConflict.key`) */
  keepDraft?: string[];
}

/** Something the instance and another editor changed in different ways. */
export interface DevConflict {
  /** `mod:<id>`, `file:<path>`, `mc` or `loaderVersion` */
  key: string;
  name: string;
  /** How it is in the draft and in the instance ("" = not there) */
  draft: string;
  instance: string;
}

export interface DevPushResult {
  pack: { name: string; url: string };
  applied: boolean;
  /** Is there any difference between the instance and the draft? */
  changed: boolean;
  added: { modId: string; name: string; version: string; source: 'modrinth' | 'curseforge' | 'own' }[];
  removed: { modId: string; name: string; version: string }[];
  updated: { modId: string; name: string; from: string; to: string }[];
  /** [draft, instance] when it changed */
  mc?: [string, string];
  loaderVersion?: [string, string];
  /** .jar files no platform knows (they become custom mods) */
  unidentified: string[];
  /** Changed in the instance and in the draft in different ways; with no choice, the instance wins */
  conflicts: DevConflict[];
  /** Other editors who touched the draft since this instance's last push */
  others: string[];
  /** Warnings to show before sending */
  warnings: string[];
  /** Configs that change in the draft (paths) */
  files: FilesDiff;
  /** sha512 of the configs and custom mods the server doesn't have yet (the instance sends them before `apply`) */
  missingBlobs: string[];
  /** How many instance files were left out by the pack's ignore list */
  ignoredFiles: number;
  /** Changed configs that are not in the pack: they only go in if the developer ticks them (`include`) */
  candidates?: PackFile[];
}
