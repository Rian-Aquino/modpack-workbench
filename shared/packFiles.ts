/**
 * Extra pack files (configs and scripts), outside the mods/ folder. They go with every published version and are stored
 * by content (sha512) on the server: the same file in several versions takes space only once.
 *
 * In the player's instance, Workbench Sync only overwrites a file when the pack changed that file: whatever the
 * player changed in a config the pack didn't change stays as it is. A file that leaves the pack stays on disk.
 */

export interface PackFile {
  /** Path relative to the instance folder (e.g. config/jei/jei-client.ini) */
  path: string;
  sha512: string;
  size: number;
}

/** Instance folders that go into the pack (Workbench Sync in developer mode reads and sends these) */
export const FILE_ROOTS = ['config', 'defaultconfigs', 'kubejs'] as const;

export const MAX_FILE_SIZE = 8 * 1024 * 1024;
export const MAX_FILES = 3000;
export const MAX_FILES_TOTAL = 100 * 1024 * 1024;
export const MAX_PATH = 300;

/**
 * Always outside the pack: Workbench Sync's own settings (each instance has its own link), backup and temporary
 * files, Sodium's fingerprint of the computer, and the folders KubeJS generates by itself. Ending in "/" = the whole folder.
 */
export const ALWAYS_IGNORED = ['config/workbench_sync.json', 'config/sodium-fingerprint.json', 'kubejs/exported/', 'kubejs/probe/', 'kubejs/.vscode/'];
const IGNORED_EXT = /\.(bak|old|tmp|temp|lock|log)$|~$/i;

const SHA512_RE = /^[0-9a-f]{128}$/;

/** Accepted path: relative, inside one of the pack folders, with no "..", "\" or control characters. */
export function validFilePath(p: unknown): p is string {
  if (typeof p !== 'string' || !p || p.length > MAX_PATH || /[\u0000-\u001f\\:*?"<>|]/.test(p)) return false;
  const parts = p.split('/');
  if (parts.length < 2 || parts.some((x) => !x || x === '.' || x === '..')) return false;
  return (FILE_ROOTS as readonly string[]).includes(parts[0]);
}

export const validSha512 = (h: unknown): h is string => typeof h === 'string' && SHA512_RE.test(h);

/** Matches a pattern of the ignore list ("folder/" = everything inside it; otherwise, the exact file). */
export const matchesIgnore = (path: string, pattern: string) => (pattern.endsWith('/') ? path.startsWith(pattern) : path === pattern);

/** Is the file left out of the pack (always, or by the pack's ignore list)? */
export function isIgnoredFile(path: string, ignored: readonly string[] = []) {
  return IGNORED_EXT.test(path) || ALWAYS_IGNORED.some((x) => matchesIgnore(path, x)) || ignored.some((x) => matchesIgnore(path, x));
}

/** Checks a list of files (paths, hashes, sizes and limits). Returns the problem message or null. */
export function checkFileList(files: unknown): string | null {
  if (!Array.isArray(files)) return 'Invalid file list.';
  if (files.length > MAX_FILES) return `Too many files (max. ${MAX_FILES}).`;
  let total = 0;
  const seen = new Set<string>();
  for (const f of files as PackFile[]) {
    if (!f || !validFilePath(f.path) || !validSha512(f.sha512) || !Number.isInteger(f.size) || f.size < 0) return `Invalid file: ${String(f?.path ?? '?').slice(0, 80)}`;
    if (f.size > MAX_FILE_SIZE) return `${f.path} is over ${MAX_FILE_SIZE / 1024 / 1024} MB.`;
    if (seen.has(f.path.toLowerCase())) return `Duplicate file: ${f.path}`;
    seen.add(f.path.toLowerCase());
    total += f.size;
  }
  if (total > MAX_FILES_TOTAL) return `The files are over ${MAX_FILES_TOTAL / 1024 / 1024} MB in total.`;
  return null;
}

export const sortFiles = (files: PackFile[]) => [...files].sort((a, b) => a.path.localeCompare(b.path));

export interface FilesDiff {
  added: string[];
  changed: string[];
  removed: string[];
}

export function diffFiles(before: PackFile[], after: PackFile[]): FilesDiff {
  const prev = new Map(before.map((f) => [f.path, f.sha512]));
  const next = new Map(after.map((f) => [f.path, f.sha512]));
  const sort = (a: string[]) => a.sort((x, y) => x.localeCompare(y));
  return {
    added: sort(after.filter((f) => !prev.has(f.path)).map((f) => f.path)),
    changed: sort(after.filter((f) => prev.has(f.path) && prev.get(f.path) !== f.sha512).map((f) => f.path)),
    removed: sort(before.filter((f) => !next.has(f.path)).map((f) => f.path)),
  };
}

export const filesDiffSize = (d?: FilesDiff) => (d ? d.added.length + d.changed.length + d.removed.length : 0);
