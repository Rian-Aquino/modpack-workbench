/**
 * Custom mods: .jar files that are on neither Modrinth nor CurseForge (the dev's own mod, a local build, a mod
 * taken down from the platforms). They live in the pack's draft, outside the catalog, and reach players in three ways:
 * - upload: the .jar is stored on the server (by hash) and Workbench Sync downloads it from the site;
 * - url: the dev gives a link (e.g. a GitHub release) and Workbench Sync checks the hash when downloading;
 * - local: the pack only lists the file; each player places the .jar by hand (Workbench Sync looks in Downloads).
 */

import type { PackVersionMod } from './packVersions.ts';

export type OwnDelivery = 'upload' | 'url' | 'local';
export const OWN_DELIVERIES: OwnDelivery[] = ['upload', 'url', 'local'];

export type OwnSide = 'client' | 'server' | 'both';

/** Metadata read from inside the .jar (mods.toml, neoforge.mods.toml, fabric.mod.json, quilt.mod.json). */
export interface JarMeta {
  /** Mod ID (e.g. "create"); empty if the .jar doesn't say */
  id: string;
  name: string;
  version: string;
}

export interface OwnMod {
  /** `own-<slug>`, unique within the pack */
  id: string;
  name: string;
  /** Mod ID read from the .jar: this is how a new .jar is recognized as an update of this mod */
  modKey: string;
  /** Version read from the .jar (empty when the .jar doesn't say) */
  version: string;
  delivery: OwnDelivery;
  /** Download link (only for `url`); it must serve exactly this file */
  url: string;
  side: OwnSide;
  file: { filename: string; size: number; sha1: string; sha512: string };
}

export const OWN_PREFIX = 'own-';
export const isOwnModId = (id: string) => id.startsWith(OWN_PREFIX);
export const MAX_OWN_JAR = 50 * 1024 * 1024;
export const MAX_OWN_MODS = 300;

/** File name without the version: "mymod-neoforge-1.2.3.jar" → "mymod-neoforge" (to recognize the same mod in another version). */
export function fileStem(filename: string) {
  const base = filename.replace(/\.jar$/i, '');
  const cut = base.search(/[-_+ ]v?\d/);
  return (cut > 0 ? base.slice(0, cut) : base).toLowerCase();
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'mod';

/** New ID for a custom mod, without repeating the ones already in the pack. */
export function newOwnModId(meta: JarMeta | undefined, filename: string, taken: Iterable<string>) {
  const used = new Set(taken);
  const base = OWN_PREFIX + slug(meta?.id || fileStem(filename));
  let id = base;
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
  return id;
}

/** The pack's custom mod this .jar updates (same file, same mod ID or same name without the version). */
export function matchOwnMod(list: OwnMod[], jar: { name: string; sha512: string; meta?: JarMeta }) {
  return (
    list.find((m) => m.file.sha512 === jar.sha512) ??
    (jar.meta?.id ? list.find((m) => m.modKey && m.modKey === jar.meta!.id) : undefined) ??
    list.find((m) => fileStem(m.file.filename) === fileStem(jar.name))
  );
}

/** Custom mod from a .jar (new, or updating an existing one: keeps the delivery, the side and the name). */
export function ownModFromJar(
  jar: { name: string; size: number; sha1: string; sha512: string; meta?: JarMeta },
  existing: OwnMod | undefined,
  taken: Iterable<string>,
): { mod: OwnMod; warning?: string } {
  const file = { filename: jar.name, size: jar.size, sha1: jar.sha1, sha512: jar.sha512 };
  const version = jar.meta?.version ?? '';
  if (existing) {
    if (existing.file.sha512 === jar.sha512) return { mod: existing };
    // the link served the old file: it goes through the server until the dev pastes a new link
    const moved = existing.delivery === 'url';
    return {
      mod: { ...existing, modKey: existing.modKey || jar.meta?.id || '', version, file, ...(moved ? { delivery: 'upload' as const, url: '' } : {}) },
      warning: moved ? `${existing.name} has a new file and the old link no longer fits: it now goes through the server (change it on the site if you prefer another link).` : undefined,
    };
  }
  return {
    mod: {
      id: newOwnModId(jar.meta, jar.name, taken),
      name: jar.meta?.name || jar.meta?.id || fileStem(jar.name),
      modKey: jar.meta?.id ?? '',
      version,
      delivery: 'upload',
      url: '',
      side: 'both',
      file,
    },
  };
}

const SHA512_RE = /^[0-9a-f]{128}$/;
const SHA1_RE = /^[0-9a-f]{40}$/;
export const validJarName = (s: unknown): s is string => typeof s === 'string' && /^[^/\\:*?"<>|\u0000-\u001f]{1,200}\.jar$/i.test(s) && !s.startsWith('.');
export const validHttpsUrl = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !!u.hostname && s.length <= 2000;
  } catch {
    return false;
  }
};

/** Checks and normalizes the list that came from the site. Returns the problem message, if any. */
export function cleanOwnMods(list: unknown): OwnMod[] | string {
  if (!Array.isArray(list)) return 'Invalid custom mod list.';
  if (list.length > MAX_OWN_MODS) return `Too many custom mods (max. ${MAX_OWN_MODS}).`;
  const out: OwnMod[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const raw of list) {
    const m = raw as OwnMod;
    const f = m?.file;
    if (!m || typeof m.id !== 'string' || !/^own-[a-z0-9-]{1,70}$/.test(m.id) || ids.has(m.id)) return 'Custom mod with an invalid ID.';
    if (!f || !validJarName(f.filename) || !SHA512_RE.test(f.sha512) || !SHA1_RE.test(f.sha1) || !Number.isFinite(f.size) || f.size <= 0 || f.size > MAX_OWN_JAR)
      return `Invalid file in ${m.name || m.id}.`;
    if (names.has(f.filename.toLowerCase())) return `Two custom mods with the same file: ${f.filename}.`;
    if (!OWN_DELIVERIES.includes(m.delivery)) return `Invalid delivery in ${m.name || m.id}.`;
    const url = m.delivery === 'url' ? String(m.url ?? '').trim() : '';
    if (url && !validHttpsUrl(url)) return `The link of ${m.name || m.id} must start with https://.`;
    ids.add(m.id);
    names.add(f.filename.toLowerCase());
    out.push({
      id: m.id,
      name:
        String(m.name ?? '')
          .trim()
          .slice(0, 120) || f.filename,
      modKey: String(m.modKey ?? '').slice(0, 100),
      version: String(m.version ?? '').slice(0, 100),
      delivery: m.delivery,
      url,
      side: m.side === 'client' || m.side === 'server' ? m.side : 'both',
      file: { filename: f.filename, size: Math.round(f.size), sha1: f.sha1, sha512: f.sha512 },
    });
  }
  return out;
}

/** Custom mods that block publishing (missing link). Files missing on the server are checked separately by the server. */
export const ownModsMissingLink = (list: OwnMod[]) => list.filter((m) => m.delivery === 'url' && !m.url).map((m) => m.name);

/** The custom mod as it goes into a published version. The link of uploaded ones is built with the manifest. */
export function ownToVersionMod(m: OwnMod): PackVersionMod {
  return {
    modId: m.id,
    projectId: '',
    slug: '',
    name: m.name,
    versionId: m.file.sha512,
    versionNumber: m.version || m.file.filename,
    side: m.side,
    own: m.delivery,
    ownKey: m.modKey,
    file: { url: m.delivery === 'url' ? m.url : '', filename: m.file.filename, size: m.file.size, sha1: m.file.sha1, sha512: m.file.sha512 },
  };
}

/** Turns back into a draft custom mod (restoring a published version). */
export function versionModToOwn(m: PackVersionMod): OwnMod {
  return {
    id: m.modId,
    name: m.name,
    modKey: m.ownKey ?? '',
    version: m.versionNumber === m.file.filename ? '' : m.versionNumber,
    delivery: m.own ?? 'upload',
    url: m.own === 'url' ? m.file.url : '',
    side: m.side,
    file: { filename: m.file.filename, size: m.file.size, sha1: m.file.sha1, sha512: m.file.sha512 ?? '' },
  };
}
