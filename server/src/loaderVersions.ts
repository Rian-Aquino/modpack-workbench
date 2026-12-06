import type { Loader, LoaderVersions } from '../../shared/mods.ts';

/**
 * Available versions of each loader for a Minecraft version, from the official sources:
 * Fabric/Quilt through each one's "meta", NeoForge/Forge through maven-metadata.xml.
 * 1 h cache per source.
 */

const USER_AGENT = 'modpack-workbench/0.2 (self-hosted)';
const TTL = 3600_000;
const cache = new Map<string, { at: number; value: Promise<unknown> }>();

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as Promise<T>;
  const value = load();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key)); // errors are not cached
  return value;
}

async function fetchText(url: string) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.text();
}

const mavenVersions = (url: string) => cached(url, async () => [...(await fetchText(url)).matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]));

/** Compares versions like 21.1.77 / 0.16.9 / 21.4.0-beta: number by number; no suffix (release) comes after a suffix. */
export function compareLoose(a: string, b: string) {
  const split = (v: string) => {
    const [main, ...rest] = v.split('-');
    return { nums: main.split('.').map((x) => Number(x) || 0), suffix: rest.join('-') };
  };
  const x = split(a);
  const y = split(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return d;
  }
  if (x.suffix === y.suffix) return 0;
  if (!x.suffix) return 1;
  if (!y.suffix) return -1;
  return x.suffix.localeCompare(y.suffix, undefined, { numeric: true });
}

/** Prefix of NeoForge versions for an MC: 1.21.1 → "21.1.", 1.21 → "21.0.", 26.1.2 → "26.1.2.", 26.3 → "26.3.0.". */
function neoforgePrefix(mc: string) {
  const p = mc.split('.');
  if (p[0] === '1') return `${p[1]}.${p[2] ?? '0'}.`;
  return `${p[0]}.${p[1] ?? '0'}.${p[2] ?? '0'}.`;
}

type Entry = { version: string; stable: boolean };

async function neoforge(mc: string): Promise<Entry[]> {
  // NeoForge for 1.20.1 still shipped under the name "forge" (1.20.1-47.1.x)
  if (mc === '1.20.1') {
    const all = await mavenVersions('https://maven.neoforged.net/releases/net/neoforged/forge/maven-metadata.xml');
    return all.filter((v) => v.startsWith('1.20.1-')).map((v) => ({ version: v.slice('1.20.1-'.length), stable: true }));
  }
  const prefix = neoforgePrefix(mc);
  const all = await mavenVersions('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml');
  return all.filter((v) => v.startsWith(prefix)).map((v) => ({ version: v, stable: !v.includes('-') }));
}

async function forge(mc: string): Promise<{ list: Entry[]; recommended: string | null }> {
  const [all, promos] = await Promise.all([
    mavenVersions('https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml'),
    cached('forge-promos', async () => JSON.parse(await fetchText('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')) as { promos: Record<string, string> }),
  ]);
  const list = all
    .filter((v) => v.startsWith(`${mc}-`))
    .map((v) => v.slice(mc.length + 1))
    // old versions repeat the MC at the end (e.g. 1.12.2-14.23.5.2859-1.12.2)
    .map((v) => v.replace(new RegExp(`-${mc.replace(/\./g, '\\.')}$`), ''))
    .map((version) => ({ version, stable: true }));
  return { list, recommended: promos.promos[`${mc}-recommended`] ?? promos.promos[`${mc}-latest`] ?? null };
}

async function meta(base: string, mc: string, stableOf: (l: { version: string; stable?: boolean }) => boolean): Promise<Entry[]> {
  const rows = await cached(`${base}|${mc}`, async () => {
    const res = await fetch(`${base}/${encodeURIComponent(mc)}`, { headers: { 'User-Agent': USER_AGENT } });
    if (res.status === 400 || res.status === 404) return [];
    if (!res.ok) throw new Error(`${new URL(base).host} answered ${res.status}`);
    return (await res.json()) as { loader: { version: string; stable?: boolean } }[];
  });
  return rows.map((r) => ({ version: r.loader.version, stable: stableOf(r.loader) }));
}

export async function loaderVersions(loader: Loader, mc: string): Promise<LoaderVersions> {
  let list: Entry[];
  let recommended: string | null = null;
  if (loader === 'neoforge') list = await neoforge(mc);
  else if (loader === 'forge') ({ list, recommended } = await forge(mc));
  else if (loader === 'fabric') {
    // Fabric's meta marks only the newest stable one as "stable": it becomes the default; the others without a suffix are releases too
    const flagged = await meta('https://meta.fabricmc.net/v2/versions/loader', mc, (l) => !!l.stable);
    recommended = flagged.find((e) => e.stable)?.version ?? null;
    list = flagged.map((e) => ({ version: e.version, stable: e.stable || !e.version.includes('-') }));
  } else list = await meta('https://meta.quiltmc.org/v3/versions/loader', mc, (l) => !l.version.includes('-'));

  const versions = [...new Map(list.map((e) => [e.version, e])).values()].sort((a, b) => compareLoose(b.version, a.version));
  if (!recommended || !versions.some((v) => v.version === recommended)) recommended = versions.find((v) => v.stable)?.version ?? versions[0]?.version ?? null;
  return { versions, recommended };
}
