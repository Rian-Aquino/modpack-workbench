import { loaderMatches, type Loader, type ModInfo, type ModVersion } from './types';

export { loaderMatches };

const RELEASE_RE = /^\d+(\.\d+)+$/;
export const isRelease = (v: string) => RELEASE_RE.test(v);

/** Compares MC versions ("1.21.1", "26.1", ...). Snapshots/pre-releases come after releases. */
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

const TYPE_RANK = { release: 0, beta: 1, alpha: 2 } as const;

/** Picks the best version of a mod for the (MC, loader) pair: release > beta > alpha, then the newest. */
export function pickVersion(versions: ModVersion[], mc: string, loader: Loader, pinnedId?: string): ModVersion | null {
  if (pinnedId) {
    const p = versions.find((v) => v.id === pinnedId);
    if (p) return p;
  }
  const ok = versions.filter((v) => v.gameVersions.includes(mc) && loaderMatches(v.loaders, loader));
  ok.sort((a, b) => TYPE_RANK[a.versionType] - TYPE_RANK[b.versionType] || b.datePublished.localeCompare(a.datePublished));
  return ok[0] ?? null;
}

/** Does the mod support (MC, loader)? Uses versions if there are any; otherwise the project metadata (approximate). */
export function supports(mod: ModInfo, versions: ModVersion[] | undefined, mc: string, loader: Loader): boolean | null {
  if (versions?.length) return versions.some((v) => v.gameVersions.includes(mc) && loaderMatches(v.loaders, loader));
  if (!mod.gameVersions.length || !mod.loaders.length) return null;
  return mod.gameVersions.includes(mc) && loaderMatches(mod.loaders, loader);
}
