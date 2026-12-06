import { createHash, randomBytes } from 'node:crypto';
import { HTTPException } from 'hono/http-exception';
import { audit, db } from './db.ts';
import { env } from './env.ts';
import { getMods, getVersionsById, identifyJars, syncVersions, type IdentifiedJar } from './mods.ts';
import type { ModVersion } from '../../shared/mods.ts';
import type { PackVersionMod } from '../../shared/packVersions.ts';
import type { DevConflict, DevJar, DevPushRequest, DevPushResult } from '../../shared/devPush.ts';
import { checkFileList, diffFiles, filesDiffSize, isIgnoredFile, sortFiles, type FilesDiff, type PackFile } from '../../shared/packFiles.ts';
import { isOwnModId, matchOwnMod, MAX_OWN_JAR, ownModFromJar, validJarName, type JarMeta, type OwnMod } from '../../shared/ownMods.ts';
import { missingBlobs } from './blobs.ts';
import { DRAFT_ACTIONS, packRole, userNames } from './packAccess.ts';

/**
 * Workbench Sync developer mode (see shared/devPush.ts): keys, and pushing the list of mods and configs from
 * an instance to the pack's draft, merging it with what other editors changed.
 */

export const newDevKey = () => `wbdev_${randomBytes(24).toString('base64url')}`;
export const hashDevKey = (key: string) => createHash('sha256').update(key).digest('hex');

/** The pack and the key's owner (the key only works while that person is the owner or an editor of the pack). */
export async function packForDevKey(key: string) {
  const row = await db
    .selectFrom('pack_dev_key')
    .innerJoin('pack', 'pack.id', 'pack_dev_key.pack_id')
    .selectAll('pack')
    .select(['pack_dev_key.user_id as key_user'])
    .where('pack_dev_key.key_hash', '=', hashDevKey(key))
    .executeTakeFirst();
  if (!row || !(await packRole(row, row.key_user))) throw new HTTPException(401, { message: 'Invalid or revoked developer key. Download the developer instance again from the site.' });
  await db.updateTable('pack_dev_key').set({ last_used_at: Date.now() }).where('pack_id', '=', row.id).where('user_id', '=', row.key_user).execute();
  return row;
}

const MAX_JARS = 2000;

const cleanMeta = (m: unknown): JarMeta | undefined => {
  if (!m || typeof m !== 'object') return undefined;
  const o = m as Record<string, unknown>;
  const s = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const meta = { id: s(o.id, 100), name: s(o.name, 120), version: s(o.version, 100) };
  return meta.id || meta.name ? meta : undefined;
};

function validJars(body: DevPushRequest): DevJar[] {
  const jars = Array.isArray(body.jars) ? body.jars : [];
  if (jars.length > MAX_JARS) throw new HTTPException(400, { message: `Too many mods (max. ${MAX_JARS}).` });
  return jars.map((j) => {
    const ok =
      j &&
      validJarName(j.name) &&
      Number.isFinite(j.size) &&
      /^[0-9a-f]{40}$/.test(j.sha1) &&
      /^[0-9a-f]{128}$/.test(j.sha512) &&
      Number.isInteger(j.fingerprint) &&
      j.fingerprint >= 0 &&
      j.fingerprint <= 0xffffffff;
    if (!ok) throw new HTTPException(400, { message: 'Invalid file list.' });
    return { name: j.name, size: j.size, sha1: j.sha1, sha512: j.sha512, fingerprint: j.fingerprint, meta: cleanMeta(j.meta) };
  });
}

type PackRow = Awaited<ReturnType<typeof packForDevKey>>;

/** The configs the instance sent, minus the ignored ones. undefined = the instance sent no configs (old mod). */
function instanceFiles(body: DevPushRequest, ignored: string[]): { files: PackFile[]; untouched: Set<string>; skipped: number } | undefined {
  if (body.files === undefined) return undefined;
  const problem = checkFileList(body.files);
  if (problem) throw new HTTPException(400, { message: problem });
  const files = body.files.map(({ path, sha512, size }) => ({ path, sha512, size }));
  const kept = files.filter((f) => !isIgnoredFile(f.path, ignored));
  const untouched = new Set(body.files.filter((f) => f.untouched === true).map((f) => f.path));
  return { files: sortFiles(kept), untouched, skipped: files.length - kept.length };
}

/**
 * Snapshot of what matters for merging changes. Catalog mods: modId → version (`*` = no version pinned in the
 * draft); custom mods: id → sha512 of the .jar; configs: path → sha512.
 */
interface DevSnapshot {
  mods: Record<string, string>;
  files: Record<string, string>;
  mc: string;
  loaderVersion: string;
}

const AUTO = '*';

function versionSnapshot(v: { mods: string; files: string; mc_version: string; loader_version: string }): DevSnapshot {
  const mods: PackVersionMod[] = JSON.parse(v.mods);
  const files: PackFile[] = JSON.parse(v.files || '[]');
  return {
    mods: Object.fromEntries(mods.map((m) => [m.modId, m.own ? (m.file.sha512 ?? m.versionId) : m.versionId])),
    files: Object.fromEntries(files.map((f) => [f.path, f.sha512])),
    mc: v.mc_version,
    loaderVersion: v.loader_version,
  };
}

/**
 * Compares the instance with the pack's draft and, with `apply`, saves. Only what the instance changed since the base
 * (this editor's last push, or the published version it installed) goes into the draft; the rest of the draft
 * (including what other editors did) stays. With no base at all, the draft becomes the same as the instance.
 */
export async function devPush(pack: PackRow, body: DevPushRequest): Promise<DevPushResult> {
  const userId = pack.key_user;
  const jars = validJars(body);
  let identified: IdentifiedJar[];
  try {
    identified = await identifyJars(jars);
  } catch (e) {
    throw new HTTPException(502, { message: `Couldn't identify the mods: ${(e as Error).message}` });
  }
  const jarBySha = new Map(jars.map((j) => [j.sha512, j]));

  const draftIds: string[] = JSON.parse(pack.mod_ids);
  const draftPinned: Record<string, string> = JSON.parse(pack.pinned);
  const draftOwn: OwnMod[] = JSON.parse(pack.own_mods || '[]');
  const draftFiles: PackFile[] = JSON.parse(pack.files);
  const inDraft = new Set(draftIds);
  const warnings: string[] = [];

  // each .jar becomes a catalog mod; if both platforms know it, the one the draft already uses wins (otherwise, Modrinth)
  const chosen = new Map<string, { version: ModVersion; jar: string }>();
  const unidentified: DevJar[] = [];
  for (const { jar, modrinth, curseforge } of identified) {
    const options = [modrinth, curseforge].filter((v): v is ModVersion => !!v);
    if (!options.length) {
      unidentified.push(jarBySha.get(jar.sha512) ?? (jar as DevJar));
      continue;
    }
    const v = options.find((o) => inDraft.has(o.modId)) ?? options[0];
    const dup = chosen.get(v.modId);
    if (dup) {
      warnings.push(`${dup.jar} and ${jar.name} are the same mod; only the first one goes into the pack.`);
      continue;
    }
    chosen.set(v.modId, { version: v, jar: jar.name });
  }

  // .jar files no platform knows: custom mods (an update is recognized by the mod ID or by the file name)
  const instOwn = new Map<string, { mod: OwnMod; jar: DevJar }>();
  const taken = new Set(draftOwn.map((m) => m.id));
  const tooBig: string[] = [];
  for (const jar of unidentified) {
    if (jar.size > MAX_OWN_JAR) {
      tooBig.push(jar.name);
      continue;
    }
    const existing = matchOwnMod(draftOwn, jar);
    if (existing && instOwn.has(existing.id)) {
      warnings.push(`${instOwn.get(existing.id)!.jar.name} and ${jar.name} look like the same custom mod; only the first one goes into the pack.`);
      continue;
    }
    const { mod, warning } = ownModFromJar(jar, existing, taken);
    taken.add(mod.id);
    if (warning) warnings.push(warning);
    instOwn.set(mod.id, { mod, jar });
  }
  if (tooBig.length) warnings.push(`Over ${MAX_OWN_JAR / 1024 / 1024} MB, left out of the pack: ${tooBig.join(', ')}.`);

  // base: what this instance sent last (if it didn't install another version since) or the version it has
  const baseVersionId = String(body.baseVersionId ?? '');
  const stored = await db.selectFrom('pack_dev_base').selectAll().where('pack_id', '=', pack.id).where('user_id', '=', userId).executeTakeFirst();
  let base: DevSnapshot | null = null;
  let baseAt = 0;
  if (stored && stored.version_id === baseVersionId) {
    base = JSON.parse(stored.snapshot);
    baseAt = stored.updated_at;
  } else if (baseVersionId) {
    const vr = await db
      .selectFrom('pack_version')
      .select(['mods', 'files', 'mc_version', 'loader_version', 'created_at'])
      .where('id', '=', baseVersionId)
      .where('pack_id', '=', pack.id)
      .executeTakeFirst();
    if (vr) {
      base = versionSnapshot(vr);
      baseAt = vr.created_at;
    }
  }

  const sent = instanceFiles(body, JSON.parse(pack.ignored_files));
  const draft: DevSnapshot = {
    mods: {
      ...Object.fromEntries(draftIds.map((id) => [id, draftPinned[id] ?? base?.mods[id] ?? AUTO])),
      ...Object.fromEntries(draftOwn.map((m) => [m.id, m.file.sha512])),
    },
    files: Object.fromEntries(draftFiles.map((f) => [f.path, f.sha512])),
    mc: pack.mc_version,
    loaderVersion: pack.loader_version,
  };
  const inst: DevSnapshot = {
    mods: {
      ...Object.fromEntries([...chosen].map(([id, { version }]) => [id, version.id])),
      ...Object.fromEntries([...instOwn].map(([id, { mod }]) => [id, mod.file.sha512])),
    },
    files: {},
    mc: body.mc || pack.mc_version,
    loaderVersion: body.loaderVersion || pack.loader_version,
  };
  const b = base ?? draft;

  // configs: an untouched file (as the mod generated it) says nothing; a new one only goes in if the developer chose it
  const include = Array.isArray(body.include) ? new Set(body.include.filter((p) => typeof p === 'string')) : null;
  const candidates: PackFile[] = [];
  if (!sent) inst.files = draft.files;
  else
    for (const f of sent.files) {
      const known = f.path in b.files || f.path in draft.files;
      if (include && sent.untouched.has(f.path)) {
        if (f.path in b.files) inst.files[f.path] = b.files[f.path];
      } else if (include && !known) {
        candidates.push(f);
        if (include.has(f.path)) inst.files[f.path] = f.sha512;
      } else inst.files[f.path] = f.sha512;
    }

  // names and version numbers, for the list and the conflicts
  const latest = await db.selectFrom('pack_version').select(['id', 'number', 'mods']).where('pack_id', '=', pack.id).orderBy('created_at', 'desc').limit(1).executeTakeFirst();
  const published = new Map((latest ? (JSON.parse(latest.mods) as PackVersionMod[]) : []).map((m) => [m.modId, m]));
  const catalogIds = [...new Set([...Object.keys(draft.mods), ...Object.keys(inst.mods), ...Object.keys(b.mods)])].filter((id) => !isOwnModId(id));
  const names = new Map((await getMods(catalogIds)).map((m) => [m.id, m.name]));
  const ownById = new Map([...draftOwn.map((m) => [m.id, m] as const), ...[...instOwn].map(([id, { mod }]) => [id, mod] as const)]);
  const name = (id: string) => ownById.get(id)?.name ?? names.get(id) ?? published.get(id)?.name ?? id;
  const versionIds = [...new Set([...Object.entries(draft.mods), ...Object.entries(b.mods)].filter(([id, v]) => !isOwnModId(id) && v !== AUTO).map(([, v]) => v))];
  const versions = new Map([...chosen.values()].map(({ version }) => [version.id, version]));
  try {
    for (const v of await getVersionsById(versionIds.filter((id) => !versions.has(id)))) versions.set(v.id, v);
  } catch {
    // without the old numbers, shows whatever there is
  }
  const ownBySha = new Map([...draftOwn, ...[...instOwn.values()].map((x) => x.mod)].map((m) => [m.file.sha512, m]));
  const label = (id: string, v: string | undefined) => {
    if (v === undefined) return '';
    if (v === AUTO) return 'automatic version';
    if (isOwnModId(id)) {
      const m = ownBySha.get(v);
      return m ? m.version || m.file.filename : 'another file';
    }
    return versions.get(v)?.versionNumber ?? (published.get(id)?.versionId === v ? published.get(id)!.versionNumber : 'another version');
  };

  // merge: changes what the instance changed since the base; what only the draft changed stays; both changed = conflict
  const keep = new Set(Array.isArray(body.keepDraft) ? body.keepDraft.filter((k) => typeof k === 'string') : []);
  const conflicts: DevConflict[] = [];
  const pick = (key: string, conflictName: string, bv: string | undefined, iv: string | undefined, dv: string | undefined, show: (v: string | undefined) => string) => {
    if (iv === bv) return dv;
    if (dv === bv || dv === iv) return iv;
    conflicts.push({ key, name: conflictName, draft: show(dv), instance: show(iv) });
    return keep.has(key) ? dv : iv;
  };
  const merged = (kind: 'mod' | 'file', bm: Record<string, string>, im: Record<string, string>, dm: Record<string, string>) => {
    const out: Record<string, string> = {};
    for (const k of new Set([...Object.keys(dm), ...Object.keys(bm), ...Object.keys(im)])) {
      const r = kind === 'mod' ? pick(`mod:${k}`, name(k), bm[k], im[k], dm[k], (v) => label(k, v)) : pick(`file:${k}`, k, bm[k], im[k], dm[k], (v) => (v === undefined ? '' : 'different content'));
      if (r !== undefined) out[k] = r;
    }
    return out;
  };
  const res: DevSnapshot = {
    mods: merged('mod', b.mods, inst.mods, draft.mods),
    files: merged('file', b.files, inst.files, draft.files),
    mc: pick('mc', 'Minecraft', b.mc, inst.mc, draft.mc, (v) => v ?? '') ?? draft.mc,
    loaderVersion: pick('loaderVersion', `${pack.loader} version`, b.loaderVersion, inst.loaderVersion, draft.loaderVersion, (v) => v || 'no version') ?? draft.loaderVersion,
  };

  // what changes in the draft
  const added: DevPushResult['added'] = [];
  const updated: DevPushResult['updated'] = [];
  const removed: DevPushResult['removed'] = [];
  for (const [id, v] of Object.entries(res.mods)) {
    const was = draft.mods[id];
    if (was === undefined) added.push({ modId: id, name: name(id), version: label(id, v), source: isOwnModId(id) ? 'own' : id.startsWith('cf-') ? 'curseforge' : 'modrinth' });
    else if (was !== v) updated.push({ modId: id, name: name(id), from: label(id, was), to: label(id, v) });
  }
  for (const [id, v] of Object.entries(draft.mods)) if (!(id in res.mods)) removed.push({ modId: id, name: name(id), version: label(id, v) });
  const byName = <T extends { name: string }>(x: T, y: T) => x.name.localeCompare(y.name);
  added.sort(byName);
  updated.sort(byName);
  removed.sort(byName);

  const sizes = new Map([...draftFiles, ...(sent?.files ?? [])].map((f) => [`${f.path}\n${f.sha512}`, f.size]));
  const nextFiles = sortFiles(Object.entries(res.files).map(([path, sha512]) => ({ path, sha512, size: sizes.get(`${path}\n${sha512}`) ?? 0 })));
  const files: FilesDiff = diffFiles(draftFiles, nextFiles);
  const mc: [string, string] | undefined = res.mc !== pack.mc_version ? [pack.mc_version, res.mc] : undefined;
  const loaderVersion: [string, string] | undefined = res.loaderVersion !== pack.loader_version ? [pack.loader_version, res.loaderVersion] : undefined;
  const changed = !!(added.length || removed.length || updated.length || mc || loaderVersion || filesDiffSize(files));

  // new draft
  const modIds = [...draftIds.filter((id) => id in res.mods), ...added.filter((a) => a.source !== 'own').map((a) => a.modId)];
  const pinned: Record<string, string> = {};
  for (const id of modIds) {
    const v = res.mods[id];
    const keptDraft = v === draft.mods[id];
    if (keptDraft ? id in draftPinned : v !== AUTO) pinned[id] = keptDraft ? draftPinned[id] : v;
  }
  const ownOf = (id: string) => {
    const v = res.mods[id];
    const d = draftOwn.find((m) => m.id === id);
    return d && d.file.sha512 === v ? d : instOwn.get(id)?.mod;
  };
  const ownMods = [...draftOwn.map((m) => m.id), ...[...instOwn.keys()].filter((id) => !draftOwn.some((m) => m.id === id))]
    .filter((id) => id in res.mods)
    .map(ownOf)
    .filter((m): m is OwnMod => !!m);

  const fromInstance = new Set([...(sent?.files ?? []).map((f) => f.sha512), ...[...instOwn.values()].map((x) => x.mod.file.sha512)]);
  const missing = await missingBlobs([
    ...nextFiles.map((f) => f.sha512).filter((h) => fromInstance.has(h)),
    // so a ticked candidate is already on the server when the developer sends
    ...candidates.map((f) => f.sha512),
    ...ownMods.filter((m) => m.delivery === 'upload' && fromInstance.has(m.file.sha512)).map((m) => m.file.sha512),
  ]);
  // what the new draft really needs (a candidate left out doesn't block the push)
  const needed = new Set([...nextFiles.map((f) => f.sha512), ...ownMods.map((m) => m.file.sha512)]);
  const missingNeeded = missing.filter((h) => needed.has(h));

  // warnings
  if (body.loader && body.loader !== pack.loader) warnings.unshift(`This instance uses ${body.loader}, and the pack is for ${pack.loader}. The instance doesn't change the pack's loader.`);
  if (latest && latest.id !== baseVersionId)
    warnings.unshift(
      base
        ? `The site already has version ${latest.number}, which this instance hasn't installed yet. What changed in it stays in the draft.`
        : `This instance is not on any published version of the pack (the newest is ${latest.number}): if you send, the draft becomes the same as the instance. Check the list.`,
    );
  const newOwn = added.filter((a) => a.source === 'own').length;
  if (newOwn)
    warnings.push(
      `${newOwn === 1 ? '1 file is' : `${newOwn} files are`} on neither Modrinth nor CurseForge and ${newOwn === 1 ? 'goes' : 'go'} in as a custom mod: the .jar goes to the site's server. On the site you can switch to a link or let players place it by hand.`,
    );
  let others: string[] = [];
  if (base) {
    const rows = await db
      .selectFrom('audit_log')
      .select('user_id')
      .distinct()
      .where('entity', '=', 'pack')
      .where('entity_id', '=', pack.id)
      .where('action', 'in', DRAFT_ACTIONS)
      .where('created_at', '>', baseAt)
      .where('user_id', '!=', userId)
      .execute();
    const ids = rows.map((r) => r.user_id).filter((x): x is string => !!x);
    others = [...(await userNames(ids)).values()].sort((x, y) => x.localeCompare(y));
  }
  if (conflicts.length)
    warnings.push(`${conflicts.length === 1 ? '1 thing changed' : `${conflicts.length} things changed`} here and in the draft in different ways. With no choice, what is in this instance wins.`);

  let applied = false;
  if (body.apply && changed) {
    if (missingNeeded.length) throw new HTTPException(409, { message: `${missingNeeded.length} file(s) missing on the server. Try sending again.` });
    await db
      .updateTable('pack')
      .set({
        mod_ids: JSON.stringify(modIds),
        pinned: JSON.stringify(pinned),
        own_mods: JSON.stringify(ownMods),
        mc_version: res.mc,
        loader_version: res.loaderVersion,
        files: JSON.stringify(nextFiles),
        updated_at: Date.now(),
      })
      .where('id', '=', pack.id)
      .execute();
    await audit(userId, 'pack.dev_push', 'pack', pack.id, {
      added: added.length,
      removed: removed.length,
      updated: updated.length,
      own: newOwn,
      conflicts: conflicts.length,
      files: filesDiffSize(files),
    });
    // gets the versions ready for the builder and for publishing
    void syncVersions(modIds).catch(() => {});
    applied = true;
  }
  if (body.apply) {
    // from now on, this editor's base is what the instance has
    const now = Date.now();
    const snapshot = JSON.stringify(inst);
    await db
      .insertInto('pack_dev_base')
      .values({ pack_id: pack.id, user_id: userId, version_id: baseVersionId, snapshot, updated_at: now })
      .onConflict((oc) => oc.columns(['pack_id', 'user_id']).doUpdateSet({ version_id: baseVersionId, snapshot, updated_at: now }))
      .execute();
  }

  return {
    pack: { name: pack.name, url: `${env.baseUrl}/#/packs/${pack.id}` },
    applied,
    changed,
    added,
    removed,
    updated,
    mc,
    loaderVersion,
    unidentified: unidentified.map((j) => j.name).sort((x, y) => x.localeCompare(y)),
    conflicts,
    others,
    warnings,
    files,
    missingBlobs: missing,
    ignoredFiles: sent?.skipped ?? 0,
    candidates: candidates.filter((f) => !(f.path in res.files)),
  };
}
