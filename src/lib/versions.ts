import type { Loader, Mod, ModVersion } from './types';

const RELEASE_RE = /^\d+(\.\d+)+$/;
export const isRelease = (v: string) => RELEASE_RE.test(v);

/** Compara versões do MC ("1.21.1", "26.1", ...). Snapshots/pre-releases ficam depois das releases. */
export function compareMc(a: string, b: string): number {
  const ra = isRelease(a);
  const rb = isRelease(b);
  if (ra !== rb) return ra ? -1 : 1;
  const pa = a.split(/[.\-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : x));
  const pb = b.split(/[.\-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : x));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    return String(x).localeCompare(String(y));
  }
  return 0;
}
export const sortMcDesc = (vs: string[]) => [...vs].sort((a, b) => compareMc(b, a));

export function loaderMatches(versionLoaders: string[], loader: Loader | string) {
  if (versionLoaders.includes(loader)) return true;
  if (loader === 'quilt' && versionLoaders.includes('fabric')) return true;
  return false;
}

const TYPE_RANK = { release: 0, beta: 1, alpha: 2 } as const;

/** Escolhe a melhor versão de um mod para o par (MC, loader): release > beta > alpha, depois a mais nova. */
export function pickVersion(versions: ModVersion[], mc: string, loader: Loader, pinnedId?: string): ModVersion | null {
  if (pinnedId) {
    const p = versions.find((v) => v.id === pinnedId);
    if (p) return p;
  }
  const ok = versions.filter((v) => v.gameVersions.includes(mc) && loaderMatches(v.loaders, loader));
  ok.sort((a, b) => TYPE_RANK[a.versionType] - TYPE_RANK[b.versionType] || b.datePublished.localeCompare(a.datePublished));
  return ok[0] ?? null;
}

/** O mod suporta (MC, loader)? Usa versões se houver; senão os metadados do projeto (aproximado). */
export function supports(mod: Mod, versions: ModVersion[] | undefined, mc: string, loader: Loader): boolean | null {
  if (versions?.length) return versions.some((v) => v.gameVersions.includes(mc) && loaderMatches(v.loaders, loader));
  if (!mod.gameVersions.length || !mod.loaders.length) return null;
  return mod.gameVersions.includes(mc) && loaderMatches(mod.loaders, loader);
}

/** Para cada versão de MC (release), quantos dos mods informados são compatíveis com o loader. */
export function compatibilityTable(mods: Mod[], versionsByMod: Map<string, ModVersion[]>, loader: Loader) {
  const counts = new Map<string, number>();
  for (const m of mods) {
    const vs = versionsByMod.get(m.id);
    const set = new Set<string>();
    if (vs?.length) {
      for (const v of vs) if (loaderMatches(v.loaders, loader)) v.gameVersions.forEach((g) => set.add(g));
    } else if (loaderMatches(m.loaders, loader)) m.gameVersions.forEach((g) => set.add(g));
    for (const g of set) if (isRelease(g)) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || compareMc(b[0], a[0]));
}
