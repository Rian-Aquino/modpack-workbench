import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { notifyError } from './notify';
import { api, ApiError } from './api';
import { goLogin } from './auth';
import { isAccepted, wilson, type CommunityTag, type ModTagScore, type PairClaim, type PairKind } from '../../shared/community';

/**
 * Cache em memória dos dados da comunidade (tags, votos, relações entre pares).
 * As telas leem daqui via hooks; votos atualizam o cache na hora e depois confirmam com o servidor.
 */

let version = 0;
const listeners = new Set<() => void>();
const bump = () => {
  version++;
  listeners.forEach((l) => l());
};
const useVersion = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );

let tags: CommunityTag[] = [];
type TagsState = 'idle' | 'loading' | 'ready' | 'error';
let tagsState: TagsState = 'idle';
let tagsError = '';
const modTags = new Map<string, ModTagScore[]>();
const modTagsLoading = new Set<string>();
const pairCache = new Map<string, PairClaim[]>();
const pairLoading = new Set<string>();

export function resetCommunity() {
  modTags.clear();
  pairCache.clear();
  tagsState = 'idle';
  bump();
}

export async function loadTags(force = false) {
  if (!force && (tagsState === 'loading' || tagsState === 'ready')) return;
  tagsState = 'loading';
  try {
    tags = await api<CommunityTag[]>('/tags');
    tagsState = 'ready';
  } catch (e) {
    tagsState = 'error';
    tagsError = String((e as Error).message);
    scheduleRetry();
  }
  bump();
}

// Servidor fora do ar (ou ainda subindo): tenta de novo sozinho, com espera crescente.
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = 2000;
function scheduleRetry() {
  if (retryTimer) return;
  const delay = retryDelay;
  retryDelay = Math.min(retryDelay * 2, 30000);
  retryTimer = setTimeout(async () => {
    retryTimer = undefined;
    await loadTags(true);
    if (tagsState === 'ready') {
      retryDelay = 2000;
      // descarta os "vazios" marcados enquanto o servidor estava fora
      modTags.clear();
      pairCache.clear();
      bump();
    }
  }, delay);
}

// ---------------- tags ----------------

export interface TagIndex {
  tags: CommunityTag[];
  byId: Map<string, CommunityTag>;
  children: (parentId: string | null) => CommunityTag[];
  /** "Performance › Renderização › Motor de render" */
  path: (id: string) => string;
  root: (id: string) => CommunityTag | undefined;
  /** tags que podem receber votos (não categorias, não rejeitadas/obsoletas) */
  votable: CommunityTag[];
  /** a tag está em uso (aprovada ou proposta)? Obsoletas/rejeitadas ficam só no histórico. */
  active: (id: string) => boolean;
  state: TagsState;
  error: string;
}

export function useTagIndex(): TagIndex {
  const v = useVersion();
  useEffect(() => {
    void loadTags();
  }, []);
  return useMemo(() => {
    const byId = new Map(tags.map((t) => [t.id, t]));
    const kids = new Map<string | null, CommunityTag[]>();
    for (const t of tags) {
      if (t.status === 'deprecated' || t.status === 'rejected') continue;
      const k = t.parentId && byId.has(t.parentId) ? t.parentId : null;
      if (!kids.has(k)) kids.set(k, []);
      kids.get(k)!.push(t);
    }
    for (const list of kids.values()) list.sort((a, b) => (a.kind === 'category' ? 0 : 1) - (b.kind === 'category' ? 0 : 1) || a.name.localeCompare(b.name));
    const root = (id: string) => {
      let t = byId.get(id);
      const seen = new Set<string>();
      while (t?.parentId && byId.has(t.parentId) && !seen.has(t.id)) {
        seen.add(t.id);
        t = byId.get(t.parentId);
      }
      return t;
    };
    const path = (id: string) => {
      const parts: string[] = [];
      let t = byId.get(id);
      const seen = new Set<string>();
      while (t && !seen.has(t.id)) {
        seen.add(t.id);
        parts.unshift(t.name);
        t = t.parentId ? byId.get(t.parentId) : undefined;
      }
      return parts.join(' › ');
    };
    return {
      tags,
      byId,
      children: (p: string | null) => kids.get(p) ?? [],
      path,
      root,
      votable: tags.filter((t) => t.kind !== 'category' && (t.status === 'approved' || t.status === 'proposed')).sort((a, b) => a.name.localeCompare(b.name)),
      active: (id: string) => {
        const st = byId.get(id)?.status;
        return st === 'approved' || st === 'proposed';
      },
      state: tagsState,
      error: tagsError,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
}

/** Cor por categoria-raiz, para chips e o grafo. */
const ROOT_COLORS: Record<string, string> = {
  performance: '#4fb3e0',
  world: '#6fbf4a',
  interface: '#e0a03a',
  gameplay: '#d65a8a',
  visual: '#b48be8',
  traits: '#8a95a3',
  ecosystem: '#e06a5a',
};
export function tagColor(index: TagIndex, id: string) {
  return ROOT_COLORS[index.root(id)?.id ?? ''] ?? '#8a95a3';
}

// ---------------- votos de tags nos mods ----------------

export const isCommunityMod = (id: string) => /^(mr|cf)-/.test(id);

async function fetchModTags(ids: string[]) {
  const need = ids.filter((id) => isCommunityMod(id) && !modTags.has(id) && !modTagsLoading.has(id));
  if (!need.length) return;
  need.forEach((id) => modTagsLoading.add(id));
  try {
    for (let i = 0; i < need.length; i += 1000) {
      const part = need.slice(i, i + 1000);
      const res = await api<Record<string, ModTagScore[]>>('/mod-tags', { body: { modIds: part } });
      for (const id of part) modTags.set(id, res[id] ?? []);
    }
  } catch {
    // servidor fora do ar: marca como vazio para não ficar tentando em loop (resetCommunity tenta de novo)
    for (const id of need) if (!modTags.has(id)) modTags.set(id, []);
  } finally {
    need.forEach((id) => modTagsLoading.delete(id));
    bump();
  }
}

/** Votos de tags dos mods informados (carrega o que faltar). */
export function useModTags(modIds: string[]): Map<string, ModTagScore[]> {
  const v = useVersion();
  const key = modIds.join(',');
  useEffect(() => {
    void fetchModTags(modIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, v]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => new Map(modIds.map((id) => [id, modTags.get(id) ?? []])), [key, v]);
}

/** Tags aceitas pela comunidade, da mais forte para a mais fraca. */
export const acceptedTags = (scores: ModTagScore[] | undefined) => (scores ?? []).filter((s) => isAccepted(s.up, s.down)).sort((a, b) => wilson(b.up, b.down) - wilson(a.up, a.down));

async function guard<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      goLogin();
      return undefined;
    }
    notifyError((e as Error).message);
    throw e;
  }
}

export async function voteTag(modId: string, tagId: string, value: 1 | -1 | 0) {
  // atualização otimista
  const list = [...(modTags.get(modId) ?? [])];
  const i = list.findIndex((s) => s.tagId === tagId);
  const cur = i >= 0 ? list[i] : { tagId, up: 0, down: 0, myVote: 0 };
  const next = { ...cur };
  if (cur.myVote === 1) next.up--;
  if (cur.myVote === -1) next.down--;
  if (value === 1) next.up++;
  if (value === -1) next.down++;
  next.myVote = value;
  if (i >= 0) list[i] = next;
  else list.push(next);
  const before = modTags.get(modId);
  modTags.set(modId, list.filter((s) => s.up + s.down > 0));
  bump();
  try {
    await guard(() => api(`/mods/${encodeURIComponent(modId)}/tags/${encodeURIComponent(tagId)}`, { method: 'PUT', body: { value } }));
  } catch {
    if (before) modTags.set(modId, before);
    else modTags.delete(modId);
  }
  // confirma com o servidor e atualiza contagens das tags
  modTags.delete(modId);
  bump();
  void fetchModTags([modId]);
  void loadTags(true);
}

// ---------------- tags: propor / moderar ----------------

export async function proposeTag(body: { name: string; description: string; parentId: string | null; kind: string }) {
  const r = await guard(() => api<{ id: string; status: string }>('/tags', { body }));
  await loadTags(true);
  return r;
}
export async function updateTag(id: string, patch: Partial<{ name: string; description: string; parentId: string | null; kind: string; status: string }>) {
  await guard(() => api(`/tags/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }));
  await loadTags(true);
}
export async function mergeTag(id: string, into: string) {
  await guard(() => api(`/tags/${encodeURIComponent(id)}/merge`, { body: { into } }));
  modTags.clear();
  await loadTags(true);
}

// ---------------- relações entre pares ----------------

async function fetchPairs(key: string, modIds: string[], mode: 'within' | 'involving') {
  if (pairLoading.has(key)) return;
  pairLoading.add(key);
  try {
    pairCache.set(key, await api<PairClaim[]>('/pairs/query', { body: { modIds, mode } }));
  } catch {
    pairCache.set(key, []);
  } finally {
    pairLoading.delete(key);
    bump();
  }
}

export function usePairs(modIds: string[], mode: 'within' | 'involving'): PairClaim[] {
  const v = useVersion();
  const key = `${mode}:${[...modIds].sort().join(',')}`;
  useEffect(() => {
    if (!pairCache.has(key) && modIds.filter(isCommunityMod).length) void fetchPairs(key, modIds.filter(isCommunityMod), mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, v]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => pairCache.get(key) ?? [], [key, v]);
}

export async function createPair(a: string, b: string, kind: PairKind, note = '', sourceUrl = '') {
  await guard(() => api('/pairs', { body: { modA: a, modB: b, kind, note, sourceUrl } }));
  pairCache.clear();
  bump();
}
export async function votePair(id: string, value: 1 | -1 | 0) {
  await guard(() => api(`/pairs/${id}/vote`, { method: 'PUT', body: { value } }));
  pairCache.clear();
  bump();
}
export async function deletePair(id: string) {
  await guard(() => api(`/pairs/${id}`, { method: 'DELETE' }));
  pairCache.clear();
  bump();
}
