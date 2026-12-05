/**
 * Modo desenvolvedor do Workbench Sync: a instância de quem monta o pack manda a lista de .jar da pasta mods/
 * e o servidor transforma isso no rascunho do pack (identificando cada .jar no Modrinth e no CurseForge).
 * O rascunho não vira versão sozinho: a versão continua sendo publicada pelo site.
 *
 * Fase 2: a instância manda também os configs (pastas em FILE_ROOTS). O envio é em três passos: a prévia diz o
 * que muda e quais arquivos o servidor ainda não tem (`missingBlobs`); a instância manda esses arquivos em
 * POST /api/dev/blobs; e o envio com `apply` grava o rascunho.
 *
 * Fase 3: .jar que nenhuma plataforma conhece viram mods próprios (o .jar vai para o servidor por
 * PUT /api/dev/blobs/<sha512>), e vários editores mandam mudanças para o mesmo pack. O servidor guarda o que a
 * instância de cada editor mandou por último (a "base") e aplica só o que a instância mudou desde então: o que outro
 * editor fez no rascunho fica. Quando os dois mexeram na mesma coisa, a janela mostra o conflito e quem envia
 * escolhe (`keepDraft`).
 */

import type { FilesDiff, PackFile } from './packFiles.ts';
import type { JarMeta } from './ownMods.ts';

/** Arquivo do kit de desenvolvedor, dentro da pasta da instância (fora de config/, que um dia vai ser sincronizada) */
export const DEV_CONFIG_PATH = '.workbench_sync/dev.json';

export interface DevConfig {
  /** Para onde a instância manda a lista de mods */
  pushUrl: string;
  /** Chave de desenvolvedor (vai no cabeçalho Authorization) */
  key: string;
  /** Nome do pack, para mostrar na janela */
  pack: string;
}

export interface DevJar {
  name: string;
  size: number;
  sha1: string;
  sha512: string;
  /** Impressão digital do CurseForge (murmur2 sem espaços em branco), sem sinal */
  fingerprint: number;
  /** ID, nome e versão lidos de dentro do .jar (usados nos mods próprios) */
  meta?: JarMeta;
}

export interface DevPushRequest {
  /** false = só mostra o que mudaria; true = grava no rascunho */
  apply: boolean;
  /** Versão publicada que a instância tem instalada (vazio se nenhuma) */
  baseVersionId: string;
  mc: string;
  loader: string;
  loaderVersion: string;
  jars: DevJar[];
  /** Configs da instância (mods antigos não mandam: aí os arquivos do rascunho ficam como estão) */
  files?: PackFile[];
  /** Conflitos em que quem envia prefere o que está no rascunho (chaves de `DevConflict.key`) */
  keepDraft?: string[];
}

/** Uma coisa que a instância e outro editor mudaram de jeitos diferentes. */
export interface DevConflict {
  /** `mod:<id>`, `file:<caminho>`, `mc` ou `loaderVersion` */
  key: string;
  name: string;
  /** Como está no rascunho e como está na instância ("" = não tem) */
  draft: string;
  instance: string;
}

export interface DevPushResult {
  pack: { name: string; url: string };
  applied: boolean;
  /** Há alguma diferença entre a instância e o rascunho? */
  changed: boolean;
  added: { modId: string; name: string; version: string; source: 'modrinth' | 'curseforge' | 'own' }[];
  removed: { modId: string; name: string; version: string }[];
  updated: { modId: string; name: string; from: string; to: string }[];
  /** [rascunho, instância] quando mudou */
  mc?: [string, string];
  loaderVersion?: [string, string];
  /** .jar que nenhuma plataforma conhece (viram mods próprios) */
  unidentified: string[];
  /** Mudaram na instância e no rascunho de jeitos diferentes; sem escolha, vale a instância */
  conflicts: DevConflict[];
  /** Outros editores que mexeram no rascunho desde o último envio desta instância */
  others: string[];
  /** Avisos para mostrar antes de enviar */
  warnings: string[];
  /** Configs que mudam no rascunho (caminhos) */
  files: FilesDiff;
  /** sha512 dos configs e dos mods próprios que o servidor ainda não tem (a instância manda antes do `apply`) */
  missingBlobs: string[];
  /** Quantos arquivos da instância ficaram de fora pela lista de ignorados do pack */
  ignoredFiles: number;
}
