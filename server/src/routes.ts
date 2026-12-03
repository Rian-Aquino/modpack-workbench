import { Hono, type Context, type Next } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { auth, enabledSocial, type SessionUser } from './auth.ts';
import { audit, db } from './db.ts';
import { ensureMod, getMods, getVersions, searchMods, syncVersions } from './mods.ts';
import { modrinth } from './modrinth.ts';
import { isAccepted, PAIR_KINDS, pairKey, TAG_KINDS, wilson, type CommunityTag, type ModTagScore, type PairClaim, type PairKind, type TagKind } from '../../shared/community.ts';
import { LOADERS, MOD_ID_RE, type Loader, type Pack, type PackPatch } from '../../shared/mods.ts';

type Env = { Variables: { user: SessionUser | null } };
export const api = new Hono<Env>();

// ---------------- sessão / permissões ----------------

api.use('*', async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  c.set('user', (session?.user as SessionUser | undefined) ?? null);
  await next();
});

const requireUser = (c: Context<Env>) => {
  const u = c.get('user');
  if (!u) throw new HTTPException(401, { message: 'Faça login para continuar.' });
  return u;
};
const isMod = (u: SessionUser | null) => u?.role === 'moderator' || u?.role === 'admin';
const requireMod = (c: Context<Env>) => {
  const u = requireUser(c);
  if (!isMod(u)) throw new HTTPException(403, { message: 'Apenas moderadores.' });
  return u;
};

// limite simples de escrita por usuário (protege contra scripts/abuso)
const writes = new Map<string, number[]>();
const WRITE_LIMIT = 240; // por minuto
async function rateLimit(c: Context<Env>, next: Next) {
  if (c.req.method !== 'GET') {
    const key = c.get('user')?.id ?? c.req.header('x-forwarded-for') ?? 'anon';
    const now = Date.now();
    const list = (writes.get(key) ?? []).filter((t) => now - t < 60_000);
    if (list.length >= WRITE_LIMIT) throw new HTTPException(429, { message: 'Muitas ações seguidas — espere um minuto.' });
    list.push(now);
    writes.set(key, list);
  }
  await next();
}
api.use('*', rateLimit);

const assertModId = (id: string) => {
  if (!MOD_ID_RE.test(id)) throw new HTTPException(400, { message: `ID de mod inválido: ${id}` });
};
const chunk = <T,>(arr: T[], n = 500) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** O mod precisa existir no catálogo do servidor (busca no Modrinth se ainda não estiver). */
async function requireKnownMod(id: string) {
  assertModId(id);
  const m = await ensureMod(id);
  if (!m) throw new HTTPException(404, { message: `Mod ${id} não encontrado.` });
  return m;
}

// ---------------- config ----------------

api.get('/config', (c) => c.json({ socialProviders: enabledSocial }));

api.get('/game-versions', async (c) => c.json(await modrinth.gameVersions()));

// ---------------- catálogo de mods ----------------

api.get('/mods/search', async (c) => {
  const q = c.req.query();
  try {
    return c.json(
      await searchMods({
        q: q.q,
        loader: LOADERS.includes(q.loader as Loader) ? q.loader : undefined,
        mc: q.mc || undefined,
        tag: q.tag || undefined,
        untagged: q.untagged === '1',
        offset: Number(q.offset) || 0,
        limit: Number(q.limit) || 20,
      }),
    );
  } catch (e) {
    throw new HTTPException(502, { message: `Busca indisponível: ${(e as Error).message}` });
  }
});

/** Dados dos mods; com `versions`, também baixa (se preciso) e devolve as versões, filtradas pelo loader. */
api.post('/mods/get', async (c) => {
  const body = await c.req.json<{ ids: string[]; versions?: boolean; sync?: boolean; loader?: string }>();
  const ids = [...new Set(body.ids ?? [])].filter((id) => MOD_ID_RE.test(id)).slice(0, 2000);
  // `sync`: só garante versões/dependências baixadas (a resposta traz o resumo de dependências)
  if (body.versions || body.sync) await syncVersions(ids);
  const mods = await getMods(ids);
  return c.json({ mods, versions: body.versions ? await getVersions(ids, body.loader) : undefined });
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
    if (cur === selfId) throw new HTTPException(400, { message: 'Uma tag não pode ficar dentro dela mesma.' });
    if (seen.has(cur)) break;
    seen.add(cur);
    const row: { parent_id: string | null } | undefined = await db.selectFrom('tag').select('parent_id').where('id', '=', cur).executeTakeFirst();
    if (!row) throw new HTTPException(400, { message: `Tag-mãe ${parentId} não existe.` });
    cur = row.parent_id;
  }
}

api.post('/tags', async (c) => {
  const user = requireUser(c);
  const body = await c.req.json<{ name: string; description?: string; parentId?: string | null; kind: TagKind }>();
  const name = body.name?.trim();
  if (!name || name.length > 80) throw new HTTPException(400, { message: 'Nome inválido.' });
  if (!TAG_KINDS.includes(body.kind)) throw new HTTPException(400, { message: 'Tipo inválido.' });
  await assertParent(body.parentId);
  const dup = await db.selectFrom('tag').select('id').where((eb) => eb(eb.fn('lower', ['name']), '=', name.toLowerCase())).where('status', '!=', 'rejected').executeTakeFirst();
  if (dup) throw new HTTPException(409, { message: `Já existe uma tag com esse nome (${dup.id}).` });
  let id = slugify(name);
  for (let i = 2; await db.selectFrom('tag').select('id').where('id', '=', id).executeTakeFirst(); i++) id = `${slugify(name)}-${i}`;
  const now = Date.now();
  const status = isMod(user) ? 'approved' : 'proposed';
  await db.insertInto('tag').values({ id, name, description: body.description?.trim() ?? '', parent_id: body.parentId ?? null, kind: body.kind, status, alias_of: null, created_by: user.id, created_at: now, updated_at: now }).execute();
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
    if (!TAG_KINDS.includes(body.kind)) throw new HTTPException(400, { message: 'Tipo inválido.' });
    patch.kind = body.kind;
  }
  if (body.status !== undefined) {
    if (!['approved', 'proposed', 'rejected', 'deprecated'].includes(body.status)) throw new HTTPException(400, { message: 'Status inválido.' });
    patch.status = body.status;
  }
  const res = await db.updateTable('tag').set(patch).where('id', '=', id).executeTakeFirst();
  if (!Number(res.numUpdatedRows)) throw new HTTPException(404, { message: 'Tag não encontrada.' });
  await audit(user.id, 'tag.update', 'tag', id, body);
  return c.json({ ok: true });
});

/** Funde a tag em outra: votos migram, filhas mudam de mãe, a antiga vira sinônimo. */
api.post('/tags/:id/merge', async (c) => {
  const user = requireMod(c);
  const id = c.req.param('id');
  const { into } = await c.req.json<{ into: string }>();
  if (!into || into === id) throw new HTTPException(400, { message: 'Destino inválido.' });
  const target = await db.selectFrom('tag').select(['id', 'kind']).where('id', '=', into).executeTakeFirst();
  if (!target) throw new HTTPException(404, { message: 'Tag de destino não existe.' });
  await db.transaction().execute(async (trx) => {
    const votes = await trx.selectFrom('mod_tag_vote').selectAll().where('tag_id', '=', id).execute();
    for (const v of votes) {
      await trx.insertInto('mod_tag_vote').values({ ...v, tag_id: into }).onConflict((oc) => oc.columns(['user_id', 'mod_id', 'tag_id']).doNothing()).execute();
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

// ---------------- votos de tag em mods ----------------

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
        eb.fn.sum<number>(eb.case().when('user_id', '=', user?.id ?? '').then(eb.ref('value')).else(0).end()).as('mine'),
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
  if (![1, -1, 0].includes(value)) throw new HTTPException(400, { message: 'Voto inválido.' });
  const tag = await db.selectFrom('tag').select(['id', 'kind', 'status', 'alias_of']).where('id', '=', tagId).executeTakeFirst();
  if (!tag) throw new HTTPException(404, { message: 'Tag não encontrada.' });
  if (tag.alias_of) tagId = tag.alias_of;
  if (tag.kind === 'category') throw new HTTPException(400, { message: 'Categorias só agrupam tags; vote numa tag dentro dela.' });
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

// ---------------- relações entre pares de mods ----------------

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
        eb.fn.sum<number>(eb.case().when('v.user_id', '=', userId ?? '').then(eb.ref('v.value')).else(0).end()).as('mine'),
      ])
      .groupBy(['p.id', 'p.mod_a', 'p.mod_b', 'p.kind', 'p.note', 'p.source_url', 'p.created_at', 'ma.name', 'mb.name']);
    q = mode === 'within' ? q.where('p.mod_a', 'in', part) : q.where((eb) => eb.or([eb('p.mod_a', 'in', part), eb('p.mod_b', 'in', part)]));
    for (const r of await q.execute()) {
      found.set(r.id, { id: r.id, modA: r.mod_a, modB: r.mod_b, nameA: r.name_a, nameB: r.name_b, kind: r.kind as PairKind, note: r.note, sourceUrl: r.source_url, up: Number(r.up), down: Number(r.down), myVote: Number(r.mine), createdAt: r.created_at });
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
  if (!PAIR_KINDS.includes(body.kind)) throw new HTTPException(400, { message: 'Tipo de relação inválido.' });
  if (body.modA === body.modB) throw new HTTPException(400, { message: 'Escolha dois mods diferentes.' });
  if (body.sourceUrl && !/^https?:\/\//.test(body.sourceUrl)) throw new HTTPException(400, { message: 'Link de fonte inválido.' });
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
  if (![1, -1, 0].includes(value)) throw new HTTPException(400, { message: 'Voto inválido.' });
  if (!(await db.selectFrom('pair_claim').select('id').where('id', '=', id).executeTakeFirst())) throw new HTTPException(404, { message: 'Relação não encontrada.' });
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
  if (!claim) throw new HTTPException(404, { message: 'Relação não encontrada.' });
  const others = await db.selectFrom('pair_vote').select('user_id').where('claim_id', '=', id).where('user_id', '!=', user.id).executeTakeFirst();
  if (!isMod(user) && (claim.created_by !== user.id || others)) throw new HTTPException(403, { message: 'Só quem criou (sem votos de outros) ou moderadores podem apagar.' });
  await db.deleteFrom('pair_claim').where('id', '=', id).execute();
  await audit(user.id, 'pair.delete', 'pair_claim', id, claim);
  return c.json({ ok: true });
});

// ---------------- modpacks (por conta) ----------------

type PackRow = { id: string; user_id: string; name: string; mc_version: string; loader: string; loader_version: string; mod_ids: string; pinned: string; ignored_warnings: string; created_at: number; updated_at: number };
const rowToPack = (r: PackRow): Pack => ({
  id: r.id,
  name: r.name,
  mcVersion: r.mc_version,
  loader: r.loader as Loader,
  loaderVersion: r.loader_version,
  modIds: JSON.parse(r.mod_ids),
  pinned: JSON.parse(r.pinned),
  ignoredWarnings: JSON.parse(r.ignored_warnings),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

async function ownPack(c: Context<Env>) {
  const user = requireUser(c);
  const row = await db.selectFrom('pack').selectAll().where('id', '=', c.req.param('id') ?? '').executeTakeFirst();
  if (!row || row.user_id !== user.id) throw new HTTPException(404, { message: 'Pack não encontrado.' });
  return row;
}

function packColumns(p: PackPatch) {
  const out: Partial<PackRow> = {};
  if (p.name !== undefined) out.name = String(p.name).trim().slice(0, 120) || 'Modpack';
  if (p.mcVersion !== undefined) out.mc_version = String(p.mcVersion).slice(0, 30);
  if (p.loader !== undefined) {
    if (!LOADERS.includes(p.loader)) throw new HTTPException(400, { message: 'Loader inválido.' });
    out.loader = p.loader;
  }
  if (p.loaderVersion !== undefined) out.loader_version = String(p.loaderVersion).slice(0, 60);
  if (p.modIds !== undefined) {
    const ids = [...new Set(p.modIds)].filter((id) => MOD_ID_RE.test(id));
    if (ids.length > 2000) throw new HTTPException(400, { message: 'Pack grande demais (máx. 2000 mods).' });
    out.mod_ids = JSON.stringify(ids);
  }
  if (p.pinned !== undefined) out.pinned = JSON.stringify(Object.fromEntries(Object.entries(p.pinned ?? {}).filter(([k, v]) => MOD_ID_RE.test(k) && typeof v === 'string')));
  if (p.ignoredWarnings !== undefined) out.ignored_warnings = JSON.stringify((p.ignoredWarnings ?? []).filter((x) => typeof x === 'string').slice(0, 5000));
  return out;
}

api.get('/packs', async (c) => {
  const user = requireUser(c);
  const rows = await db.selectFrom('pack').selectAll().where('user_id', '=', user.id).orderBy('updated_at', 'desc').execute();
  return c.json(rows.map(rowToPack));
});

api.post('/packs', async (c) => {
  const user = requireUser(c);
  const body = await c.req.json<PackPatch>();
  const cols = packColumns({ name: 'Novo modpack', mcVersion: '1.21.1', loader: 'neoforge', ...body });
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
    created_at: now,
    updated_at: now,
  };
  await db.insertInto('pack').values(row).execute();
  return c.json(rowToPack(row));
});

api.get('/packs/:id', async (c) => c.json(rowToPack(await ownPack(c))));

api.patch('/packs/:id', async (c) => {
  const row = await ownPack(c);
  const cols = { ...packColumns(await c.req.json<PackPatch>()), updated_at: Date.now() };
  await db.updateTable('pack').set(cols).where('id', '=', row.id).execute();
  return c.json(rowToPack({ ...row, ...cols }));
});

api.delete('/packs/:id', async (c) => {
  const row = await ownPack(c);
  await db.deleteFrom('pack').where('id', '=', row.id).execute();
  return c.json({ ok: true });
});

// ---------------- administração ----------------

api.get('/admin/audit', async (c) => {
  requireMod(c);
  const rows = await db.selectFrom('audit_log').leftJoin('user', 'user.id', 'audit_log.user_id').select(['audit_log.id', 'audit_log.action', 'audit_log.entity', 'audit_log.entity_id', 'audit_log.data', 'audit_log.created_at', 'user.name as user_name']).orderBy('audit_log.id', 'desc').limit(200).execute();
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
  if (!['user', 'moderator', 'admin'].includes(role)) throw new HTTPException(400, { message: 'Papel inválido.' });
  if (c.req.param('id') === u.id && role !== 'admin') throw new HTTPException(400, { message: 'Você não pode remover seu próprio acesso de admin.' });
  await db.updateTable('user').set({ role }).where('id', '=', c.req.param('id')).execute();
  await audit(u.id, 'user.role', 'user', c.req.param('id'), { role });
  return c.json({ ok: true });
});

api.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'Erro interno.' }, 500);
});
