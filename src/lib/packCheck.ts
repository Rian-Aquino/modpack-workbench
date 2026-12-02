import { mrModId } from './db';
import type { FeatureTag, Mod, ModVersion, Pack, ProjectRef, UserRelation } from './types';
import { pickVersion } from './versions';

export type WarnLevel = 'error' | 'warn' | 'info';
export type WarnKind = 'missing-dep' | 'conflict' | 'overlap' | 'version' | 'unsynced' | 'no-data' | 'optional';

export interface PackWarning {
  id: string;
  level: WarnLevel;
  kind: WarnKind;
  title: string;
  detail?: string;
  modIds: string[];
  /** Mod a adicionar para resolver (ID local se já está no catálogo; senão projectId do Modrinth) */
  fix?: { modId?: string; projectId?: string; label: string };
}

export interface PackCheckInput {
  pack: Pack;
  mods: Map<string, Mod>;
  versionsByMod: Map<string, ModVersion[]>;
  tags: FeatureTag[];
  relations: UserRelation[];
  refs: Map<string, ProjectRef>;
}

export interface PackCheckResult {
  resolved: Map<string, ModVersion | null>;
  warnings: PackWarning[];
}

const LOADER_LABEL: Record<string, string> = { neoforge: 'NeoForge', fabric: 'Fabric', forge: 'Forge', quilt: 'Quilt' };
export const loaderLabel = (l: string) => LOADER_LABEL[l] ?? l;

export function checkPack({ pack, mods, versionsByMod, tags, relations, refs }: PackCheckInput): PackCheckResult {
  const inPack = new Set(pack.modIds);
  const resolved = new Map<string, ModVersion | null>();
  const warnings: PackWarning[] = [];
  const seen = new Set<string>();
  const push = (w: PackWarning) => {
    if (seen.has(w.id)) return;
    seen.add(w.id);
    warnings.push(w);
  };
  const nameOf = (modId: string) => mods.get(modId)?.name ?? refs.get(modId.replace(/^mr-/, ''))?.title ?? modId;

  // 1) versão escolhida para cada mod
  for (const id of pack.modIds) {
    const mod = mods.get(id);
    if (!mod) continue;
    const versions = versionsByMod.get(id) ?? [];
    if (mod.source !== 'modrinth') {
      resolved.set(id, null);
      const knownCompat = mod.gameVersions.length && mod.loaders.length;
      if (knownCompat && (!mod.gameVersions.includes(pack.mcVersion) || !mod.loaders.includes(pack.loader))) {
        push({ id: `version:${id}`, level: 'error', kind: 'version', title: `${mod.name} não indica suporte a ${pack.mcVersion} / ${loaderLabel(pack.loader)}`, modIds: [id] });
      } else if (!knownCompat) {
        push({ id: `no-data:${id}`, level: 'info', kind: 'no-data', title: `${mod.name}: sem dados de versão/dependências`, detail: 'Mod do CurseForge ou manual — confira a compatibilidade na página do mod.', modIds: [id] });
      }
      continue;
    }
    if (!mod.versionsSyncedAt) {
      resolved.set(id, null);
      push({ id: `unsynced:${id}`, level: 'warn', kind: 'unsynced', title: `${mod.name}: versões ainda não baixadas`, detail: 'Sincronize para verificar versão e dependências.', modIds: [id] });
      continue;
    }
    const v = pickVersion(versions, pack.mcVersion, pack.loader, pack.pinned[id]);
    resolved.set(id, v);
    if (!v) {
      const loaders = [...new Set(versions.flatMap((x) => x.loaders))].map(loaderLabel).join(', ') || '—';
      const sameLoader = versions.filter((x) => x.loaders.includes(pack.loader)).flatMap((x) => x.gameVersions);
      const latest = sameLoader.length ? [...new Set(sameLoader)].slice(0, 6).join(', ') : 'nenhuma';
      push({
        id: `version:${id}`,
        level: 'error',
        kind: 'version',
        title: `${mod.name} não tem versão para ${pack.mcVersion} / ${loaderLabel(pack.loader)}`,
        detail: `Loaders: ${loaders}. Versões do MC com ${loaderLabel(pack.loader)}: ${latest}.`,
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
    const mod = mods.get(id)!;
    for (const d of v.deps) {
      if (!d.projectId) continue;
      const target = mrModId(d.projectId);
      if (target === id) continue;
      const inCatalog = mods.has(target);
      const fix = inCatalog ? { modId: target, label: `Adicionar ${nameOf(target)}` } : { projectId: d.projectId, label: `Importar e adicionar ${nameOf(target)}` };
      if (d.type === 'required' && !inPack.has(target) && !embedded.has(target)) {
        push({ id: `missing:${id}:${target}`, level: 'error', kind: 'missing-dep', title: `${mod.name} exige ${nameOf(target)}`, detail: inCatalog ? 'Está no catálogo, mas não no pack.' : 'Não está no catálogo.', modIds: [id], fix });
      } else if (d.type === 'incompatible' && inPack.has(target)) {
        const pair = [id, target].sort().join('|');
        push({ id: `conflict:${pair}`, level: 'error', kind: 'conflict', title: `${mod.name} é incompatível com ${nameOf(target)}`, detail: 'Declarado pelo autor no Modrinth.', modIds: [id, target] });
      } else if (d.type === 'optional' && !inPack.has(target)) {
        push({ id: `optional:${id}:${target}`, level: 'info', kind: 'optional', title: `${mod.name} tem integração opcional com ${nameOf(target)}`, modIds: [id], fix });
      }
    }
  }

  // 3) relações definidas pelo usuário
  for (const r of relations) {
    if (!inPack.has(r.fromModId)) continue;
    const from = nameOf(r.fromModId);
    const to = nameOf(r.toModId);
    if (r.type === 'requires' && !inPack.has(r.toModId)) {
      push({ id: `missing:${r.fromModId}:${r.toModId}`, level: 'error', kind: 'missing-dep', title: `${from} exige ${to}`, detail: r.note || 'Relação definida por você.', modIds: [r.fromModId], fix: { modId: r.toModId, label: `Adicionar ${to}` } });
    } else if (r.type === 'conflicts' && inPack.has(r.toModId)) {
      const pair = [r.fromModId, r.toModId].sort().join('|');
      push({ id: `conflict:${pair}`, level: 'error', kind: 'conflict', title: `${from} conflita com ${to}`, detail: r.note || 'Relação definida por você.', modIds: [r.fromModId, r.toModId] });
    }
  }

  // 4) features duplicadas
  for (const tag of tags) {
    if (!tag.exclusive) continue;
    const ids = pack.modIds.filter((id) => mods.get(id)?.featureTags.includes(tag.id));
    if (ids.length >= 2) {
      push({
        id: `overlap:${tag.id}:${[...ids].sort().join(',')}`,
        level: 'warn',
        kind: 'overlap',
        title: `${ids.length} mods cobrem "${tag.name}"`,
        detail: ids.map(nameOf).join(', '),
        modIds: ids,
      });
    }
  }

  const rank: Record<WarnLevel, number> = { error: 0, warn: 1, info: 2 };
  warnings.sort((a, b) => rank[a.level] - rank[b.level]);
  return { resolved, warnings };
}
