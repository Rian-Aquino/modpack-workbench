import { depModId, loaderMatches, type ModInfo, type ModVersion, type Pack } from './types';
import i18n from '../i18n';
import { isAccepted, pct, type CommunityTag, type ModTagScore, type PairClaim } from '../../shared/community';
import { activeBridges, GUEST_SUBSTITUTES, possibleBridges } from '../../shared/bridges';
import { pickVersion } from './versions';

export type WarnLevel = 'error' | 'warn' | 'info';
export type WarnKind = 'missing-dep' | 'conflict' | 'overlap' | 'possible-overlap' | 'needs-patch' | 'version' | 'unsynced' | 'optional' | 'foreign' | 'exact-mismatch';

export interface PackWarning {
  id: string;
  level: WarnLevel;
  kind: WarnKind;
  title: string;
  detail?: string;
  modIds: string[];
  /** Mod to add to fix it */
  fix?: { modId: string; label: string };
  /** Pair of mods with no voted relation yet — the screen offers "they are redundant / complementary" */
  pair?: { a: string; b: string };
  /** Existing community relation (to vote on it) */
  claimId?: string;
}

export interface PackCheckInput {
  pack: Pack;
  /** Data of the pack's mods and their dependencies (for the names) */
  mods: Map<string, ModInfo>;
  /** Versions per mod: for the pack's loader and for the loaders a bridge (e.g. Sinytra Connector) can load */
  versionsByMod: Map<string, ModVersion[]>;
  /** Exact versions required by mods of the pack (see `exactRequirements`), by ID */
  exactVersions: Map<string, ModVersion>;
  /** Mods whose versions are still being downloaded */
  pending: Set<string>;
  /** Community data: tags, votes per mod and relations between pairs inside the pack */
  community: { tagById: Map<string, CommunityTag>; modTags: Map<string, ModTagScore[]>; pairs: PairClaim[] };
}

export interface PackCheckResult {
  resolved: Map<string, ModVersion | null>;
  /** How each version ended up in the pack (native, required by a translation layer, through a loader bridge...) */
  via: Map<string, Via>;
  warnings: PackWarning[];
}

/**
 * - native: version for the pack's loader and MC
 * - exact: exact version required by another mod of the pack (e.g. Roxy requires voxy for Fabric 1.21.11)
 * - bridge: version for another loader, loaded by a bridge in the pack (e.g. a Fabric mod through Sinytra Connector)
 * - foreign: pinned by hand outside the pack's MC/loader, with no known layer
 */
export type Via = { kind: 'native' } | { kind: 'exact'; by: string } | { kind: 'bridge'; bridge: string } | { kind: 'foreign' };

const LOADER_LABEL: Record<string, string> = { neoforge: 'NeoForge', fabric: 'Fabric', forge: 'Forge', quilt: 'Quilt' };
export const loaderLabel = (l: string) => LOADER_LABEL[l] ?? l;

/** "Fabric · 1.21.11" — loader and MC of a version (for versions from outside the pack). */
export const versionTarget = (v: ModVersion) => `${v.loaders.map(loaderLabel).join('/')} · ${v.gameVersions.slice(0, 2).join(', ')}${v.gameVersions.length > 2 ? '…' : ''}`;

const isNative = (v: ModVersion, pack: Pack) => loaderMatches(v.loaders, pack.loader) && v.gameVersions.includes(pack.mcVersion);

/**
 * Exact versions that native mods of the pack require from other mods of the pack (required dependency with
 * a version ID on Modrinth). Mods whose version was pinned by hand are left out (the owner decided).
 */
export function exactRequirements(pack: Pack, versionsByMod: Map<string, ModVersion[]>) {
  const inPack = new Set(pack.modIds);
  const req = new Map<string, { versionId: string; by: string }>();
  for (const id of pack.modIds) {
    const v = pickVersion(versionsByMod.get(id) ?? [], pack.mcVersion, pack.loader, pack.pinned[id]);
    if (!v || !loaderMatches(v.loaders, pack.loader)) continue;
    for (const d of v.deps) {
      if (d.type !== 'required' || !depModId(d) || !d.versionId) continue;
      const target = depModId(d)!;
      if (target !== id && inPack.has(target) && !req.has(target)) req.set(target, { versionId: d.versionId, by: id });
    }
  }
  return req;
}

/**
 * Version of each mod: pinned by hand > exact one required by another mod > native (pack's MC + loader) >
 * for another loader, loaded by a bridge in the pack.
 */
export function resolveVersions(pack: Pack, versionsByMod: Map<string, ModVersion[]>, exactVersions: Map<string, ModVersion>) {
  const bridges = activeBridges(pack.loader, pack.modIds);
  const req = exactRequirements(pack, versionsByMod);
  const resolved = new Map<string, ModVersion | null>();
  const via = new Map<string, Via>();
  const bridged = (v: ModVersion) => bridges.find((b) => v.gameVersions.includes(pack.mcVersion) && b.guests.some((g) => loaderMatches(v.loaders, g)));
  const classify = (id: string, v: ModVersion): Via => {
    if (isNative(v, pack)) return { kind: 'native' };
    const r = req.get(id);
    if (r && r.versionId === v.id) return { kind: 'exact', by: r.by };
    const b = bridged(v);
    return b ? { kind: 'bridge', bridge: b.modId } : { kind: 'foreign' };
  };
  for (const id of pack.modIds) {
    const vs = versionsByMod.get(id) ?? [];
    const r = req.get(id);
    const pinnedId = pack.pinned[id];
    let v: ModVersion | null | undefined = pinnedId ? (vs.find((x) => x.id === pinnedId) ?? exactVersions.get(pinnedId)) : undefined;
    if (!v && r) v = vs.find((x) => x.id === r.versionId) ?? exactVersions.get(r.versionId);
    if (!v) v = pickVersion(vs, pack.mcVersion, pack.loader);
    for (const b of bridges) for (const g of b.guests) v ??= pickVersion(vs, pack.mcVersion, g as Pack['loader']);
    resolved.set(id, v ?? null);
    if (v) via.set(id, classify(id, v));
  }
  return { resolved, via, req };
}

export function checkPack({ pack, mods, versionsByMod, exactVersions, pending, community }: PackCheckInput): PackCheckResult {
  const inPack = new Set(pack.modIds);
  const { resolved, via, req } = resolveVersions(pack, versionsByMod, exactVersions);
  const warnings: PackWarning[] = [];
  const seen = new Set<string>();
  const push = (w: PackWarning) => {
    if (seen.has(w.id)) return;
    seen.add(w.id);
    warnings.push(w);
  };
  const nameOf = (modId: string) => mods.get(modId)?.name ?? modId.replace(/^mr-/, '');

  // 1) version chosen for each mod
  for (const id of pack.modIds) {
    if (pending.has(id)) {
      resolved.set(id, null);
      via.delete(id);
      continue;
    }
    const versions = versionsByMod.get(id);
    if (!versions && !resolved.get(id)) {
      push({
        id: `unsynced:${id}`,
        level: 'warn',
        kind: 'unsynced',
        title: i18n.t('check.unsynced.title', { mod: nameOf(id) }),
        detail: i18n.t('check.unsynced.detail'),
        modIds: [id],
      });
      continue;
    }
    const v = resolved.get(id);
    if (!v) {
      const native = (versions ?? []).filter((x) => loaderMatches(x.loaders, pack.loader));
      const mcs = [...new Set(native.flatMap((x) => x.gameVersions))].slice(0, 6).join(', ') || i18n.t('check.none');
      // a mod for another loader that a bridge (e.g. Sinytra Connector) would make run
      const bridge = possibleBridges(pack.loader).find(
        (b) => !inPack.has(b.modId) && (versions ?? []).some((x) => x.gameVersions.includes(pack.mcVersion) && b.guests.some((g) => loaderMatches(x.loaders, g))),
      );
      push({
        id: `version:${id}`,
        level: 'error',
        kind: 'version',
        title: i18n.t('check.version.title', { mod: nameOf(id), mc: pack.mcVersion, loader: loaderLabel(pack.loader) }),
        detail: bridge
          ? i18n.t('check.version.bridge', { loaders: bridge.guests.map(loaderLabel).join('/'), mc: pack.mcVersion, bridge: bridge.name, loader: loaderLabel(pack.loader) })
          : i18n.t('check.version.available', { loader: loaderLabel(pack.loader), list: mcs }),
        modIds: [id],
        fix: bridge ? { modId: bridge.modId, label: i18n.t('check.add', { name: bridge.name }) } : undefined,
      });
      continue;
    }
    const how = via.get(id);
    const r = req.get(id);
    if (r && pack.pinned[id] && pack.pinned[id] !== r.versionId)
      push({
        id: `exact:${id}`,
        level: 'warn',
        kind: 'exact-mismatch',
        title: i18n.t('check.exact.title', { by: nameOf(r.by), mod: nameOf(id) }),
        detail: i18n.t('check.exact.detail', { version: v.versionNumber, by: nameOf(r.by) }),
        modIds: [id, r.by],
      });
    else if (how?.kind === 'foreign')
      push({
        id: `foreign:${id}`,
        level: 'warn',
        kind: 'foreign',
        title: i18n.t('check.foreign.title', { mod: nameOf(id), target: versionTarget(v) }),
        detail: i18n.t('check.foreign.detail', { loader: loaderLabel(pack.loader), mc: pack.mcVersion }),
        modIds: [id],
      });
  }

  // projects embedded (jar-in-jar) by some mod of the pack
  const embedded = new Set<string>();
  for (const v of resolved.values()) v?.deps.forEach((d) => d.type === 'embedded' && depModId(d) && embedded.add(depModId(d)!));

  // 2) dependencies and incompatibilities declared by the authors
  for (const [id, v] of resolved) {
    if (!v) continue;
    // translated mod (from another loader): some dependencies are met by another mod on the pack's loader
    const guest = !loaderMatches(v.loaders, pack.loader);
    for (const d of v.deps) {
      if (!depModId(d)) continue;
      let target = depModId(d)!;
      if (target === id) continue;
      const sub = guest ? GUEST_SUBSTITUTES.find((s) => s.dep === target && s.hosts.includes(pack.loader) && v.loaders.includes(s.guest)) : undefined;
      if (sub && !inPack.has(target)) target = sub.by;
      const fix = { modId: target, label: i18n.t('check.add', { name: sub && target === sub.by ? sub.name : nameOf(target) }) };
      if (d.type === 'required' && !inPack.has(target) && !embedded.has(target)) {
        push({
          id: `missing:${id}:${target}`,
          level: 'error',
          kind: 'missing-dep',
          title: i18n.t('check.missing.title', { mod: nameOf(id), dep: sub && target === sub.by ? sub.name : nameOf(target) }),
          detail:
            sub && target === sub.by
              ? i18n.t('check.missing.substitute', { mod: nameOf(id), guest: loaderLabel(sub.guest), dep: nameOf(sub.dep), loader: loaderLabel(pack.loader), sub: sub.name })
              : undefined,
          modIds: [id],
          fix,
        });
      } else if (d.type === 'incompatible' && inPack.has(target)) {
        const pair = [id, target].sort().join('|');
        push({
          id: `conflict:${pair}`,
          level: 'error',
          kind: 'conflict',
          title: i18n.t('check.conflict.title', { a: nameOf(id), b: nameOf(target) }),
          detail: i18n.t('check.conflict.detail'),
          modIds: [id, target],
        });
      } else if (d.type === 'optional' && !inPack.has(target)) {
        push({ id: `optional:${id}:${target}`, level: 'info', kind: 'optional', title: i18n.t('check.optional.title', { mod: nameOf(id), dep: nameOf(target) }), modIds: [id], fix });
      }
    }
  }

  // 3) relations voted by the community between mods of the pack
  const resolvedPairs = new Set<string>();
  const pk = (a: string, b: string) => [a, b].sort().join('|');
  for (const c of community.pairs) {
    if (!inPack.has(c.modA) || !inPack.has(c.modB) || !isAccepted(c.up, c.down)) continue;
    const key = pk(c.modA, c.modB);
    resolvedPairs.add(key);
    const votes = i18n.t('check.community.votes', { pct: pct(c.up, c.down), count: c.up + c.down });
    const detail = [votes, c.note, c.sourceUrl].filter(Boolean).join(' · ');
    if (c.kind === 'incompatible')
      push({ id: `conflict:${key}`, level: 'error', kind: 'conflict', title: i18n.t('check.community.incompatible', { a: c.nameA, b: c.nameB }), detail, modIds: [c.modA, c.modB], claimId: c.id });
    else if (c.kind === 'redundant')
      push({ id: `overlap:${key}`, level: 'warn', kind: 'overlap', title: i18n.t('check.community.redundant', { a: c.nameA, b: c.nameB }), detail, modIds: [c.modA, c.modB], claimId: c.id });
    else if (c.kind === 'needs_patch')
      push({ id: `patch:${key}`, level: 'warn', kind: 'needs-patch', title: i18n.t('check.community.needsPatch', { a: c.nameA, b: c.nameB }), detail, modIds: [c.modA, c.modB], claimId: c.id });
    // complementary: only marks it as resolved (no warning)
  }

  // 4) possible overlap: same accepted capability, no voted relation for the pair
  const byTag = new Map<string, string[]>();
  for (const id of pack.modIds) {
    for (const s of community.modTags.get(id) ?? []) {
      if (community.tagById.get(s.tagId)?.kind !== 'capability' || !isAccepted(s.up, s.down)) continue;
      if (!byTag.has(s.tagId)) byTag.set(s.tagId, []);
      byTag.get(s.tagId)!.push(id);
    }
  }
  for (const [tagId, ids] of byTag) {
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const key = pk(ids[i], ids[j]);
        if (resolvedPairs.has(key)) continue;
        resolvedPairs.add(key); // one warning per pair, even if they share several capabilities
        const tag = community.tagById.get(tagId)!;
        push({
          id: `maybe:${key}`,
          level: 'warn',
          kind: 'possible-overlap',
          title: i18n.t('check.maybe.title', { a: nameOf(ids[i]), b: nameOf(ids[j]) }),
          detail: i18n.t('check.maybe.detail', { tag: tag.name }),
          modIds: [ids[i], ids[j]],
          pair: { a: ids[i], b: ids[j] },
        });
      }
  }

  const rank: Record<WarnLevel, number> = { error: 0, warn: 1, info: 2 };
  warnings.sort((a, b) => rank[a.level] - rank[b.level]);
  return { resolved, via, warnings };
}
