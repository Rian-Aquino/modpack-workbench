import { Hono, type Context, type Next } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { auth, enabledSocial, type SessionUser } from './auth.ts';
import { audit, db, newShareToken } from './db.ts';
import { ensureMod, getMods, getVersions, getVersionsById, searchMods, syncVersions } from './mods.ts';
import { modrinth } from './modrinth.ts';
import { isAccepted, PAIR_KINDS, pairKey, TAG_KINDS, wilson, type CommunityTag, type ModTagScore, type PairClaim, type PairKind, type TagKind } from '../../shared/community.ts';
import {
  depModId,
  ENVS,
  LOADERS,
  MOD_ID_RE,
  modEnv,
  SOURCES,
  type KnownEnv,
  type Loader,
  type ModSource,
  type ModVersion,
  type Pack,
  type PackActivity,
  type PackMembers,
  type PackPatch,
  type PackRole,
} from '../../shared/mods.ts';
import { CHANNELS, deliverableFile, MAX_NOTES, MAX_NUMBER, type PackVersion, type PackVersionMod, type PublishRequest, type VersionChannel } from '../../shared/packVersions.ts';
import { toSyncManifest, SYNC_CONFIG_PATH } from '../../shared/syncManifest.ts';
import { GUEST_SUBSTITUTES } from '../../shared/bridges.ts';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { env } from './env.ts';
import { curseforgeEnabled, curseforgeSearchEnabled } from './curseforge.ts';
import { loaderVersions } from './loaderVersions.ts';
import { devPush, hashDevKey, newDevKey, packForDevKey } from './devPush.ts';
import { DEV_CONFIG_PATH, type DevConfig, type DevPushRequest } from '../../shared/devPush.ts';
import { checkFileList, MAX_FILE_SIZE, sortFiles, validFilePath, validSha512, type PackFile } from '../../shared/packFiles.ts';
import { blobDownloadUrl, createUpload, finishUpload, missingBlobs, putBlob, readBlob, storageMaintenance, usesLocalDisk, validLocalUpload, writeLocalUpload } from './blobs.ts';
import { cleanInstanceSettings, prismInstanceFiles, type InstanceSettings } from '../../shared/instance.ts';
import { cleanOwnMods, matchOwnMod, MAX_OWN_JAR, ownModFromJar, ownModsMissingLink, ownToVersionMod, validJarName, versionModToOwn, type OwnMod } from '../../shared/ownMods.ts';
import { readJarMeta } from './jarMeta.ts';
import { packRole, userNames } from './packAccess.ts';

type Env = { Variables: { user: SessionUser | null } };
export const api = new Hono<Env>();

// ---------------- session / permissions ----------------

api.use('*', async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  c.set('user', (session?.user as SessionUser | undefined) ?? null);
  await next();
});

const requireUser = (c: Context<Env>) => {
  const u = c.get('user');
  if (!u) throw new HTTPException(401, { message: 'Sign in to continue.' });
  return u;
};
const isMod = (u: SessionUser | null) => u?.role === 'moderator' || u?.role === 'admin';
const requireMod = (c: Context<Env>) => {
  const u = requireUser(c);
  if (!isMod(u)) throw new HTTPException(403, { message: 'Moderators only.' });
  return u;
};

// simple per-user write limit (protects against scripts/abuse)
const writes = new Map<string, number[]>();
const WRITE_LIMIT = 240; // per minute
async function rateLimit(c: Context<Env>, next: Next) {
  if (c.req.method !== 'GET') {
    const key = c.get('user')?.id ?? c.req.header('x-forwarded-for') ?? 'anon';
    const now = Date.now();
    const list = (writes.get(key) ?? []).filter((t) => now - t < 60_000);
    if (list.length >= WRITE_LIMIT) throw new HTTPException(429, { message: 'Too many actions in a row — wait a minute.' });
    list.push(now);
    writes.set(key, list);
  }
  await next();
}
api.use('*', rateLimit);

const assertModId = (id: string) => {
  if (!MOD_ID_RE.test(id)) throw new HTTPException(400, { message: `Invalid mod ID: ${id}` });
};
const chunk = <T>(arr: T[], n = 500) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** The mod must exist in the server catalog (fetches it from Modrinth if it isn't there yet). */
async function requireKnownMod(id: string) {
  assertModId(id);
  const m = await ensureMod(id);
  if (!m) throw new HTTPException(404, { message: `Mod ${id} not found.` });
  return m;
}

// ---------------- config ----------------

api.get('/config', (c) => c.json({ socialProviders: enabledSocial, curseforge: curseforgeEnabled(), curseforgeSearch: curseforgeSearchEnabled() }));

api.get('/game-versions', async (c) => c.json(await modrinth.gameVersions()));

/** Loader versions available for an MC version (for the pack's picker). */
api.get('/loader-versions', async (c) => {
  const { loader, mc } = c.req.query();
  if (!LOADERS.includes(loader as Loader)) throw new HTTPException(400, { message: 'Invalid loader.' });
  if (!mc || !/^[\w.\-]{1,30}$/.test(mc)) throw new HTTPException(400, { message: 'Invalid Minecraft version.' });
  try {
    return c.json(await loaderVersions(loader as Loader, mc));
  } catch (e) {
    throw new HTTPException(502, { message: `Couldn't fetch the loader versions: ${(e as Error).message}` });
  }
});

// ---------------- mod catalog ----------------

api.get('/mods/search', async (c) => {
  const q = c.req.query();
  try {
    return c.json(
      await searchMods({
        q: q.q,
        source: SOURCES.includes(q.source as ModSource) ? (q.source as ModSource) : undefined,
        loader: q.loader && q.loader.split(',').every((l) => LOADERS.includes(l as Loader)) ? q.loader : undefined,
        mc: q.mc || undefined,
        tag: q.tag || undefined,
        untagged: q.untagged === '1',
        env: ENVS.includes(q.env as KnownEnv) ? (q.env as KnownEnv) : undefined,
        offset: Number(q.offset) || 0,
        limit: Number(q.limit) || 20,
      }),
    );
  } catch (e) {
    throw new HTTPException(502, { message: `Search unavailable: ${(e as Error).message}` });
  }
});

/** Mod data; with `versions`, also downloads (if needed) and returns the versions, filtered by loader. */
api.post('/mods/get', async (c) => {
  const body = await c.req.json<{ ids: string[]; versions?: boolean; sync?: boolean; loader?: string }>();
  const ids = [...new Set(body.ids ?? [])].filter((id) => MOD_ID_RE.test(id)).slice(0, 2000);
  // `sync`: only makes sure versions/dependencies are downloaded (the response carries the dependency summary)
  if (body.versions || body.sync) await syncVersions(ids);
  const mods = await getMods(ids);
  const loader = body.loader && body.loader.split(',').every((l) => LOADERS.includes(l as Loader)) ? body.loader : undefined;
  return c.json({ mods, versions: body.versions ? await getVersions(ids, loader) : undefined });
});

/** Specific versions by ID (e.g. the exact version a translation layer requires). */
api.post('/mods/versions', async (c) => {
  const body = await c.req.json<{ ids: string[] }>();
  const ids = [...new Set(body.ids ?? [])].filter((id) => typeof id === 'string' && /^[\w-]{1,40}$/.test(id));
  return c.json(await getVersionsById(ids));
});

// ---------------- tags ----------------

async function tagModCounts() {
  const rows = await db
    .selectFrom('mod_tag_vote')
    .select(['tag_id', 'mod_id'])
    .select((eb) => [eb.fn.sum<number>(eb.case().when('value', '=', 1).then(1).else(0).end()).as('up'), eb.fn.sum<number>(eb.case().when('value', '=', -1).then(1).else(0).end()).as('down')])
    .groupBy(['tag_id', 'mod_id'])
    .execute();
  const counts = new Map<string, number>();
  for (const r of rows) if (isAccepted(Number(r.up), Number(r.down))) counts.set(r.tag_id, (counts.get(r.tag_id) ?? 0) + 1);
  return counts;
}

api.get('/tags', async (c) => {
  const [tags, counts] = await Promise.all([db.selectFrom('tag').selectAll().where('status', '!=', 'rejected').execute(), tagModCounts()]);
  const out: CommunityTag[] = tags.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    parentId: t.parent_id,
    kind: t.kind as TagKind,
    status: t.status as CommunityTag['status'],
    aliasOf: t.alias_of,
    createdBy: t.created_by,
    createdAt: t.created_at,
    modCount: counts.get(t.id) ?? 0,
  }));
  return c.json(out);
});

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'tag';

async function assertParent(parentId: string | null | undefined, selfId?: string) {
  if (!parentId) return;
  let cur: string | null = parentId;
  const seen = new Set<string>();
  while (cur) {
    if (cur === selfId) throw new HTTPException(400, { message: "A tag can't be inside itself." });
    if (seen.has(cur)) break;
    seen.add(cur);
    const row: { parent_id: string | null } | undefined = await db.selectFrom('tag').select('parent_id').where('id', '=', cur).executeTakeFirst();
    if (!row) throw new HTTPException(400, { message: `Parent tag ${parentId} doesn't exist.` });
    cur = row.parent_id;
  }
}

api.post('/tags', async (c) => {
  const user = requireUser(c);
  const body = await c.req.json<{ name: string; description?: string; parentId?: string | null; kind: TagKind }>();
  const name = body.name?.trim();
  if (!name || name.length > 80) throw new HTTPException(400, { message: 'Invalid name.' });
  if (!TAG_KINDS.includes(body.kind)) throw new HTTPException(400, { message: 'Invalid kind.' });
  await assertParent(body.parentId);
  const dup = await db
    .selectFrom('tag')
    .select('id')
    .where((eb) => eb(eb.fn('lower', ['name']), '=', name.toLowerCase()))
    .where('status', '!=', 'rejected')
    .executeTakeFirst();
  if (dup) throw new HTTPException(409, { message: `A tag with this name already exists (${dup.id}).` });
  let id = slugify(name);
  for (let i = 2; await db.selectFrom('tag').select('id').where('id', '=', id).executeTakeFirst(); i++) id = `${slugify(name)}-${i}`;
  const now = Date.now();
  const status = isMod(user) ? 'approved' : 'proposed';
  await db
    .insertInto('tag')
    .values({ id, name, description: body.description?.trim() ?? '', parent_id: body.parentId ?? null, kind: body.kind, status, alias_of: null, created_by: user.id, created_at: now, updated_at: now })
    .execute();
  await audit(user.id, status === 'approved' ? 'tag.create' : 'tag.propose', 'tag', id, body);
  return c.json({ id, status });
});

api.patch('/tags/:id', async (c) => {
  const user = requireMod(c);
  const id = c.req.param('id');
  const body = await c.req.json<Partial<{ name: string; description: string; parentId: string | null; kind: TagKind; status: string }>>();
  const patch: Record<string, unknown> = { updated_at: Date.now() };
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.description !== undefined) patch.description = body.description.trim();
  if (body.parentId !== undefined) {
    await assertParent(body.parentId, id);
    patch.parent_id = body.parentId;
  }
  if (body.kind !== undefined) {
    if (!TAG_KINDS.includes(body.kind)) throw new HTTPException(400, { message: 'Invalid kind.' });
    patch.kind = body.kind;
  }
  if (body.status !== undefined) {
    if (!['approved', 'proposed', 'rejected', 'deprecated'].includes(body.status)) throw new HTTPException(400, { message: 'Invalid status.' });
    patch.status = body.status;
  }
  const res = await db.updateTable('tag').set(patch).where('id', '=', id).executeTakeFirst();
  if (!Number(res.numUpdatedRows)) throw new HTTPException(404, { message: 'Tag not found.' });
  await audit(user.id, 'tag.update', 'tag', id, body);
  return c.json({ ok: true });
});

/** Merges the tag into another: votes move, children change parent, the old one becomes a synonym. */
api.post('/tags/:id/merge', async (c) => {
  const user = requireMod(c);
  const id = c.req.param('id');
  const { into } = await c.req.json<{ into: string }>();
  if (!into || into === id) throw new HTTPException(400, { message: 'Invalid target.' });
  const target = await db.selectFrom('tag').select(['id', 'kind']).where('id', '=', into).executeTakeFirst();
  if (!target) throw new HTTPException(404, { message: "Target tag doesn't exist." });
  await db.transaction().execute(async (trx) => {
    const votes = await trx.selectFrom('mod_tag_vote').selectAll().where('tag_id', '=', id).execute();
    for (const v of votes) {
      await trx
        .insertInto('mod_tag_vote')
        .values({ ...v, tag_id: into })
        .onConflict((oc) => oc.columns(['user_id', 'mod_id', 'tag_id']).doNothing())
        .execute();
    }
    await trx.deleteFrom('mod_tag_vote').where('tag_id', '=', id).execute();
    await trx.updateTable('tag').set({ parent_id: into }).where('parent_id', '=', id).execute();
    await trx.updateTable('tag').set({ status: 'deprecated', alias_of: into, updated_at: Date.now() }).where('id', '=', id).execute();
  });
  await audit(user.id, 'tag.merge', 'tag', id, { into });
  return c.json({ ok: true });
});

api.get('/tags/:id/mods', async (c) => {
  const id = c.req.param('id');
  const rows = await db
    .selectFrom('mod_tag_vote as v')
    .innerJoin('mod as m', 'm.id', 'v.mod_id')
    .select(['m.id', 'm.name', 'm.slug', 'm.icon_url'])
    .select((eb) => [eb.fn.sum<number>(eb.case().when('v.value', '=', 1).then(1).else(0).end()).as('up'), eb.fn.sum<number>(eb.case().when('v.value', '=', -1).then(1).else(0).end()).as('down')])
    .where('v.tag_id', '=', id)
    .groupBy(['m.id', 'm.name', 'm.slug', 'm.icon_url'])
    .execute();
  const out = rows
    .map((r) => ({ id: r.id, name: r.name, slug: r.slug, iconUrl: r.icon_url, up: Number(r.up), down: Number(r.down) }))
    .sort((a, b) => wilson(b.up, b.down) - wilson(a.up, a.down))
    .slice(0, 200);
  return c.json(out);
});

// ---------------- tag votes on mods ----------------

api.post('/mod-tags', async (c) => {
  const user = c.get('user');
  const { modIds } = await c.req.json<{ modIds: string[] }>();
  const ids = [...new Set(modIds ?? [])].filter((id) => MOD_ID_RE.test(id));
  const out: Record<string, ModTagScore[]> = {};
  for (const part of chunk(ids)) {
    const rows = await db
      .selectFrom('mod_tag_vote')
      .select(['mod_id', 'tag_id'])
      .select((eb) => [
        eb.fn.sum<number>(eb.case().when('value', '=', 1).then(1).else(0).end()).as('up'),
        eb.fn.sum<number>(eb.case().when('value', '=', -1).then(1).else(0).end()).as('down'),
        eb.fn
          .sum<number>(
            eb
              .case()
              .when('user_id', '=', user?.id ?? '')
              .then(eb.ref('value'))
              .else(0)
              .end(),
          )
          .as('mine'),
      ])
      .where('mod_id', 'in', part)
      .groupBy(['mod_id', 'tag_id'])
      .execute();
    for (const r of rows) (out[r.mod_id] ??= []).push({ tagId: r.tag_id, up: Number(r.up), down: Number(r.down), myVote: Number(r.mine) });
  }
  return c.json(out);
});

api.put('/mods/:modId/tags/:tagId', async (c) => {
  const user = requireUser(c);
  const modId = c.req.param('modId');
  let tagId = c.req.param('tagId');
  assertModId(modId);
  const { value } = await c.req.json<{ value: number }>();
  if (![1, -1, 0].includes(value)) throw new HTTPException(400, { message: 'Invalid vote.' });
  const tag = await db.selectFrom('tag').select(['id', 'kind', 'status', 'alias_of']).where('id', '=', tagId).executeTakeFirst();
  if (!tag) throw new HTTPException(404, { message: 'Tag not found.' });
  if (tag.alias_of) tagId = tag.alias_of;
  if (tag.kind === 'category') throw new HTTPException(400, { message: 'Categories only group tags; vote on a tag inside it.' });
  if (tag.status === 'rejected') throw new HTTPException(400, { message: 'Tag rejeitada.' });
  await requireKnownMod(modId);
  if (value === 0) {
    await db.deleteFrom('mod_tag_vote').where('user_id', '=', user.id).where('mod_id', '=', modId).where('tag_id', '=', tagId).execute();
  } else {
    await db
      .insertInto('mod_tag_vote')
      .values({ user_id: user.id, mod_id: modId, tag_id: tagId, value, created_at: Date.now() })
      .onConflict((oc) => oc.columns(['user_id', 'mod_id', 'tag_id']).doUpdateSet({ value, created_at: Date.now() }))
      .execute();
  }
  return c.json({ ok: true, tagId });
});

// ---------------- relations between pairs of mods ----------------

async function loadClaims(modIds: string[], mode: 'within' | 'involving', userId?: string): Promise<PairClaim[]> {
  const ids = [...new Set(modIds)].filter((id) => MOD_ID_RE.test(id));
  if (!ids.length) return [];
  const found = new Map<string, PairClaim>();
  for (const part of chunk(ids, 400)) {
    let q = db
      .selectFrom('pair_claim as p')
      .leftJoin('pair_vote as v', 'v.claim_id', 'p.id')
      .innerJoin('mod as ma', 'ma.id', 'p.mod_a')
      .innerJoin('mod as mb', 'mb.id', 'p.mod_b')
      .select(['p.id', 'p.mod_a', 'p.mod_b', 'p.kind', 'p.note', 'p.source_url', 'p.created_at', 'ma.name as name_a', 'mb.name as name_b'])
      .select((eb) => [
        eb.fn.sum<number>(eb.case().when('v.value', '=', 1).then(1).else(0).end()).as('up'),
        eb.fn.sum<number>(eb.case().when('v.value', '=', -1).then(1).else(0).end()).as('down'),
        eb.fn
          .sum<number>(
            eb
              .case()
              .when('v.user_id', '=', userId ?? '')
              .then(eb.ref('v.value'))
              .else(0)
              .end(),
          )
          .as('mine'),
      ])
      .groupBy(['p.id', 'p.mod_a', 'p.mod_b', 'p.kind', 'p.note', 'p.source_url', 'p.created_at', 'ma.name', 'mb.name']);
    q = mode === 'within' ? q.where('p.mod_a', 'in', part) : q.where((eb) => eb.or([eb('p.mod_a', 'in', part), eb('p.mod_b', 'in', part)]));
    for (const r of await q.execute()) {
      found.set(r.id, {
        id: r.id,
        modA: r.mod_a,
        modB: r.mod_b,
        nameA: r.name_a,
        nameB: r.name_b,
        kind: r.kind as PairKind,
        note: r.note,
        sourceUrl: r.source_url,
        up: Number(r.up),
        down: Number(r.down),
        myVote: Number(r.mine),
        createdAt: r.created_at,
      });
    }
  }
  const set = new Set(ids);
  return [...found.values()].filter((p) => (mode === 'within' ? set.has(p.modA) && set.has(p.modB) : true));
}

api.post('/pairs/query', async (c) => {
  const { modIds, mode } = await c.req.json<{ modIds: string[]; mode?: 'within' | 'involving' }>();
  return c.json(await loadClaims(modIds ?? [], mode === 'involving' ? 'involving' : 'within', c.get('user')?.id));
});

api.post('/pairs', async (c) => {
  const user = requireUser(c);
  const body = await c.req.json<{ modA: string; modB: string; kind: PairKind; note?: string; sourceUrl?: string }>();
  if (!PAIR_KINDS.includes(body.kind)) throw new HTTPException(400, { message: 'Invalid relation kind.' });
  if (body.modA === body.modB) throw new HTTPException(400, { message: 'Escolha dois mods diferentes.' });
  if (body.sourceUrl && !/^https?:\/\//.test(body.sourceUrl)) throw new HTTPException(400, { message: 'Invalid source link.' });
  await requireKnownMod(body.modA);
  await requireKnownMod(body.modB);
  const [a, b] = pairKey(body.modA, body.modB);
  const now = Date.now();
  const id = crypto.randomUUID();
  await db
    .insertInto('pair_claim')
    .values({ id, mod_a: a, mod_b: b, kind: body.kind, note: (body.note ?? '').slice(0, 500), source_url: body.sourceUrl ?? '', created_by: user.id, created_at: now })
    .onConflict((oc) => oc.columns(['mod_a', 'mod_b', 'kind']).doNothing())
    .execute();
  const claim = await db.selectFrom('pair_claim').select('id').where('mod_a', '=', a).where('mod_b', '=', b).where('kind', '=', body.kind).executeTakeFirstOrThrow();
  await db
    .insertInto('pair_vote')
    .values({ user_id: user.id, claim_id: claim.id, value: 1, created_at: now })
    .onConflict((oc) => oc.columns(['user_id', 'claim_id']).doUpdateSet({ value: 1, created_at: now }))
    .execute();
  if (claim.id === id) await audit(user.id, 'pair.create', 'pair_claim', id, body);
  return c.json({ id: claim.id });
});

api.put('/pairs/:id/vote', async (c) => {
  const user = requireUser(c);
  const id = c.req.param('id');
  const { value } = await c.req.json<{ value: number }>();
  if (![1, -1, 0].includes(value)) throw new HTTPException(400, { message: 'Invalid vote.' });
  if (!(await db.selectFrom('pair_claim').select('id').where('id', '=', id).executeTakeFirst())) throw new HTTPException(404, { message: 'Relation not found.' });
  if (value === 0) await db.deleteFrom('pair_vote').where('user_id', '=', user.id).where('claim_id', '=', id).execute();
  else
    await db
      .insertInto('pair_vote')
      .values({ user_id: user.id, claim_id: id, value, created_at: Date.now() })
      .onConflict((oc) => oc.columns(['user_id', 'claim_id']).doUpdateSet({ value, created_at: Date.now() }))
      .execute();
  return c.json({ ok: true });
});

api.delete('/pairs/:id', async (c) => {
  const user = requireUser(c);
  const id = c.req.param('id');
  const claim = await db.selectFrom('pair_claim').selectAll().where('id', '=', id).executeTakeFirst();
  if (!claim) throw new HTTPException(404, { message: 'Relation not found.' });
  const others = await db.selectFrom('pair_vote').select('user_id').where('claim_id', '=', id).where('user_id', '!=', user.id).executeTakeFirst();
  if (!isMod(user) && (claim.created_by !== user.id || others)) throw new HTTPException(403, { message: 'Only its creator (with no votes from others) or moderators can delete it.' });
  await db.deleteFrom('pair_claim').where('id', '=', id).execute();
  await audit(user.id, 'pair.delete', 'pair_claim', id, claim);
  return c.json({ ok: true });
});

// ---------------- modpacks (per account) ----------------

type PackRow = {
  id: string;
  user_id: string;
  name: string;
  mc_version: string;
  loader: string;
  loader_version: string;
  mod_ids: string;
  pinned: string;
  ignored_warnings: string;
  files: string;
  ignored_files: string;
  instance_settings: string;
  own_mods: string;
  invite_token: string | null;
  share_token: string;
  created_at: number;
  updated_at: number;
};
const rowToPack = (r: PackRow, role: PackRole, ownerName: string): Pack => ({
  id: r.id,
  name: r.name,
  mcVersion: r.mc_version,
  loader: r.loader as Loader,
  loaderVersion: r.loader_version,
  modIds: JSON.parse(r.mod_ids),
  pinned: JSON.parse(r.pinned),
  ignoredWarnings: JSON.parse(r.ignored_warnings),
  files: JSON.parse(r.files),
  ignoredFiles: JSON.parse(r.ignored_files),
  instanceSettings: JSON.parse(r.instance_settings || '{}'),
  ownMods: JSON.parse(r.own_mods || '[]'),
  role,
  ownerName,
  shareToken: r.share_token,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

type AccessRow = PackRow & { role: PackRole; owner_name: string };

/**
 * The pack from the URL, if the account is its owner or an editor (see server/src/packAccess.ts). `owner` = owner only:
 * deleting the pack, changing the secret link and managing editors.
 */
async function packAccess(c: Context<Env>, need: 'edit' | 'owner' = 'edit'): Promise<AccessRow> {
  const user = requireUser(c);
  const row = await db
    .selectFrom('pack')
    .innerJoin('user', 'user.id', 'pack.user_id')
    .selectAll('pack')
    .select('user.name as owner_name')
    .where('pack.id', '=', c.req.param('id') ?? '')
    .executeTakeFirst();
  const role = row ? await packRole(row, user.id) : null;
  if (!row || !role) throw new HTTPException(404, { message: 'Pack not found.' });
  if (need === 'owner' && role !== 'owner') throw new HTTPException(403, { message: 'Only the pack owner can do that.' });
  return { ...row, role };
}
const packOut = (r: AccessRow) => rowToPack(r, r.role, r.owner_name);

/** Logs a draft edit; consecutive edits by the same person (within 10 min) become a single line. */
async function auditEdit(userId: string, packId: string, fields: string[]) {
  if (!fields.length) return;
  const last = await db
    .selectFrom('audit_log')
    .select(['id', 'user_id', 'action', 'data', 'created_at'])
    .where('entity', '=', 'pack')
    .where('entity_id', '=', packId)
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (last && last.action === 'pack.edit' && last.user_id === userId && Date.now() - last.created_at < 10 * 60_000) {
    const prev: string[] = JSON.parse(last.data).fields ?? [];
    await db
      .updateTable('audit_log')
      .set({ data: JSON.stringify({ fields: [...new Set([...prev, ...fields])] }), created_at: Date.now() })
      .where('id', '=', last.id)
      .execute();
  } else await audit(userId, 'pack.edit', 'pack', packId, { fields });
}

function packColumns(p: PackPatch) {
  const out: Partial<PackRow> = {};
  if (p.name !== undefined) out.name = String(p.name).trim().slice(0, 120) || 'Modpack';
  if (p.mcVersion !== undefined) out.mc_version = String(p.mcVersion).slice(0, 30);
  if (p.loader !== undefined) {
    if (!LOADERS.includes(p.loader)) throw new HTTPException(400, { message: 'Invalid loader.' });
    out.loader = p.loader;
  }
  if (p.loaderVersion !== undefined) out.loader_version = String(p.loaderVersion).slice(0, 60);
  if (p.modIds !== undefined) {
    const ids = [...new Set(p.modIds)].filter((id) => MOD_ID_RE.test(id));
    if (ids.length > 2000) throw new HTTPException(400, { message: 'Pack too big (max. 2000 mods).' });
    out.mod_ids = JSON.stringify(ids);
  }
  if (p.pinned !== undefined) out.pinned = JSON.stringify(Object.fromEntries(Object.entries(p.pinned ?? {}).filter(([k, v]) => MOD_ID_RE.test(k) && typeof v === 'string')));
  if (p.ignoredWarnings !== undefined) out.ignored_warnings = JSON.stringify((p.ignoredWarnings ?? []).filter((x) => typeof x === 'string').slice(0, 5000));
  if (p.files !== undefined) {
    // the site only removes files from the draft; files come in through the instance (developer mode)
    const problem = checkFileList(p.files);
    if (problem) throw new HTTPException(400, { message: problem });
    out.files = JSON.stringify(sortFiles(p.files.map(({ path, sha512, size }) => ({ path, sha512, size }))));
  }
  if (p.instanceSettings !== undefined) out.instance_settings = JSON.stringify(cleanInstanceSettings(p.instanceSettings));
  if (p.ownMods !== undefined) {
    // the site changes the delivery, the link, the side and the name, or removes mods; the .jar files come in by upload or through the instance
    const own = cleanOwnMods(p.ownMods);
    if (typeof own === 'string') throw new HTTPException(400, { message: own });
    out.own_mods = JSON.stringify(own);
  }
  if (p.ignoredFiles !== undefined)
    out.ignored_files = JSON.stringify([...new Set((p.ignoredFiles ?? []).filter((x) => typeof x === 'string' && validFilePath(x.replace(/\/$/, '/x'))))].sort().slice(0, 1000));
  return out;
}

/** New draft files must already be stored on the server. */
async function assertBlobs(files: PackFile[]) {
  const missing = await missingBlobs(files.map((f) => f.sha512));
  if (missing.length) throw new HTTPException(409, { message: `${missing.length} draft file(s) are not on the server. Send them again from the instance.` });
}

/** Custom mods delivered through the server must have their .jar stored. */
async function assertOwnJars(own: OwnMod[]) {
  const missing = new Set(await missingBlobs(own.filter((m) => m.delivery === 'upload').map((m) => m.file.sha512)));
  const names = own.filter((m) => m.delivery === 'upload' && missing.has(m.file.sha512)).map((m) => m.name);
  if (names.length) throw new HTTPException(409, { message: `The .jar of ${names.join(', ')} is not on the server. Send the file again (on the site or from the instance).` });
}

api.get('/packs', async (c) => {
  const user = requireUser(c);
  // the account's packs and the ones it edits
  const rows = await db
    .selectFrom('pack')
    .innerJoin('user', 'user.id', 'pack.user_id')
    .selectAll('pack')
    .select('user.name as owner_name')
    .where((eb) => eb.or([eb('pack.user_id', '=', user.id), eb('pack.id', 'in', eb.selectFrom('pack_member').select('pack_id').where('user_id', '=', user.id))]))
    .orderBy('pack.updated_at', 'desc')
    .execute();
  return c.json(rows.map((r) => rowToPack(r, r.user_id === user.id ? 'owner' : 'editor', r.owner_name)));
});

api.post('/packs', async (c) => {
  const user = requireUser(c);
  const body = await c.req.json<PackPatch>();
  const cols = packColumns({ name: 'New modpack', mcVersion: '1.21.1', loader: 'neoforge', ...body });
  const now = Date.now();
  const row: PackRow = {
    id: crypto.randomUUID(),
    user_id: user.id,
    name: cols.name!,
    mc_version: cols.mc_version!,
    loader: cols.loader!,
    loader_version: cols.loader_version ?? '',
    mod_ids: cols.mod_ids ?? '[]',
    pinned: cols.pinned ?? '{}',
    ignored_warnings: cols.ignored_warnings ?? '[]',
    files: cols.files ?? '[]',
    ignored_files: cols.ignored_files ?? '[]',
    instance_settings: cols.instance_settings ?? '{}',
    own_mods: cols.own_mods ?? '[]',
    invite_token: null,
    share_token: newShareToken(),
    created_at: now,
    updated_at: now,
  };
  if (cols.own_mods) await assertOwnJars(JSON.parse(cols.own_mods));
  await db.insertInto('pack').values(row).execute();
  return c.json(rowToPack(row, 'owner', user.name));
});

api.get('/packs/:id', async (c) => c.json(packOut(await packAccess(c))));

api.patch('/packs/:id', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c);
  const changed = packColumns(await c.req.json<PackPatch>());
  const cols = { ...changed, updated_at: Date.now() };
  if (cols.files) await assertBlobs(JSON.parse(cols.files));
  if (cols.own_mods) await assertOwnJars(JSON.parse(cols.own_mods));
  await db.updateTable('pack').set(cols).where('id', '=', row.id).execute();
  await auditEdit(
    user.id,
    row.id,
    Object.keys(changed).filter((k) => row[k as keyof PackRow] !== changed[k as keyof typeof changed]),
  );
  return c.json(packOut({ ...row, ...cols }));
});

api.delete('/packs/:id', async (c) => {
  const row = await packAccess(c, 'owner');
  await db.deleteFrom('pack').where('id', '=', row.id).execute();
  return c.json({ ok: true });
});

// ---------------- published pack versions ----------------

type PackVersionRow = {
  id: string;
  pack_id: string;
  number: string;
  channel: string;
  notes: string;
  name: string;
  mc_version: string;
  loader: string;
  loader_version: string;
  mods: string;
  files: string;
  instance_settings: string;
  created_by: string;
  created_at: number;
};
const rowToVersion = (r: PackVersionRow): PackVersion => ({
  id: r.id,
  packId: r.pack_id,
  number: r.number,
  channel: r.channel as VersionChannel,
  notes: r.notes,
  name: r.name,
  mcVersion: r.mc_version,
  loader: r.loader as Loader,
  loaderVersion: r.loader_version,
  mods: JSON.parse(r.mods),
  files: JSON.parse(r.files || '[]'),
  instance: JSON.parse(r.instance_settings || '{}'),
  createdAt: r.created_at,
});

api.get('/packs/:id/versions', async (c) => {
  const row = await packAccess(c);
  const rows = await db.selectFrom('pack_version').selectAll().where('pack_id', '=', row.id).orderBy('created_at', 'desc').execute();
  return c.json(rows.map(rowToVersion));
});

/** Publishes the pack's current state as an immutable version, with the mod versions chosen in the builder. */
api.post('/packs/:id/versions', async (c) => {
  const user = requireUser(c);
  const pack = packOut(await packAccess(c));
  const body = await c.req.json<PublishRequest>();

  const number = String(body.number ?? '').trim();
  if (!number || number.length > MAX_NUMBER || /[\u0000-\u001f]/.test(number)) throw new HTTPException(400, { message: `Invalid version number (1 to ${MAX_NUMBER} characters).` });
  if (!CHANNELS.includes(body.channel)) throw new HTTPException(400, { message: 'Invalid channel.' });
  const notes = String(body.notes ?? '').slice(0, MAX_NOTES);
  if (!pack.modIds.length && !pack.ownMods.length) throw new HTTPException(400, { message: 'The pack is empty.' });
  if (!pack.loaderVersion.trim()) throw new HTTPException(400, { message: 'Fill in the loader version before publishing — the launcher needs it.' });
  const dup = await db.selectFrom('pack_version').select('id').where('pack_id', '=', pack.id).where('number', '=', number).executeTakeFirst();
  if (dup) throw new HTTPException(409, { message: `Version ${number} already exists in this pack.` });

  // checks each mod: the chosen version must belong to that mod and have a file with a hash
  const chosen = body.versions ?? {};
  const versionIds = pack.modIds.map((id) => chosen[id]).filter((v): v is string => typeof v === 'string');
  let live: ModVersion[];
  try {
    live = await getVersionsById(versionIds);
  } catch (e) {
    throw new HTTPException(502, { message: `Couldn't check the versions: ${(e as Error).message}` });
  }
  const byId = new Map(live.map((v) => [v.id, v]));
  const infos = new Map((await getMods(pack.modIds)).map((m) => [m.id, m]));
  const problems: string[] = [];
  const mods: PackVersionMod[] = [];
  for (const modId of pack.modIds) {
    const info = infos.get(modId);
    const name = info?.name ?? modId;
    const v = byId.get(chosen[modId] ?? '');
    if (!info || !v || v.modId !== modId) {
      problems.push(`${name} (no version chosen)`);
      continue;
    }
    const f = v.file;
    if (!deliverableFile(f)) {
      problems.push(`${name} (version with no downloadable file)`);
      continue;
    }
    const where = modEnv(info);
    const cf = info.source === 'curseforge';
    mods.push({
      modId,
      projectId: info.projectId,
      slug: cf ? '' : info.slug,
      name: info.name,
      versionId: v.id,
      versionNumber: v.versionNumber,
      side: where === 'unknown' ? 'both' : where,
      // from CurseForge only the IDs, the file name and the sha1: the link and the size come from the API when the mod asks for the manifest
      file: cf ? { url: '', filename: f.filename, size: 0, sha1: f.sha1 ?? '' } : { url: f.url, filename: f.filename, size: f.size, sha1: f.sha1 ?? '', sha512: f.sha512 },
    });
  }
  problems.push(...ownModsMissingLink(pack.ownMods).map((n) => `${n} (missing link)`));
  if (problems.length) throw new HTTPException(400, { message: `Can't publish: ${problems.slice(0, 8).join(', ')}${problems.length > 8 ? ` and ${problems.length - 8} more` : ''}.` });

  const sided = [...withDependencySides(mods, byId), ...pack.ownMods.map(ownToVersionMod)];
  await assertBlobs(pack.files);
  await assertOwnJars(pack.ownMods);
  const row: PackVersionRow = {
    id: crypto.randomUUID(),
    pack_id: pack.id,
    number,
    channel: body.channel,
    notes,
    name: pack.name,
    mc_version: pack.mcVersion,
    loader: pack.loader,
    loader_version: pack.loaderVersion.trim(),
    mods: JSON.stringify(sided),
    files: JSON.stringify(pack.files),
    instance_settings: JSON.stringify(pack.instanceSettings ?? {}),
    created_by: user.id,
    created_at: Date.now(),
  };
  await db.insertInto('pack_version').values(row).execute();
  await audit(user.id, 'pack.publish', 'pack', pack.id, { version: row.id, number, channel: row.channel, mods: sided.length, own: pack.ownMods.length, files: pack.files.length });
  return c.json(rowToVersion(row));
});

/** Brings the pack's draft back to the content of a published version (the mod versions stay pinned). */
api.post('/packs/:id/versions/:vid/restore', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c);
  const vr = await db.selectFrom('pack_version').selectAll().where('id', '=', c.req.param('vid')).where('pack_id', '=', row.id).executeTakeFirst();
  if (!vr) throw new HTTPException(404, { message: 'Version not found.' });
  const v = rowToVersion(vr);
  const catalog = v.mods.filter((m) => !m.own);
  const cols = {
    mc_version: v.mcVersion,
    loader: v.loader,
    loader_version: v.loaderVersion,
    mod_ids: JSON.stringify(catalog.map((m) => m.modId)),
    pinned: JSON.stringify(Object.fromEntries(catalog.map((m) => [m.modId, m.versionId]))),
    own_mods: JSON.stringify(v.mods.filter((m) => m.own).map(versionModToOwn)),
    files: JSON.stringify(v.files),
    instance_settings: JSON.stringify(v.instance ?? {}),
    updated_at: Date.now(),
  };
  await db.updateTable('pack').set(cols).where('id', '=', row.id).execute();
  await audit(user.id, 'pack.restore', 'pack', row.id, { version: vr.id, number: vr.number });
  return c.json(packOut({ ...row, ...cols }));
});

/** A testing version also becomes valid on the Stable channel (the content doesn't change). */
api.post('/packs/:id/versions/:vid/promote', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c);
  const vr = await db.selectFrom('pack_version').selectAll().where('id', '=', c.req.param('vid')).where('pack_id', '=', row.id).executeTakeFirst();
  if (!vr) throw new HTTPException(404, { message: 'Version not found.' });
  await db.updateTable('pack_version').set({ channel: 'stable' }).where('id', '=', vr.id).execute();
  await audit(user.id, 'pack.promote', 'pack', row.id, { version: vr.id, number: vr.number });
  return c.json(rowToVersion({ ...vr, channel: 'stable' }));
});

/** Generates another secret link; the previous one stops working. */
api.post('/packs/:id/share-token', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c, 'owner');
  const share_token = newShareToken();
  await db.updateTable('pack').set({ share_token }).where('id', '=', row.id).execute();
  await audit(user.id, 'pack.share_token', 'pack', row.id);
  return c.json(packOut({ ...row, share_token }));
});

// ---------------- Workbench Sync: manifest and kit for the instance (no sign-in, through the secret link) ----------------
// /api/m/<code>/<stable|test|version id>/manifest.json — read by the Workbench Sync mod
// /api/m/<code>/<stable|test>/kit.zip — the mod + its config already with the link, to extract into the instance folder

/**
 * Side of each mod taking dependencies into account: a required dependency of a mod that goes to one side
 * goes to that side too. E.g. Tectonic (client and server) requires Lithostitched, which Modrinth marks
 * as server-only — without it on the client, Tectonic doesn't load. Also applies to versions already published.
 */
function withDependencySides(mods: PackVersionMod[], versions: Map<string, ModVersion>): PackVersionMod[] {
  const out = mods.map((m) => ({ ...m }));
  const deps = new Map([...versions.values()].map((v) => [v.id, v.deps ?? []]));
  const byMod = new Map(out.map((m) => [m.modId, m]));
  const on = (side: PackVersionMod['side'], s: 'client' | 'server') => side === 'both' || side === s;
  for (let changed = true; changed;) {
    changed = false;
    for (const m of out)
      for (const d of deps.get(m.versionId) ?? []) {
        if (d.type !== 'required' || !depModId(d)) continue;
        const id = depModId(d)!;
        // dependency of a translated mod fulfilled by another mod (e.g. Fabric API → Forgified Fabric API)
        const dep = byMod.get(id) ?? byMod.get(GUEST_SUBSTITUTES.find((g) => g.dep === id)?.by ?? '');
        if (!dep || dep === m) continue;
        for (const s of ['client', 'server'] as const)
          if (on(m.side, s) && !on(dep.side, s)) {
            dep.side = 'both';
            changed = true;
          }
      }
  }
  return out;
}

/**
 * Prepares the mods of a published version for the manifest: sides from the dependencies and, for CurseForge ones,
 * the download link and size requested from the API now (the published version only keeps IDs, file name and sha1).
 */
async function liveFiles(mods: PackVersionMod[]): Promise<PackVersionMod[]> {
  let versions: Map<string, ModVersion>;
  try {
    // custom mods are on no platform
    versions = new Map((await getVersionsById(mods.filter((m) => !m.own).map((m) => m.versionId))).map((v) => [v.id, v]));
  } catch (e) {
    throw new HTTPException(502, { message: `Couldn't fetch the pack files: ${(e as Error).message}` });
  }
  const out = withDependencySides(mods, versions);
  const gone: string[] = [];
  for (const m of out) {
    if (!m.modId.startsWith('cf-')) continue;
    const f = versions.get(m.versionId)?.file;
    if (!f || (m.file.sha1 && f.sha1 && f.sha1 !== m.file.sha1)) {
      gone.push(m.name);
      continue;
    }
    m.file = { ...m.file, url: f.url, size: f.size, ...(f.url ? {} : { manualUrl: f.manualUrl }) };
  }
  if (gone.length) throw new HTTPException(502, { message: `CurseForge no longer has the published file of: ${gone.join(', ')}.` });
  return out;
}

async function versionForLink(token: string, ref: string) {
  const pack = await db.selectFrom('pack').select('id').where('share_token', '=', token).executeTakeFirst();
  if (!pack) throw new HTTPException(404, { message: 'Invalid or revoked link.' });
  let q = db.selectFrom('pack_version').selectAll().where('pack_id', '=', pack.id);
  if (ref === 'stable') q = q.where('channel', '=', 'stable');
  else if (ref !== 'test') q = q.where('id', '=', ref);
  const vr = await q.orderBy('created_at', 'desc').limit(1).executeTakeFirst();
  if (!vr) throw new HTTPException(404, { message: ref === 'stable' ? 'No stable version published yet.' : ref === 'test' ? 'No version published yet.' : 'Version not found.' });
  return { packId: pack.id, version: rowToVersion(vr) };
}

api.get('/m/:token/:ref/manifest.json', async (c) => {
  const { token, ref } = c.req.param();
  const { packId, version: v } = await versionForLink(token, ref);
  // history of the same channel (stable only sees stable versions), up to this version
  let hq = db.selectFrom('pack_version').selectAll().where('pack_id', '=', packId).where('created_at', '<=', v.createdAt);
  if (ref === 'stable') hq = hq.where('channel', '=', 'stable');
  const history = (await hq.orderBy('created_at', 'desc').limit(20).execute()).map(rowToVersion);
  const fileUrl = (sha512: string) => `${env.baseUrl}/api/m/${token}/file/${sha512}`;
  const body = JSON.stringify(toSyncManifest({ ...v, mods: await liveFiles(v.mods) }, history, fileUrl));

  const etag = `"${createHash('sha1').update(body).digest('hex')}"`;
  c.header('ETag', etag);
  c.header('Cache-Control', 'no-cache');
  if (c.req.header('if-none-match') === etag) return c.body(null, 304);
  return c.body(body, 200, { 'Content-Type': 'application/json; charset=utf-8' });
});

/** A config or extra file of some published version of the pack (through the secret link). */
api.get('/m/:token/file/:sha512', async (c) => {
  const { token, sha512 } = c.req.param();
  if (!validSha512(sha512)) throw new HTTPException(404, { message: 'File not found.' });
  const pack = await db.selectFrom('pack').select('id').where('share_token', '=', token).executeTakeFirst();
  if (!pack) throw new HTTPException(404, { message: 'Invalid or revoked link.' });
  const rows = await db
    .selectFrom('pack_version')
    .select(['files', 'mods'])
    .where('pack_id', '=', pack.id)
    .where((eb) => eb.or([eb('files', 'like', `%${sha512}%`), eb('mods', 'like', `%${sha512}%`)]))
    .execute();
  const found = rows.some(
    (r) => (JSON.parse(r.files) as PackFile[]).some((f) => f.sha512 === sha512) || (JSON.parse(r.mods) as PackVersionMod[]).some((m) => m.own === 'upload' && m.file.sha512 === sha512),
  );
  if (!found) throw new HTTPException(404, { message: 'File not found.' });
  return fileResponse(c, sha512);
});

/** A file from the draft or from a version, so whoever edits the pack can see it on the site. */
api.get('/packs/:id/files/:sha512', async (c) => {
  const row = await packAccess(c);
  const sha512 = c.req.param('sha512');
  const inDraft = (JSON.parse(row.files) as PackFile[]).some((f) => f.sha512 === sha512);
  const inVersion =
    inDraft ||
    (await db.selectFrom('pack_version').select('files').where('pack_id', '=', row.id).where('files', 'like', `%${sha512}%`).execute()).some((r) =>
      (JSON.parse(r.files) as PackFile[]).some((f) => f.sha512 === sha512),
    );
  if (!validSha512(sha512) || !inVersion) throw new HTTPException(404, { message: 'File not found.' });
  return fileResponse(c, sha512, true);
});

/** The .jar of a custom mod in the draft, to download. */
api.get('/packs/:id/own-mods/:modId/file', async (c) => {
  const row = await packAccess(c);
  const m = (JSON.parse(row.own_mods || '[]') as OwnMod[]).find((x) => x.id === c.req.param('modId'));
  if (!m) throw new HTTPException(404, { message: 'Mod not found.' });
  return fileResponse(c, m.file.sha512, false, m.file.filename);
});

/**
 * Upload of a custom mod from the site (body = the .jar; name in the X-File-Name header). If the pack already has this mod
 * (same mod ID or same file name without the version), the new .jar replaces the old one.
 */
api.post('/packs/:id/own-mods', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c);
  let filename: string;
  let data: Uint8Array;
  if ((c.req.header('content-type') ?? '').includes('application/json')) {
    // the .jar was already sent straight to the storage (POST /packs/:id/uploads)
    const body = await c.req.json<{ uploadId?: string; sha512?: string; filename?: string }>();
    filename = String(body.filename ?? '');
    if (!validJarName(filename)) throw new HTTPException(400, { message: 'Choose a .jar file.' });
    const up = await finishUpload(String(body.uploadId ?? ''), String(body.sha512 ?? ''), MAX_OWN_JAR).catch(() => ({ error: 'Invalid upload.' }));
    if ('error' in up) throw new HTTPException(400, { message: up.error });
    data = up.data;
  } else {
    filename = decodeURIComponent(c.req.header('x-file-name') ?? '');
    if (!validJarName(filename)) throw new HTTPException(400, { message: 'Choose a .jar file.' });
    if (Number(c.req.header('content-length') ?? 0) > MAX_OWN_JAR) throw new HTTPException(413, { message: `The .jar is over ${MAX_OWN_JAR / 1024 / 1024} MB.` });
    data = new Uint8Array(await c.req.arrayBuffer());
  }
  if (!data.length || data.length > MAX_OWN_JAR) throw new HTTPException(413, { message: `The .jar is over ${MAX_OWN_JAR / 1024 / 1024} MB.` });
  if (data[0] !== 0x50 || data[1] !== 0x4b) throw new HTTPException(400, { message: "That doesn't look like a .jar." });
  const sha512 = createHash('sha512').update(data).digest('hex');
  const sha1 = createHash('sha1').update(data).digest('hex');
  const meta = await readJarMeta(data);
  await putBlob(sha512, data);
  const own: OwnMod[] = JSON.parse(row.own_mods || '[]');
  const jar = { name: filename, size: data.length, sha1, sha512, meta };
  const existing = matchOwnMod(own, jar);
  const { mod, warning } = ownModFromJar(
    jar,
    existing,
    own.map((m) => m.id),
  );
  if (existing?.file.sha512 === sha512) return c.json({ pack: packOut(row), mod, warning: `${mod.name} is already in the pack with this same file.` });
  const list = existing ? own.map((m) => (m.id === existing.id ? mod : m)) : [...own, mod];
  const clash = list.find((m) => m.id !== mod.id && m.file.filename.toLowerCase() === filename.toLowerCase());
  if (clash) throw new HTTPException(409, { message: `${clash.name} already uses the file ${filename}. Rename the .jar or remove the other one from the pack.` });
  const cols = { own_mods: JSON.stringify(list), updated_at: Date.now() };
  await db.updateTable('pack').set(cols).where('id', '=', row.id).execute();
  await audit(user.id, 'pack.own_mod', 'pack', row.id, { name: mod.name, version: mod.version, updated: !!existing });
  return c.json({ pack: packOut({ ...row, ...cols }), mod, warning });
});

/** Biggest file the API sends itself; bigger ones go through a direct storage link (Vercel caps a response at ~4.5 MB). */
const MAX_PROXIED = 4 * 1024 * 1024;

async function fileResponse(c: Context<Env>, sha512: string, inline = false, filename?: string) {
  const gone = () => new HTTPException(410, { message: 'The file is gone from the server.' });
  // downloads (Workbench Sync, the site's links) go straight to the storage when there is one
  if (!inline) {
    const url = await blobDownloadUrl(sha512, filename).catch(() => {
      throw gone();
    });
    if (url) return c.redirect(url, 302);
  }
  let data: Uint8Array;
  try {
    data = await readBlob(sha512);
  } catch {
    throw gone();
  }
  if (data.length > MAX_PROXIED) {
    const url = await blobDownloadUrl(sha512, filename);
    if (url) return c.redirect(url, 302);
  }
  return c.body(data, 200, {
    'Content-Type': inline ? 'text/plain; charset=utf-8' : 'application/octet-stream',
    ...(filename ? { 'Content-Disposition': `attachment; filename="${filename.replace(/[^\w.+()\- ]/g, '_')}"` } : {}),
    'Cache-Control': 'private, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
}

/** The Workbench Sync .jar the server distributes (built in the mod's project). */
async function syncJar() {
  try {
    return { name: basename(env.syncJarPath), data: await readFile(env.syncJarPath) };
  } catch {
    throw new HTTPException(503, { message: 'This server doesn\'t have the Workbench Sync .jar yet (see "Workbench Sync" in the README).' });
  }
}

api.get('/m/:token/:ref/kit.zip', async (c) => {
  const { token, ref } = c.req.param();
  if (ref !== 'stable' && ref !== 'test') throw new HTTPException(400, { message: 'The kit follows a channel: stable or test.' });
  const { version: v } = await versionForLink(token, ref);
  const jar = await syncJar();
  const zip = new JSZip();
  zip.file(`mods/${jar.name}`, jar.data);
  zip.file(SYNC_CONFIG_PATH, JSON.stringify({ manifestUrl: `${env.baseUrl}/api/m/${token}/${ref}/manifest.json` }, null, 2));
  const data = await zip.generateAsync({ type: 'uint8array' });
  const name = `${
    v.name
      .replace(/[^\w.\- ]+/g, '')
      .trim()
      .replace(/\s+/g, '-') || 'pack'
  }-${ref === 'stable' ? 'stable' : 'testing'}-kit.zip`;
  return c.body(data, 200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
});

/** Safe file name from the pack name */
const fileBase = (name: string) =>
  name
    .replace(/[^\w.\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-') || 'pack';

/**
 * Prism/MultiMC instance zip: Minecraft and loader already chosen, recommended memory and arguments, and
 * Workbench Sync outside mods/, running as the pre-launch command (updates before the game opens).
 */
async function prismZip(o: { name: string; mcVersion: string; loader: Loader; loaderVersion: string; settings: InstanceSettings; manifestUrl: string; dev?: DevConfig }) {
  const jar = await syncJar();
  const { instanceCfg, mmcPack } = prismInstanceFiles(o);
  const zip = new JSZip();
  zip.file('instance.cfg', instanceCfg);
  zip.file('mmc-pack.json', mmcPack);
  zip.file('minecraft/workbench-sync.jar', jar.data);
  zip.file(`minecraft/${SYNC_CONFIG_PATH}`, JSON.stringify({ manifestUrl: o.manifestUrl }, null, 2));
  if (o.dev) zip.file(`minecraft/${DEV_CONFIG_PATH}`, JSON.stringify(o.dev, null, 2));
  return zip.generateAsync({ type: 'uint8array' });
}

api.get('/m/:token/:ref/prism.zip', async (c) => {
  const { token, ref } = c.req.param();
  if (ref !== 'stable' && ref !== 'test') throw new HTTPException(400, { message: 'The instance follows a channel: stable or test.' });
  const { version: v } = await versionForLink(token, ref);
  const data = await prismZip({
    name: v.name,
    mcVersion: v.mcVersion,
    loader: v.loader,
    loaderVersion: v.loaderVersion,
    settings: v.instance ?? {},
    manifestUrl: `${env.baseUrl}/api/m/${token}/${ref}/manifest.json`,
  });
  const name = `${fileBase(v.name)}${ref === 'test' ? '-testing' : ''}-prism.zip`;
  return c.body(data, 200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
});

// ---------------- Workbench Sync: developer mode ----------------

/** The pack's developer key (only whether it exists and when it was used; the key itself only goes in the kit). */
api.get('/packs/:id/dev-key', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c);
  const k = await db.selectFrom('pack_dev_key').select(['created_at', 'last_used_at']).where('pack_id', '=', row.id).where('user_id', '=', user.id).executeTakeFirst();
  return c.json(k ? { active: true, createdAt: k.created_at, lastUsedAt: k.last_used_at } : { active: false });
});

/** Generates a new key (the previous one stops working) and returns the developer kit with it. */
api.post('/packs/:id/dev-kit', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c);
  const jar = await syncJar();
  const key = newDevKey();
  await db.deleteFrom('pack_dev_key').where('pack_id', '=', row.id).where('user_id', '=', user.id).execute();
  await db
    .insertInto('pack_dev_key')
    .values({ pack_id: row.id, user_id: user.id, key_hash: hashDevKey(key), created_at: Date.now(), last_used_at: null })
    .execute();
  await audit(user.id, 'pack.dev_key', 'pack', row.id);
  const dev: DevConfig = { pushUrl: `${env.baseUrl}/api/dev/push`, key, pack: row.name };
  const testUrl = `${env.baseUrl}/api/m/${row.share_token}/test/manifest.json`;
  if (c.req.query('format') === 'prism') {
    // developer instance for Prism: the current draft (MC version, loader, recommendations) and the key
    const data = await prismZip({
      name: `${row.name} (dev)`,
      mcVersion: row.mc_version,
      loader: row.loader as Loader,
      loaderVersion: row.loader_version,
      settings: JSON.parse(row.instance_settings || '{}'),
      manifestUrl: testUrl,
      dev,
    });
    return c.body(data, 200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${fileBase(row.name)}-dev-prism.zip"`, 'Cache-Control': 'no-store' });
  }
  const zip = new JSZip();
  zip.file(`mods/${jar.name}`, jar.data);
  // developers follow the Testing channel (they get every new version)
  zip.file(SYNC_CONFIG_PATH, JSON.stringify({ manifestUrl: `${env.baseUrl}/api/m/${row.share_token}/test/manifest.json` }, null, 2));
  zip.file(DEV_CONFIG_PATH, JSON.stringify(dev, null, 2));
  const data = await zip.generateAsync({ type: 'uint8array' });
  const name = `${
    row.name
      .replace(/[^\w.\- ]+/g, '')
      .trim()
      .replace(/\s+/g, '-') || 'pack'
  }-dev-kit.zip`;
  return c.body(data, 200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
});

/** Turns developer mode off: the downloaded kit stops sending. */
api.delete('/packs/:id/dev-key', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c);
  await db.deleteFrom('pack_dev_key').where('pack_id', '=', row.id).where('user_id', '=', user.id).execute();
  await audit(user.id, 'pack.dev_key_revoke', 'pack', row.id);
  return c.json({ ok: true });
});

/** Called by Workbench Sync in developer mode: compares (and, with `apply`, saves) the instance's mod list to the draft. */
api.post('/dev/push', async (c) => {
  const auth = c.req.header('authorization') ?? '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!key) throw new HTTPException(401, { message: 'Developer key missing.' });
  const pack = await packForDevKey(key);
  return c.json(await devPush(pack, await c.req.json<DevPushRequest>()));
});

/**
 * Called by Workbench Sync in developer mode before saving: the configs the server doesn't have yet, in
 * batches ({ blobs: [{ sha512, data (base64) }] }). Each one is stored only if the hash matches.
 */
const MAX_BLOB_BATCH = 16 * 1024 * 1024;
api.post('/dev/blobs', async (c) => {
  const auth = c.req.header('authorization') ?? '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!key) throw new HTTPException(401, { message: 'Developer key missing.' });
  await packForDevKey(key);
  if (Number(c.req.header('content-length') ?? 0) > MAX_BLOB_BATCH * 1.4) throw new HTTPException(413, { message: 'Batch too big.' });
  const body = await c.req.json<{ blobs?: { sha512: string; data: string }[] }>();
  const blobs = Array.isArray(body.blobs) ? body.blobs : [];
  let total = 0;
  const bad: string[] = [];
  for (const b of blobs) {
    if (!b || !validSha512(b.sha512) || typeof b.data !== 'string') throw new HTTPException(400, { message: 'Invalid batch.' });
    const data = Buffer.from(b.data, 'base64');
    total += data.length;
    if (data.length > MAX_FILE_SIZE || total > MAX_BLOB_BATCH) throw new HTTPException(413, { message: 'File or batch too big.' });
    if (!(await putBlob(b.sha512, data))) bad.push(b.sha512);
  }
  if (bad.length) throw new HTTPException(400, { message: `${bad.length} file(s) arrived different from the given hash.` });
  return c.json({ ok: true, stored: blobs.length });
});

/** Called by Workbench Sync in developer mode: the .jar of a custom mod (body = the file, up to 50 MB). */
api.put('/dev/blobs/:sha512', async (c) => {
  const auth = c.req.header('authorization') ?? '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!key) throw new HTTPException(401, { message: 'Developer key missing.' });
  await packForDevKey(key);
  const sha512 = c.req.param('sha512');
  if (!validSha512(sha512)) throw new HTTPException(400, { message: 'Invalid hash.' });
  if (Number(c.req.header('content-length') ?? 0) > MAX_OWN_JAR) throw new HTTPException(413, { message: 'File too big.' });
  const data = new Uint8Array(await c.req.arrayBuffer());
  if (data.length > MAX_OWN_JAR) throw new HTTPException(413, { message: 'File too big.' });
  if (!(await putBlob(sha512, data))) throw new HTTPException(400, { message: 'The file arrived different from the given hash.' });
  return c.json({ ok: true });
});

/**
 * Called by Workbench Sync in developer mode: upload links for the files the server doesn't have yet. The bytes go
 * straight to the storage (PUT on each link); then /dev/uploads/done checks them.
 */
api.post('/dev/uploads', async (c) => {
  const auth = c.req.header('authorization') ?? '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!key) throw new HTTPException(401, { message: 'Developer key missing.' });
  await packForDevKey(key);
  const body = await c.req.json<{ files?: { sha512: string; size: number }[] }>();
  const files = Array.isArray(body.files) ? body.files : [];
  if (files.length > 2000) throw new HTTPException(400, { message: 'Too many files.' });
  for (const f of files) if (!f || !validSha512(f.sha512) || !(f.size >= 0) || f.size > MAX_OWN_JAR) throw new HTTPException(400, { message: 'Invalid file list (or file over the limit).' });
  const missing = await missingBlobs(files.map((f) => f.sha512));
  const uploads = await Promise.all(missing.map(async (sha512) => ({ sha512, ...(await createUpload()) })));
  return c.json({ uploads });
});

/** Called by Workbench Sync after sending the bytes: checks each upload's hash and stores it. */
api.post('/dev/uploads/done', async (c) => {
  const auth = c.req.header('authorization') ?? '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!key) throw new HTTPException(401, { message: 'Developer key missing.' });
  await packForDevKey(key);
  const body = await c.req.json<{ uploads?: { id: string; sha512: string }[] }>();
  const uploads = Array.isArray(body.uploads) ? body.uploads.slice(0, 2000) : [];
  const bad: string[] = [];
  for (const u of uploads) {
    const r = await finishUpload(String(u?.id ?? ''), String(u?.sha512 ?? ''), MAX_OWN_JAR).catch((e: Error) => ({ error: e.message }));
    if ('error' in r) bad.push(`${String(u?.sha512 ?? '').slice(0, 12)}: ${r.error}`);
  }
  if (bad.length) throw new HTTPException(400, { message: `${bad.length} file(s) didn't arrive right (${bad.slice(0, 3).join('; ')}).` });
  return c.json({ ok: true, stored: uploads.length });
});

/** Upload link for a custom mod's .jar sent from the site (the bytes go straight to the storage). */
api.post('/packs/:id/uploads', async (c) => {
  requireUser(c);
  await packAccess(c);
  return c.json(await createUpload());
});

/** Local storage only (development): receives the bytes of an upload link. In production the links point to Supabase. */
api.put('/uploads/:id', async (c) => {
  if (!usesLocalDisk()) throw new HTTPException(404, { message: 'Not found.' });
  const id = c.req.param('id');
  if (!validLocalUpload(id, Number(c.req.query('e')), c.req.query('s') ?? '')) throw new HTTPException(403, { message: 'Invalid or expired upload link.' });
  if (Number(c.req.header('content-length') ?? 0) > MAX_OWN_JAR) throw new HTTPException(413, { message: 'File too big.' });
  const data = new Uint8Array(await c.req.arrayBuffer());
  if (data.length > MAX_OWN_JAR) throw new HTTPException(413, { message: 'File too big.' });
  await writeLocalUpload(id, data);
  return c.json({ ok: true });
});

/**
 * Daily maintenance (Vercel Cron, with Authorization: Bearer CRON_SECRET): removes abandoned uploads and, by
 * touching the database and the storage, keeps the free Turso and Supabase plans from pausing.
 */
api.get('/cron/daily', async (c) => {
  if (!env.cronSecret || c.req.header('authorization') !== `Bearer ${env.cronSecret}`) throw new HTTPException(401, { message: 'Unauthorized.' });
  const packs = Number(
    (
      await db
        .selectFrom('pack')
        .select((eb) => eb.fn.countAll().as('n'))
        .executeTakeFirst()
    )?.n ?? 0,
  );
  const storage = await storageMaintenance();
  return c.json({ ok: true, packs, ...storage });
});

// ---------------- editors and activity ----------------

api.get('/packs/:id/members', async (c) => {
  const row = await packAccess(c);
  const rows = await db
    .selectFrom('pack_member')
    .innerJoin('user', 'user.id', 'pack_member.user_id')
    .select(['user.id', 'user.name', 'pack_member.created_at'])
    .where('pack_member.pack_id', '=', row.id)
    .orderBy('pack_member.created_at')
    .execute();
  const out: PackMembers = {
    owner: { id: row.user_id, name: row.owner_name },
    editors: rows.map((r) => ({ id: r.id, name: r.name, since: r.created_at })),
    invite: row.role === 'owner' ? row.invite_token : null,
  };
  return c.json(out);
});

/** Generates another invitation link (the previous one stops working). */
api.post('/packs/:id/invite', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c, 'owner');
  const invite = newShareToken();
  await db.updateTable('pack').set({ invite_token: invite }).where('id', '=', row.id).execute();
  await audit(user.id, 'pack.invite', 'pack', row.id);
  return c.json({ invite });
});

/** Turns invitations off (whoever already joined keeps editing). */
api.delete('/packs/:id/invite', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c, 'owner');
  await db.updateTable('pack').set({ invite_token: null }).where('id', '=', row.id).execute();
  await audit(user.id, 'pack.invite_off', 'pack', row.id);
  return c.json({ ok: true });
});

async function packForInvite(token: string) {
  const row = token
    ? await db
        .selectFrom('pack')
        .innerJoin('user', 'user.id', 'pack.user_id')
        .select(['pack.id', 'pack.name', 'pack.user_id', 'user.name as owner_name'])
        .where('pack.invite_token', '=', token)
        .executeTakeFirst()
    : undefined;
  if (!row) throw new HTTPException(404, { message: 'Invalid or disabled invitation. Ask the pack owner for a new link.' });
  return row;
}

/** What the invitation offers (for the accept page). */
api.get('/invites/:token', async (c) => {
  const user = requireUser(c);
  const row = await packForInvite(c.req.param('token'));
  return c.json({ packId: row.id, name: row.name, owner: row.owner_name, role: await packRole(row, user.id) });
});

api.post('/invites/:token/accept', async (c) => {
  const user = requireUser(c);
  const row = await packForInvite(c.req.param('token'));
  if (!(await packRole(row, user.id))) {
    await db.insertInto('pack_member').values({ pack_id: row.id, user_id: user.id, created_at: Date.now() }).execute();
    await audit(user.id, 'pack.join', 'pack', row.id);
  }
  return c.json({ packId: row.id });
});

/** The owner removes an editor, or the editor leaves the pack. Their developer key stops working. */
api.delete('/packs/:id/members/:userId', async (c) => {
  const user = requireUser(c);
  const row = await packAccess(c);
  const target = c.req.param('userId');
  if (target === row.user_id) throw new HTTPException(400, { message: "The owner can't leave their own pack." });
  if (row.role !== 'owner' && target !== user.id) throw new HTTPException(403, { message: 'Only the pack owner removes editors.' });
  const gone = await db.deleteFrom('pack_member').where('pack_id', '=', row.id).where('user_id', '=', target).executeTakeFirst();
  if (!Number(gone.numDeletedRows)) throw new HTTPException(404, { message: "That person doesn't edit this pack." });
  await db.deleteFrom('pack_dev_key').where('pack_id', '=', row.id).where('user_id', '=', target).execute();
  await db.deleteFrom('pack_dev_base').where('pack_id', '=', row.id).where('user_id', '=', target).execute();
  const name = (await userNames([target])).get(target) ?? '';
  await audit(user.id, target === user.id ? 'pack.leave' : 'pack.member_remove', 'pack', row.id, { name });
  return c.json({ ok: true });
});

/** Pack activity log (newest first). */
api.get('/packs/:id/activity', async (c) => {
  const row = await packAccess(c);
  const before = Number(c.req.query('before') ?? 0);
  let q = db
    .selectFrom('audit_log')
    .leftJoin('user', 'user.id', 'audit_log.user_id')
    .select(['audit_log.id', 'audit_log.action', 'audit_log.data', 'audit_log.created_at', 'user.name as user_name'])
    .where('audit_log.entity', '=', 'pack')
    .where('audit_log.entity_id', '=', row.id);
  if (before > 0) q = q.where('audit_log.id', '<', before);
  const rows = await q.orderBy('audit_log.id', 'desc').limit(40).execute();
  const out: PackActivity[] = rows.map((r) => ({ id: r.id, action: r.action, user: r.user_name ?? '', data: JSON.parse(r.data || '{}'), at: r.created_at }));
  return c.json(out);
});

/** Just the mod (for those who prefer pasting the link when the mod asks for it). */
api.get('/sync/workbench-sync.jar', async (c) => {
  const jar = await syncJar();
  return c.body(jar.data, 200, { 'Content-Type': 'application/java-archive', 'Content-Disposition': `attachment; filename="${jar.name}"` });
});

// ---------------- administration ----------------

api.get('/admin/audit', async (c) => {
  requireMod(c);
  const rows = await db
    .selectFrom('audit_log')
    .leftJoin('user', 'user.id', 'audit_log.user_id')
    .select(['audit_log.id', 'audit_log.action', 'audit_log.entity', 'audit_log.entity_id', 'audit_log.data', 'audit_log.created_at', 'user.name as user_name'])
    .orderBy('audit_log.id', 'desc')
    .limit(200)
    .execute();
  return c.json(rows);
});

api.get('/admin/users', async (c) => {
  const u = requireUser(c);
  if (u.role !== 'admin') throw new HTTPException(403, { message: 'Apenas admins.' });
  return c.json(await db.selectFrom('user').select(['id', 'name', 'email', 'role']).execute());
});

api.patch('/admin/users/:id', async (c) => {
  const u = requireUser(c);
  if (u.role !== 'admin') throw new HTTPException(403, { message: 'Apenas admins.' });
  const { role } = await c.req.json<{ role: string }>();
  if (!['user', 'moderator', 'admin'].includes(role)) throw new HTTPException(400, { message: 'Invalid role.' });
  if (c.req.param('id') === u.id && role !== 'admin') throw new HTTPException(400, { message: "You can't remove your own admin access." });
  await db.updateTable('user').set({ role }).where('id', '=', c.req.param('id')).execute();
  await audit(u.id, 'user.role', 'user', c.req.param('id'), { role });
  return c.json({ ok: true });
});

api.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'Erro interno.' }, 500);
});
