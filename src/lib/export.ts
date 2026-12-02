import JSZip from 'jszip';
import type { Mod, ModVersion, Pack } from './types';
import { loaderLabel } from './packCheck';

export function download(filename: string, data: Blob | string, type = 'text/plain') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const safeName = (s: string) => s.replace(/[^\w.\- ]+/g, '').trim().replace(/\s+/g, '-') || 'modpack';

const LOADER_DEP_KEY: Record<string, string> = { neoforge: 'neoforge', fabric: 'fabric-loader', forge: 'forge', quilt: 'quilt-loader' };

const envOf = (s?: string) => (s === 'required' || s === 'optional' || s === 'unsupported' ? s : undefined);

/** Gera um .mrpack (formato do Modrinth, aceito por Prism, ATLauncher, Modrinth App...). */
export async function exportMrpack(pack: Pack, mods: Map<string, Mod>, resolved: Map<string, ModVersion | null>) {
  const files = [];
  const skipped: string[] = [];
  for (const id of pack.modIds) {
    const mod = mods.get(id);
    const v = resolved.get(id);
    const f = v?.files.find((x) => x.primary) ?? v?.files[0];
    if (!mod || !v || !f || !f.sha1 || !f.sha512) {
      skipped.push(mod?.name ?? id);
      continue;
    }
    const client = envOf(mod.clientSide);
    const server = envOf(mod.serverSide);
    files.push({
      path: `mods/${f.filename}`,
      hashes: { sha1: f.sha1, sha512: f.sha512 },
      ...(client && server ? { env: { client, server } } : {}),
      downloads: [f.url],
      fileSize: f.size,
    });
  }
  const index = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: '1.0.0',
    name: pack.name,
    summary: pack.notes || undefined,
    files,
    dependencies: {
      minecraft: pack.mcVersion,
      ...(pack.loaderVersion ? { [LOADER_DEP_KEY[pack.loader]]: pack.loaderVersion } : {}),
    },
  };
  const zip = new JSZip();
  zip.file('modrinth.index.json', JSON.stringify(index, null, 2));
  const blob = await zip.generateAsync({ type: 'blob' });
  download(`${safeName(pack.name)}-${pack.mcVersion}.mrpack`, blob);
  return { exported: files.length, skipped };
}

export function exportMarkdown(pack: Pack, mods: Map<string, Mod>, resolved: Map<string, ModVersion | null>) {
  const lines = [`# ${pack.name}`, '', `Minecraft ${pack.mcVersion} · ${loaderLabel(pack.loader)}${pack.loaderVersion ? ' ' + pack.loaderVersion : ''}`, ''];
  if (pack.notes) lines.push(pack.notes, '');
  lines.push(`| Mod | Versão | Link |`, `|---|---|---|`);
  for (const id of pack.modIds) {
    const m = mods.get(id);
    if (!m) continue;
    lines.push(`| ${m.name} | ${resolved.get(id)?.versionNumber ?? '—'} | ${m.url} |`);
  }
  download(`${safeName(pack.name)}.md`, lines.join('\n'), 'text/markdown');
}

export function exportCsv(pack: Pack, mods: Map<string, Mod>, resolved: Map<string, ModVersion | null>) {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const rows = [['nome', 'versao', 'arquivo', 'url', 'fonte'].join(',')];
  for (const id of pack.modIds) {
    const m = mods.get(id);
    if (!m) continue;
    const v = resolved.get(id);
    const f = v?.files.find((x) => x.primary) ?? v?.files[0];
    rows.push([m.name, v?.versionNumber ?? '', f?.filename ?? '', m.url, m.source].map(esc).join(','));
  }
  download(`${safeName(pack.name)}.csv`, rows.join('\n'), 'text/csv');
}
