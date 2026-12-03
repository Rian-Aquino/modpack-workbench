import { mrModId, type ModInfo, type ModVersion, type Pack } from './types';
import { isAccepted, PAIR_SHORT, pct, type CommunityTag, type ModTagScore, type PairClaim } from '../../shared/community';
import { pickVersion } from './versions';

export type WarnLevel = 'error' | 'warn' | 'info';
export type WarnKind = 'missing-dep' | 'conflict' | 'overlap' | 'possible-overlap' | 'needs-patch' | 'version' | 'unsynced' | 'optional';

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
  /** Versões para o loader do pack, por mod */
  versionsByMod: Map<string, ModVersion[]>;
  /** Mods cujas versões ainda estão sendo baixadas */
  pending: Set<string>;
  /** Dados da comunidade: tags, votos por mod e relações entre pares dentro do pack */
  community: { tagById: Map<string, CommunityTag>; modTags: Map<string, ModTagScore[]>; pairs: PairClaim[] };
}

export interface PackCheckResult {
  resolved: Map<string, ModVersion | null>;
  warnings: PackWarning[];
}

const LOADER_LABEL: Record<string, string> = { neoforge: 'NeoForge', fabric: 'Fabric', forge: 'Forge', quilt: 'Quilt' };
export const loaderLabel = (l: string) => LOADER_LABEL[l] ?? l;

export function checkPack({ pack, mods, versionsByMod, pending, community }: PackCheckInput): PackCheckResult {
  const inPack = new Set(pack.modIds);
  const resolved = new Map<string, ModVersion | null>();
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
      continue;
    }
    const versions = versionsByMod.get(id);
    if (!versions) {
      resolved.set(id, null);
      push({ id: `unsynced:${id}`, level: 'warn', kind: 'unsynced', title: `${nameOf(id)}: não deu para baixar as versões`, detail: 'O Modrinth pode estar fora do ar. Tente de novo.', modIds: [id] });
      continue;
    }
    const v = pickVersion(versions, pack.mcVersion, pack.loader, pack.pinned[id]);
    resolved.set(id, v);
    if (!v) {
      const mcs = [...new Set(versions.flatMap((x) => x.gameVersions))].slice(0, 6).join(', ') || 'nenhuma';
      push({
        id: `version:${id}`,
        level: 'error',
        kind: 'version',
        title: `${nameOf(id)} não tem versão para ${pack.mcVersion} / ${loaderLabel(pack.loader)}`,
        detail: `Versões do MC com ${loaderLabel(pack.loader)}: ${mcs}.`,
        modIds: [id],
      });
    }
  }

  // projetos embutidos (jar-in-jar) por algum mod do pack
  const embedded = new Set<string>();
  for (const v of resolved.values()) v?.deps.forEach((d) => d.type === 'embedded' && d.projectId && embedded.add(mrModId(d.projectId)));

  // 2) dependências e incompatibilidades declaradas no Modrinth
  for (const [id, v] of resolved) {
    if (!v) continue;
    for (const d of v.deps) {
      if (!d.projectId) continue;
      const target = mrModId(d.projectId);
      if (target === id) continue;
      const fix = { modId: target, label: `Adicionar ${nameOf(target)}` };
      if (d.type === 'required' && !inPack.has(target) && !embedded.has(target)) {
        push({ id: `missing:${id}:${target}`, level: 'error', kind: 'missing-dep', title: `${nameOf(id)} exige ${nameOf(target)}`, modIds: [id], fix });
      } else if (d.type === 'incompatible' && inPack.has(target)) {
        const pair = [id, target].sort().join('|');
        push({ id: `conflict:${pair}`, level: 'error', kind: 'conflict', title: `${nameOf(id)} é incompatível com ${nameOf(target)}`, detail: 'Declarado pelo autor no Modrinth.', modIds: [id, target] });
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
    if (c.kind === 'incompatible') push({ id: `conflict:${key}`, level: 'error', kind: 'conflict', title: `${c.nameA} e ${c.nameB} são incompatíveis`, detail, modIds: [c.modA, c.modB], claimId: c.id });
    else if (c.kind === 'redundant') push({ id: `overlap:${key}`, level: 'warn', kind: 'overlap', title: `${c.nameA} e ${c.nameB} são ${PAIR_SHORT[c.kind]}`, detail, modIds: [c.modA, c.modB], claimId: c.id });
    else if (c.kind === 'needs_patch') push({ id: `patch:${key}`, level: 'warn', kind: 'needs-patch', title: `${c.nameA} e ${c.nameB} precisam de patch para funcionar juntos`, detail, modIds: [c.modA, c.modB], claimId: c.id });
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
  return { resolved, warnings };
}
