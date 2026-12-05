/**
 * Manifesto lido pelo mod Workbench Sync (o mod que deixa a instância do launcher igual a uma versão
 * publicada do pack). O formato é nosso; mudanças incompatíveis sobem o `format`.
 */

import type { Loader } from './mods.ts';
import type { PackVersion, VersionChannel } from './packVersions.ts';
import type { InstanceSettings } from './instance.ts';

/**
 * 1: só arquivos com link direto e sha512 (Modrinth). 2: pode ter sha1 no lugar do sha512 e arquivos
 * com `url` vazio e `manual` (CurseForge). 3: configs e arquivos extras fora de mods/ (o mod só sobrescreve
 * um config quando o pack mudou aquele arquivo, e não apaga os que saem do pack). 4: arquivos `local`, sem
 * link nem página (mod próprio que cada jogador coloca à mão). O site manda o menor formato que dá, para mods
 * antigos continuarem lendo.
 */
export const SYNC_FORMAT = 4;
export const SYNC_MOD_ID = 'workbench_sync';
export const SYNC_CONFIG_PATH = `config/${SYNC_MOD_ID}.json`;

export interface SyncFile {
  /** Caminho relativo à pasta da instância (ex.: mods/sodium-0.6.jar) */
  path: string;
  /** Vazio quando o arquivo precisa ser baixado à mão (ver `manual`) */
  url: string;
  sha512?: string;
  sha1?: string;
  /** Página para o jogador baixar o arquivo (o autor não permite download por outros apps) */
  manual?: string;
  /** Sem link nem página: o jogador recebe o arquivo de quem monta o pack e coloca à mão (formato 4) */
  local?: true;
  size: number;
  /**
   * Lado do mod. O cliente instala tudo (mods só de servidor rodam no servidor interno do single player);
   * o servidor dedicado ignora os "client". Dependência obrigatória herda o lado de quem a exige.
   */
  side: 'client' | 'server' | 'both';
  /** Nome e versão do mod (para mostrar na janela) */
  name: string;
  version: string;
}

export interface SyncVersionInfo {
  id: string;
  number: string;
  channel: VersionChannel;
  notes: string;
  createdAt: number;
}

export interface SyncManifest {
  format: 1 | 2 | 3 | 4;
  pack: { name: string };
  version: SyncVersionInfo;
  /** Versões até esta (mais nova primeiro, no máx. 20) — o mod mostra as notas das que o jogador ainda não tem */
  history: SyncVersionInfo[];
  minecraft: string;
  loader: { type: Loader; version: string };
  files: SyncFile[];
  /** Recomendações para a instância (só quando o dev preencheu; mods antigos ignoram) */
  instance?: InstanceSettings;
}

const info = (v: PackVersion): SyncVersionInfo => ({ id: v.id, number: v.number, channel: v.channel, notes: v.notes, createdAt: v.createdAt });

/** @param fileUrl link de download de um arquivo guardado no servidor (configs e mods próprios), pelo hash */
export function toSyncManifest(v: PackVersion, history: PackVersion[], fileUrl: (sha512: string) => string): SyncManifest {
  const files: SyncFile[] = v.mods.map((m) => ({
    path: `mods/${m.file.filename}`,
    url: m.own === 'upload' && m.file.sha512 ? fileUrl(m.file.sha512) : m.own === 'local' ? '' : m.file.url,
    ...(m.file.sha512 ? { sha512: m.file.sha512 } : { sha1: m.file.sha1 }),
    ...(m.file.manualUrl && !m.file.url ? { manual: m.file.manualUrl } : {}),
    ...(m.own === 'local' ? { local: true as const } : {}),
    size: m.file.size,
    side: m.side,
    name: m.name,
    version: m.versionNumber,
  }));
  const extras: SyncFile[] = (v.files ?? []).map((f) => ({
    path: f.path,
    url: fileUrl(f.sha512),
    sha512: f.sha512,
    size: f.size,
    side: 'both',
    name: f.path,
    version: '',
  }));
  return {
    format: files.some((f) => f.local) ? 4 : extras.length ? 3 : files.every((f) => f.url && f.sha512) ? 1 : 2,
    pack: { name: v.name },
    version: info(v),
    history: history.slice(0, 20).map(info),
    minecraft: v.mcVersion,
    loader: { type: v.loader, version: v.loaderVersion },
    files: [...files, ...extras],
    ...(v.instance && Object.keys(v.instance).length ? { instance: v.instance } : {}),
  };
}
