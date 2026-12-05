/**
 * Mods próprios: .jar que não estão no Modrinth nem no CurseForge (o mod do próprio dev, um build local, um mod
 * tirado das plataformas). Ficam no rascunho do pack, fora do catálogo, e chegam ao jogador de três jeitos:
 * - upload: o .jar fica no servidor (pelo hash) e o Workbench Sync baixa do site;
 * - url: o dev informa um link (ex.: release do GitHub) e o Workbench Sync confere o hash ao baixar;
 * - local: o pack só lista o arquivo; cada jogador coloca o .jar à mão (o Workbench Sync procura em Downloads).
 */

import type { PackVersionMod } from './packVersions.ts';

export type OwnDelivery = 'upload' | 'url' | 'local';
export const OWN_DELIVERIES: OwnDelivery[] = ['upload', 'url', 'local'];
export const DELIVERY_LABEL: Record<OwnDelivery, string> = { upload: 'Pelo servidor', url: 'Link externo', local: 'O jogador coloca' };

export type OwnSide = 'client' | 'server' | 'both';

/** Metadados lidos de dentro do .jar (mods.toml, neoforge.mods.toml, fabric.mod.json, quilt.mod.json). */
export interface JarMeta {
  /** ID do mod (ex.: "create"); vazio se o .jar não diz */
  id: string;
  name: string;
  version: string;
}

export interface OwnMod {
  /** `own-<slug>`, único no pack */
  id: string;
  name: string;
  /** ID do mod lido do .jar: é por ele que um .jar novo é reconhecido como atualização deste mod */
  modKey: string;
  /** Versão lida do .jar (vazia quando o .jar não diz) */
  version: string;
  delivery: OwnDelivery;
  /** Link de download (só em `url`); precisa entregar exatamente este arquivo */
  url: string;
  side: OwnSide;
  file: { filename: string; size: number; sha1: string; sha512: string };
}

export const OWN_PREFIX = 'own-';
export const isOwnModId = (id: string) => id.startsWith(OWN_PREFIX);
export const MAX_OWN_JAR = 50 * 1024 * 1024;
export const MAX_OWN_MODS = 300;

/** Nome do arquivo sem a versão: "meumod-neoforge-1.2.3.jar" → "meumod-neoforge" (para reconhecer o mesmo mod em outra versão). */
export function fileStem(filename: string) {
  const base = filename.replace(/\.jar$/i, '');
  const cut = base.search(/[-_+ ]v?\d/);
  return (cut > 0 ? base.slice(0, cut) : base).toLowerCase();
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'mod';

/** ID novo para um mod próprio, sem repetir os que já existem no pack. */
export function newOwnModId(meta: JarMeta | undefined, filename: string, taken: Iterable<string>) {
  const used = new Set(taken);
  const base = OWN_PREFIX + slug(meta?.id || fileStem(filename));
  let id = base;
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
  return id;
}

/** O mod próprio do pack que este .jar atualiza (mesmo arquivo, mesmo ID de mod ou mesmo nome sem a versão). */
export function matchOwnMod(list: OwnMod[], jar: { name: string; sha512: string; meta?: JarMeta }) {
  return (
    list.find((m) => m.file.sha512 === jar.sha512) ??
    (jar.meta?.id ? list.find((m) => m.modKey && m.modKey === jar.meta!.id) : undefined) ??
    list.find((m) => fileStem(m.file.filename) === fileStem(jar.name))
  );
}

/** Mod próprio a partir de um .jar (novo, ou atualizando um que já existe: mantém o jeito de entregar, o lado e o nome). */
export function ownModFromJar(
  jar: { name: string; size: number; sha1: string; sha512: string; meta?: JarMeta },
  existing: OwnMod | undefined,
  taken: Iterable<string>,
): { mod: OwnMod; warning?: string } {
  const file = { filename: jar.name, size: jar.size, sha1: jar.sha1, sha512: jar.sha512 };
  const version = jar.meta?.version ?? '';
  if (existing) {
    if (existing.file.sha512 === jar.sha512) return { mod: existing };
    // o link entregava o arquivo antigo: passa a ir pelo servidor até o dev colar um link novo
    const moved = existing.delivery === 'url';
    return {
      mod: { ...existing, modKey: existing.modKey || jar.meta?.id || '', version, file, ...(moved ? { delivery: 'upload' as const, url: '' } : {}) },
      warning: moved ? `${existing.name} mudou de arquivo e o link antigo não serve mais: passa a ir pelo servidor (troque no site, se preferir outro link).` : undefined,
    };
  }
  return {
    mod: {
      id: newOwnModId(jar.meta, jar.name, taken),
      name: jar.meta?.name || jar.meta?.id || fileStem(jar.name),
      modKey: jar.meta?.id ?? '',
      version,
      delivery: 'upload',
      url: '',
      side: 'both',
      file,
    },
  };
}

const SHA512_RE = /^[0-9a-f]{128}$/;
const SHA1_RE = /^[0-9a-f]{40}$/;
export const validJarName = (s: unknown): s is string => typeof s === 'string' && /^[^/\\:*?"<>|\u0000-\u001f]{1,200}\.jar$/i.test(s) && !s.startsWith('.');
export const validHttpsUrl = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !!u.hostname && s.length <= 2000;
  } catch {
    return false;
  }
};

/** Confere e normaliza a lista que veio do site. Devolve a mensagem do problema, se houver. */
export function cleanOwnMods(list: unknown): OwnMod[] | string {
  if (!Array.isArray(list)) return 'Lista de mods próprios inválida.';
  if (list.length > MAX_OWN_MODS) return `Mods próprios demais (máx. ${MAX_OWN_MODS}).`;
  const out: OwnMod[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const raw of list) {
    const m = raw as OwnMod;
    const f = m?.file;
    if (!m || typeof m.id !== 'string' || !/^own-[a-z0-9-]{1,70}$/.test(m.id) || ids.has(m.id)) return 'Mod próprio com ID inválido.';
    if (!f || !validJarName(f.filename) || !SHA512_RE.test(f.sha512) || !SHA1_RE.test(f.sha1) || !Number.isFinite(f.size) || f.size <= 0 || f.size > MAX_OWN_JAR)
      return `Arquivo inválido em ${m.name || m.id}.`;
    if (names.has(f.filename.toLowerCase())) return `Dois mods próprios com o mesmo arquivo: ${f.filename}.`;
    if (!OWN_DELIVERIES.includes(m.delivery)) return `Jeito de entregar inválido em ${m.name || m.id}.`;
    const url = m.delivery === 'url' ? String(m.url ?? '').trim() : '';
    if (url && !validHttpsUrl(url)) return `O link de ${m.name || m.id} precisa começar com https://.`;
    ids.add(m.id);
    names.add(f.filename.toLowerCase());
    out.push({
      id: m.id,
      name:
        String(m.name ?? '')
          .trim()
          .slice(0, 120) || f.filename,
      modKey: String(m.modKey ?? '').slice(0, 100),
      version: String(m.version ?? '').slice(0, 100),
      delivery: m.delivery,
      url,
      side: m.side === 'client' || m.side === 'server' ? m.side : 'both',
      file: { filename: f.filename, size: Math.round(f.size), sha1: f.sha1, sha512: f.sha512 },
    });
  }
  return out;
}

/** Problemas que impedem publicar (link faltando). Os arquivos que faltam no servidor o servidor confere à parte. */
export const ownModProblems = (list: OwnMod[]) => list.filter((m) => m.delivery === 'url' && !m.url).map((m) => `${m.name} (falta o link)`);

/** O mod próprio como entra numa versão publicada. O link dos que vão pelo servidor é montado com o manifesto. */
export function ownToVersionMod(m: OwnMod): PackVersionMod {
  return {
    modId: m.id,
    projectId: '',
    slug: '',
    name: m.name,
    versionId: m.file.sha512,
    versionNumber: m.version || m.file.filename,
    side: m.side,
    own: m.delivery,
    ownKey: m.modKey,
    file: { url: m.delivery === 'url' ? m.url : '', filename: m.file.filename, size: m.file.size, sha1: m.file.sha1, sha512: m.file.sha512 },
  };
}

/** Volta a ser mod próprio do rascunho (restaurar uma versão publicada). */
export function versionModToOwn(m: PackVersionMod): OwnMod {
  return {
    id: m.modId,
    name: m.name,
    modKey: m.ownKey ?? '',
    version: m.versionNumber === m.file.filename ? '' : m.versionNumber,
    delivery: m.own ?? 'upload',
    url: m.own === 'url' ? m.file.url : '',
    side: m.side,
    file: { filename: m.file.filename, size: m.file.size, sha1: m.file.sha1, sha512: m.file.sha512 ?? '' },
  };
}
