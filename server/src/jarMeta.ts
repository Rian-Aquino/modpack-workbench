import JSZip from 'jszip';
import type { JarMeta } from '../../shared/ownMods.ts';

/**
 * ID, name and version of a mod, read from inside the .jar: META-INF/neoforge.mods.toml or mods.toml (NeoForge and
 * Forge), fabric.mod.json or quilt.mod.json. Workbench Sync does the same reading on the instance side
 * (JarMeta.java). Nothing here is required: a .jar without metadata becomes a custom mod named after the file.
 */
export async function readJarMeta(data: Uint8Array): Promise<JarMeta | undefined> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    return undefined;
  }
  const text = async (name: string) => {
    const f = zip.file(name);
    return f ? f.async('string') : undefined;
  };
  const manifestVersion = async () => (await text('META-INF/MANIFEST.MF'))?.match(/^Implementation-Version:\s*(.+)$/m)?.[1]?.trim() ?? '';

  for (const name of ['META-INF/neoforge.mods.toml', 'META-INF/mods.toml']) {
    const toml = await text(name);
    if (!toml) continue;
    const m = tomlFirstMod(toml);
    if (!m.id) continue;
    let version = m.version;
    if (!version || version.includes('${')) version = await manifestVersion();
    return clean({ id: m.id, name: m.name, version });
  }
  for (const name of ['fabric.mod.json', 'quilt.mod.json']) {
    const raw = await text(name);
    if (!raw) continue;
    try {
      const j = JSON.parse(raw);
      const q = j.quilt_loader;
      const id = q?.id ?? j.id;
      if (typeof id !== 'string') continue;
      return clean({ id, name: q?.metadata?.name ?? j.name ?? '', version: q?.version ?? j.version ?? '' });
    } catch {
      continue;
    }
  }
  return undefined;
}

/** modId, displayName and version of the first [[mods]] section (just enough TOML for that). */
export function tomlFirstMod(toml: string) {
  const out = { id: '', name: '', version: '' };
  let inMods = false;
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.replace(/^\s+/, '');
    if (line.startsWith('[')) {
      if (inMods) break;
      inMods = /^\[\[\s*mods\s*\]\]/.test(line);
      continue;
    }
    if (!inMods) continue;
    const m = line.match(/^(modId|displayName|version)\s*=\s*(?:"([^"]*)"|'([^']*)')/);
    if (!m) continue;
    const v = m[2] ?? m[3] ?? '';
    if (m[1] === 'modId') out.id = v;
    else if (m[1] === 'displayName') out.name = v;
    else out.version = v;
  }
  return out;
}

const clean = (m: JarMeta): JarMeta => ({
  id: String(m.id).trim().slice(0, 100),
  name: String(m.name ?? '')
    .trim()
    .slice(0, 120),
  version: String(m.version ?? '').includes('${')
    ? ''
    : String(m.version ?? '')
        .trim()
        .slice(0, 100),
});
