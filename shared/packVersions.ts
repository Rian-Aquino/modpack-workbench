/** Versões publicadas de um modpack: retratos imutáveis da lista de mods, servidos aos launchers. */

import type { Loader, VersionFile } from './mods.ts';
import { diffFiles, filesDiffSize, type FilesDiff, type PackFile } from './packFiles.ts';
import { sameInstanceSettings, type InstanceSettings } from './instance.ts';
import type { OwnDelivery } from './ownMods.ts';

export type VersionChannel = 'stable' | 'test';
export const CHANNELS: VersionChannel[] = ['stable', 'test'];
export const CHANNEL_LABEL: Record<VersionChannel, string> = { stable: 'Estável', test: 'Teste' };

/** Um mod dentro de uma versão publicada, com tudo o que o launcher precisa para baixá-lo. */
export interface PackVersionMod {
  modId: string;
  projectId: string;
  slug: string;
  name: string;
  versionId: string;
  versionNumber: string;
  /** Onde vai: cliente, servidor ou os dois (sem informação da plataforma = os dois) */
  side: 'client' | 'server' | 'both';
  /**
   * Mods do CurseForge guardam só o nome do arquivo e o sha1 (`url` vazio, `size` 0): os termos da API não deixam
   * guardar o resto. O servidor preenche `url`, `size` e, quando o autor não permite download por outros apps,
   * `manualUrl` (com `url` vazio) na hora de montar o manifesto.
   */
  file: { url: string; filename: string; size: number; sha1: string; sha512?: string; manualUrl?: string };
  /**
   * Mod próprio (fora das plataformas) e como chega ao jogador. `versionId` é o sha512 do .jar. Nos que vão pelo
   * servidor, `file.url` fica vazio e o link é montado com o manifesto.
   */
  own?: OwnDelivery;
  /** ID do mod lido do .jar (mods próprios) */
  ownKey?: string;
}

/** O arquivo dá para entregar pelo Workbench Sync? (link direto ou página para baixar à mão, e um hash para conferir) */
export const deliverableFile = (f?: VersionFile | null): f is VersionFile => !!f && !!(f.url || f.manualUrl) && !!(f.sha512 || f.sha1);

export interface PackVersion {
  id: string;
  packId: string;
  /** Número escolhido pelo dev (ex.: 1.4.0), único dentro do pack */
  number: string;
  channel: VersionChannel;
  /** Notas escritas pelo dev; a lista de mudanças é calculada comparando com a versão anterior */
  notes: string;
  /** Nome do pack no momento da publicação */
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion: string;
  mods: PackVersionMod[];
  /** Configs e arquivos extras (versões antigas: vazio) */
  files: PackFile[];
  /** Recomendações para a instância (memória, argumentos Java) */
  instance: InstanceSettings;
  createdAt: number;
}

export interface PublishRequest {
  number: string;
  channel: VersionChannel;
  notes: string;
  /** modId -> versionId escolhido para cada mod do pack */
  versions: Record<string, string>;
}

export const MAX_NOTES = 5000;
export const MAX_NUMBER = 40;

/** O que basta para comparar duas versões (uma publicada, ou o rascunho atual do pack). */
export interface VersionSnapshot {
  mcVersion: string;
  loader: string;
  loaderVersion: string;
  mods: { modId: string; name: string; versionId: string; versionNumber: string }[];
  files: PackFile[];
  instance: InstanceSettings;
}

export interface VersionDiff {
  added: { modId: string; name: string; versionNumber: string }[];
  removed: { modId: string; name: string; versionNumber: string }[];
  updated: { modId: string; name: string; from: string; to: string }[];
  /** [antes, depois] quando mudou */
  mc?: [string, string];
  loader?: [string, string];
  loaderVersion?: [string, string];
  /** Configs e arquivos extras (só quando algum mudou) */
  files?: FilesDiff;
  /** [antes, depois] das recomendações para a instância, quando mudaram */
  instance?: [InstanceSettings, InstanceSettings];
}

export function diffVersions(prev: VersionSnapshot | null, cur: VersionSnapshot): VersionDiff {
  const before = new Map((prev?.mods ?? []).map((m) => [m.modId, m]));
  const after = new Map(cur.mods.map((m) => [m.modId, m]));
  const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
  const d: VersionDiff = {
    added: cur.mods
      .filter((m) => !before.has(m.modId))
      .map(({ modId, name, versionNumber }) => ({ modId, name, versionNumber }))
      .sort(byName),
    removed: [...before.values()]
      .filter((m) => !after.has(m.modId))
      .map(({ modId, name, versionNumber }) => ({ modId, name, versionNumber }))
      .sort(byName),
    updated: cur.mods
      .filter((m) => before.has(m.modId) && before.get(m.modId)!.versionId !== m.versionId)
      .map((m) => ({ modId: m.modId, name: m.name, from: before.get(m.modId)!.versionNumber, to: m.versionNumber }))
      .sort(byName),
  };
  const files = diffFiles(prev?.files ?? [], cur.files);
  if (filesDiffSize(files)) d.files = files;
  if (prev && !sameInstanceSettings(prev.instance, cur.instance)) d.instance = [prev.instance ?? {}, cur.instance ?? {}];
  if (prev) {
    if (prev.mcVersion !== cur.mcVersion) d.mc = [prev.mcVersion, cur.mcVersion];
    if (prev.loader !== cur.loader) d.loader = [prev.loader, cur.loader];
    if (prev.loaderVersion !== cur.loaderVersion) d.loaderVersion = [prev.loaderVersion, cur.loaderVersion];
  }
  return d;
}

export const diffSize = (d: VersionDiff) =>
  d.added.length + d.removed.length + d.updated.length + (d.mc ? 1 : 0) + (d.loader ? 1 : 0) + (d.loaderVersion ? 1 : 0) + filesDiffSize(d.files) + (d.instance ? 1 : 0);

export type Bump = 'patch' | 'minor' | 'major';
export const BUMP_LABEL: Record<Bump, string> = { patch: 'Correção', minor: 'Novidade', major: 'Grande mudança' };

/** Próximo número a partir do último (1.2.3 → 1.2.4 / 1.3.0 / 2.0.0). Sem versão anterior: 1.0.0. */
export function suggestNumber(last: string | undefined, bump: Bump): string {
  if (!last) return '1.0.0';
  const m = last.match(/^v?(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return '';
  const [maj, min, pat] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (bump === 'major') return `${maj + 1}.0.0`;
  if (bump === 'minor') return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}

/** Sugere o tipo de mudança: mods saíram ou MC/loader mudou → grande; mods novos → novidade; senão correção. */
export function suggestBump(d: VersionDiff): Bump {
  if (d.mc || d.loader || d.removed.length) return 'major';
  if (d.added.length) return 'minor';
  return 'patch';
}
