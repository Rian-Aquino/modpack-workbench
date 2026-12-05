/**
 * Arquivos extras do pack (configs e scripts), fora da pasta mods/. Vão com cada versão publicada e são guardados
 * pelo conteúdo (sha512) no servidor: o mesmo arquivo em várias versões ocupa espaço uma vez só.
 *
 * Na instância do jogador, o Workbench Sync só sobrescreve um arquivo quando o pack mudou aquele arquivo: o que o
 * jogador mexeu num config que o pack não mudou continua como está. Arquivo que sai do pack fica no disco.
 */

export interface PackFile {
  /** Caminho relativo à pasta da instância (ex.: config/jei/jei-client.ini) */
  path: string;
  sha512: string;
  size: number;
}

/** Pastas da instância que entram no pack (o Workbench Sync do modo desenvolvedor lê e envia estas) */
export const FILE_ROOTS = ['config', 'defaultconfigs', 'kubejs'] as const;

export const MAX_FILE_SIZE = 8 * 1024 * 1024;
export const MAX_FILES = 3000;
export const MAX_FILES_TOTAL = 100 * 1024 * 1024;
export const MAX_PATH = 300;

/**
 * Sempre fora do pack: a configuração do próprio Workbench Sync (cada instância tem o seu link), arquivos de
 * backup e temporários, e as pastas que o KubeJS gera sozinho. Termina em "/" = a pasta inteira.
 */
export const ALWAYS_IGNORED = ['config/workbench_sync.json', 'kubejs/exported/', 'kubejs/probe/', 'kubejs/.vscode/'];
const IGNORED_EXT = /\.(bak|old|tmp|temp|lock|log)$|~$/i;

const SHA512_RE = /^[0-9a-f]{128}$/;

/** Caminho aceito: relativo, dentro de uma das pastas do pack, sem "..", "\" nem caracteres de controle. */
export function validFilePath(p: unknown): p is string {
  if (typeof p !== 'string' || !p || p.length > MAX_PATH || /[\u0000-\u001f\\:*?"<>|]/.test(p)) return false;
  const parts = p.split('/');
  if (parts.length < 2 || parts.some((x) => !x || x === '.' || x === '..')) return false;
  return (FILE_ROOTS as readonly string[]).includes(parts[0]);
}

export const validSha512 = (h: unknown): h is string => typeof h === 'string' && SHA512_RE.test(h);

/** Combina com um padrão da lista de ignorados ("pasta/" = tudo dentro dela; senão, o arquivo exato). */
export const matchesIgnore = (path: string, pattern: string) => (pattern.endsWith('/') ? path.startsWith(pattern) : path === pattern);

/** O arquivo fica fora do pack (sempre, ou pela lista de ignorados do pack)? */
export function isIgnoredFile(path: string, ignored: readonly string[] = []) {
  return IGNORED_EXT.test(path) || ALWAYS_IGNORED.some((x) => matchesIgnore(path, x)) || ignored.some((x) => matchesIgnore(path, x));
}

/** Confere uma lista de arquivos (caminhos, hashes, tamanhos e limites). Devolve a mensagem do problema ou null. */
export function checkFileList(files: unknown): string | null {
  if (!Array.isArray(files)) return 'Lista de arquivos inválida.';
  if (files.length > MAX_FILES) return `Arquivos demais (máx. ${MAX_FILES}).`;
  let total = 0;
  const seen = new Set<string>();
  for (const f of files as PackFile[]) {
    if (!f || !validFilePath(f.path) || !validSha512(f.sha512) || !Number.isInteger(f.size) || f.size < 0) return `Arquivo inválido: ${String(f?.path ?? '?').slice(0, 80)}`;
    if (f.size > MAX_FILE_SIZE) return `${f.path} passa de ${MAX_FILE_SIZE / 1024 / 1024} MB.`;
    if (seen.has(f.path.toLowerCase())) return `Arquivo repetido: ${f.path}`;
    seen.add(f.path.toLowerCase());
    total += f.size;
  }
  if (total > MAX_FILES_TOTAL) return `Os arquivos passam de ${MAX_FILES_TOTAL / 1024 / 1024} MB no total.`;
  return null;
}

export const sortFiles = (files: PackFile[]) => [...files].sort((a, b) => a.path.localeCompare(b.path));

export interface FilesDiff {
  added: string[];
  changed: string[];
  removed: string[];
}

export function diffFiles(before: PackFile[], after: PackFile[]): FilesDiff {
  const prev = new Map(before.map((f) => [f.path, f.sha512]));
  const next = new Map(after.map((f) => [f.path, f.sha512]));
  const sort = (a: string[]) => a.sort((x, y) => x.localeCompare(y));
  return {
    added: sort(after.filter((f) => !prev.has(f.path)).map((f) => f.path)),
    changed: sort(after.filter((f) => prev.has(f.path) && prev.get(f.path) !== f.sha512).map((f) => f.path)),
    removed: sort(before.filter((f) => !next.has(f.path)).map((f) => f.path)),
  };
}

export const filesDiffSize = (d?: FilesDiff) => (d ? d.added.length + d.changed.length + d.removed.length : 0);
