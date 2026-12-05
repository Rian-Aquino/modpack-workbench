import { depModId, loaderMatches, type ModInfo, type ModVersion, type Pack } from './types';
import { isAccepted, PAIR_SHORT, pct, type CommunityTag, type ModTagScore, type PairClaim } from '../../shared/community';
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
  /** Mod a adicionar para resolver */
  fix?: { modId: string; label: string };
  /** Par de mods sem relação votada ainda — a tela oferece "são redundantes / complementares" */
  pair?: { a: string; b: string };
  /** Relação existente da comunidade (para votar nela) */
  claimId?: string;
}

export interface PackCheckInput {
  pack: Pack;
  /** Dados dos mods do pack e das dependências deles (para os nomes) */
  mods: Map<string, ModInfo>;
  /** Versões por mod: do loader do pack e dos loaders que uma ponte (ex.: Sinytra Connector) pode carregar */
  versionsByMod: Map<string, ModVersion[]>;
  /** Versões exatas exigidas por mods do pack (ver `exactRequirements`), pelo ID */
  exactVersions: Map<string, ModVersion>;
  /** Mods cujas versões ainda estão sendo baixadas */
  pending: Set<string>;
  /** Dados da comunidade: tags, votos por mod e relações entre pares dentro do pack */
  community: { tagById: Map<string, CommunityTag>; modTags: Map<string, ModTagScore[]>; pairs: PairClaim[] };
}

export interface PackCheckResult {
  resolved: Map<string, ModVersion | null>;
  /** Como cada versão foi parar no pack (nativa, exigida por uma camada de tradução, via ponte de loader...) */
  via: Map<string, Via>;
  warnings: PackWarning[];
}

/**
 * - native: versão do loader e MC do pack
 * - exact: versão exata exigida por outro mod do pack (ex.: Roxy exige a voxy para Fabric 1.21.11)
 * - bridge: versão de outro loader, carregada por uma ponte no pack (ex.: mod Fabric via Sinytra Connector)
 * - foreign: fixada à mão fora do MC/loader do pack, sem camada conhecida
 */
export type Via = { kind: 'native' } | { kind: 'exact'; by: string } | { kind: 'bridge'; bridge: string } | { kind: 'foreign' };

const LOADER_LABEL: Record<string, string> = { neoforge: 'NeoForge', fabric: 'Fabric', forge: 'Forge', quilt: 'Quilt' };
export const loaderLabel = (l: string) => LOADER_LABEL[l] ?? l;

/** "Fabric · 1.21.11" — loader e MC de uma versão (para versões de fora do pack). */
export const versionTarget = (v: ModVersion) => `${v.loaders.map(loaderLabel).join('/')} · ${v.gameVersions.slice(0, 2).join(', ')}${v.gameVersions.length > 2 ? '…' : ''}`;

const isNative = (v: ModVersion, pack: Pack) => loaderMatches(v.loaders, pack.loader) && v.gameVersions.includes(pack.mcVersion);

/**
 * Versões exatas que mods nativos do pack exigem de outros mods do pack (dependência obrigatória com
 * ID de versão no Modrinth). Quem tem a versão fixada à mão não entra (o dono decidiu).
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
 * Versão de cada mod: fixada à mão > exata exigida por outro mod > nativa (MC + loader do pack) >
 * de outro loader carregado por uma ponte do pack.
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

  // 1) versão escolhida para cada mod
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
        title: `${nameOf(id)}: não deu para baixar as versões`,
        detail: 'A plataforma do mod (Modrinth ou CurseForge) pode estar fora do ar. Tente de novo.',
        modIds: [id],
      });
      continue;
    }
    const v = resolved.get(id);
    if (!v) {
      const native = (versions ?? []).filter((x) => loaderMatches(x.loaders, pack.loader));
      const mcs = [...new Set(native.flatMap((x) => x.gameVersions))].slice(0, 6).join(', ') || 'nenhuma';
      // mod de outro loader que uma ponte (ex.: Sinytra Connector) faria rodar
      const bridge = possibleBridges(pack.loader).find(
        (b) => !inPack.has(b.modId) && (versions ?? []).some((x) => x.gameVersions.includes(pack.mcVersion) && b.guests.some((g) => loaderMatches(x.loaders, g))),
      );
      push({
        id: `version:${id}`,
        level: 'error',
        kind: 'version',
        title: `${nameOf(id)} não tem versão para ${pack.mcVersion} / ${loaderLabel(pack.loader)}`,
        detail: bridge
          ? `Tem versão para ${bridge.guests.map(loaderLabel).join('/')} ${pack.mcVersion}: com o ${bridge.name} no pack, ele roda no ${loaderLabel(pack.loader)}.`
          : `Versões do MC com ${loaderLabel(pack.loader)}: ${mcs}.`,
        modIds: [id],
        fix: bridge ? { modId: bridge.modId, label: `Adicionar ${bridge.name}` } : undefined,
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
        title: `${nameOf(r.by)} exige outra versão de ${nameOf(id)}`,
        detail: `Você fixou ${v.versionNumber}. Volte para "auto" para usar a versão que ${nameOf(r.by)} pede.`,
        modIds: [id, r.by],
      });
    else if (how?.kind === 'foreign')
      push({
        id: `foreign:${id}`,
        level: 'warn',
        kind: 'foreign',
        title: `${nameOf(id)}: versão de fora do pack (${versionTarget(v)})`,
        detail: `Fixada à mão. Só funciona se algum mod do pack fizer ela rodar no ${loaderLabel(pack.loader)} ${pack.mcVersion} (uma camada de tradução).`,
        modIds: [id],
      });
  }

  // projetos embutidos (jar-in-jar) por algum mod do pack
  const embedded = new Set<string>();
  for (const v of resolved.values()) v?.deps.forEach((d) => d.type === 'embedded' && depModId(d) && embedded.add(depModId(d)!));

  // 2) dependências e incompatibilidades declaradas pelos autores
  for (const [id, v] of resolved) {
    if (!v) continue;
    // mod traduzido (de outro loader): algumas dependências são atendidas por outro mod no loader do pack
    const guest = !loaderMatches(v.loaders, pack.loader);
    for (const d of v.deps) {
      if (!depModId(d)) continue;
      let target = depModId(d)!;
      if (target === id) continue;
      const sub = guest ? GUEST_SUBSTITUTES.find((s) => s.dep === target && s.hosts.includes(pack.loader) && v.loaders.includes(s.guest)) : undefined;
      if (sub && !inPack.has(target)) target = sub.by;
      const fix = { modId: target, label: `Adicionar ${sub && target === sub.by ? sub.name : nameOf(target)}` };
      if (d.type === 'required' && !inPack.has(target) && !embedded.has(target)) {
        push({
          id: `missing:${id}:${target}`,
          level: 'error',
          kind: 'missing-dep',
          title: `${nameOf(id)} exige ${sub && target === sub.by ? sub.name : nameOf(target)}`,
          detail:
            sub && target === sub.by ? `${nameOf(id)} é um mod ${loaderLabel(sub.guest)} e pede o ${nameOf(sub.dep)}; no ${loaderLabel(pack.loader)} quem faz esse papel é o ${sub.name}.` : undefined,
          modIds: [id],
          fix,
        });
      } else if (d.type === 'incompatible' && inPack.has(target)) {
        const pair = [id, target].sort().join('|');
        push({ id: `conflict:${pair}`, level: 'error', kind: 'conflict', title: `${nameOf(id)} é incompatível com ${nameOf(target)}`, detail: 'Declarado pelo autor do mod.', modIds: [id, target] });
      } else if (d.type === 'optional' && !inPack.has(target)) {
        push({ id: `optional:${id}:${target}`, level: 'info', kind: 'optional', title: `${nameOf(id)} tem integração opcional com ${nameOf(target)}`, modIds: [id], fix });
      }
    }
  }

  // 3) relações votadas pela comunidade entre mods do pack
  const resolvedPairs = new Set<string>();
  const pk = (a: string, b: string) => [a, b].sort().join('|');
  for (const c of community.pairs) {
    if (!inPack.has(c.modA) || !inPack.has(c.modB) || !isAccepted(c.up, c.down)) continue;
    const key = pk(c.modA, c.modB);
    resolvedPairs.add(key);
    const votes = `comunidade: ${pct(c.up, c.down)} de ${c.up + c.down} voto(s)`;
    const detail = [votes, c.note, c.sourceUrl].filter(Boolean).join(' · ');
    if (c.kind === 'incompatible')
      push({ id: `conflict:${key}`, level: 'error', kind: 'conflict', title: `${c.nameA} e ${c.nameB} são incompatíveis`, detail, modIds: [c.modA, c.modB], claimId: c.id });
    else if (c.kind === 'redundant')
      push({ id: `overlap:${key}`, level: 'warn', kind: 'overlap', title: `${c.nameA} e ${c.nameB} são ${PAIR_SHORT[c.kind]}`, detail, modIds: [c.modA, c.modB], claimId: c.id });
    else if (c.kind === 'needs_patch')
      push({ id: `patch:${key}`, level: 'warn', kind: 'needs-patch', title: `${c.nameA} e ${c.nameB} precisam de patch para funcionar juntos`, detail, modIds: [c.modA, c.modB], claimId: c.id });
    // complementares: só marca como resolvido (sem aviso)
  }

  // 4) possível sobreposição: mesma capacidade aceita, sem relação votada para o par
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
        resolvedPairs.add(key); // um aviso por par, mesmo se dividirem várias capacidades
        const tag = community.tagById.get(tagId)!;
        push({
          id: `maybe:${key}`,
          level: 'warn',
          kind: 'possible-overlap',
          title: `Possível sobreposição: ${nameOf(ids[i])} e ${nameOf(ids[j])}`,
          detail: `Ambos têm a capacidade “${tag.name}”. Ninguém votou ainda se eles são redundantes ou complementares.`,
          modIds: [ids[i], ids[j]],
          pair: { a: ids[i], b: ids[j] },
        });
      }
  }

  const rank: Record<WarnLevel, number> = { error: 0, warn: 1, info: 2 };
  warnings.sort((a, b) => rank[a.level] - rank[b.level]);
  return { resolved, via, warnings };
}
