export type LinkKind = 'modrinth' | 'curseforge' | 'other';

export interface ParsedLink {
  url: string;
  title?: string;
  folder?: string;
  kind: LinkKind;
  slug?: string;
  /** mod, datapack, shader, mc-mods... */
  section?: string;
}

const MR_RE = /^https?:\/\/(?:www\.)?modrinth\.com\/(mod|plugin|datapack|shader|resourcepack|modpack|project)\/([^/?#]+)/i;
const CF_RE = /^https?:\/\/(?:www\.)?curseforge\.com\/minecraft\/([a-z-]+)\/([^/?#]+)/i;
const CF_LEGACY_RE = /^https?:\/\/minecraft\.curseforge\.com\/projects\/([^/?#]+)/i;

export function classify(url: string, title?: string, folder?: string): ParsedLink {
  let m = url.match(MR_RE);
  if (m) return { url, title, folder, kind: 'modrinth', section: m[1].toLowerCase(), slug: decodeURIComponent(m[2]).toLowerCase() };
  m = url.match(CF_RE);
  if (m) return { url, title, folder, kind: 'curseforge', section: m[1].toLowerCase(), slug: decodeURIComponent(m[2]).toLowerCase() };
  m = url.match(CF_LEGACY_RE);
  if (m && !/^\d+$/.test(m[1])) return { url, title, folder, kind: 'curseforge', section: 'mc-mods', slug: m[1].toLowerCase() };
  return { url, title, folder, kind: 'other' };
}

/**
 * Aceita o HTML de favoritos exportado por Chrome/Edge/Firefox/Opera (formato Netscape)
 * ou texto livre com URLs (uma por linha, ou misturadas com outro texto).
 */
export function parseLinks(input: string): ParsedLink[] {
  const links: ParsedLink[] = [];
  if (/<a\s[^>]*href=/i.test(input)) {
    const doc = new DOMParser().parseFromString(input, 'text/html');
    for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
      links.push(classify(a.getAttribute('href')!, a.textContent?.trim() || undefined, folderPath(a)));
    }
  } else {
    for (const url of input.match(/https?:\/\/[^\s"'<>]+/g) ?? []) links.push(classify(url));
  }
  // remove duplicados (mesmo mod)
  const seen = new Set<string>();
  return links.filter((l) => {
    const key = l.kind === 'other' ? l.url : `${l.kind}:${l.slug}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** No formato Netscape: <DT><H3>Pasta</H3><DL> ... <DT><A>link</A> ... </DL> */
function folderPath(a: Element): string | undefined {
  const parts: string[] = [];
  let dl = a.closest('dl');
  while (dl) {
    let prev = dl.previousElementSibling;
    // o <H3> costuma ser irmão anterior do <DL>, às vezes dentro de um <DT>
    while (prev && prev.tagName !== 'H3' && prev.tagName !== 'DT') prev = prev.previousElementSibling;
    const h3 = prev?.tagName === 'H3' ? prev : prev?.querySelector(':scope > h3');
    if (h3?.textContent) parts.unshift(h3.textContent.trim());
    dl = dl.parentElement?.closest('dl') ?? null;
  }
  return parts.length ? parts.join(' / ') : undefined;
}

export function prettifySlug(slug: string) {
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
