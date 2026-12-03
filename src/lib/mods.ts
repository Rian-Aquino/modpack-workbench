import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { createStore } from './store';
import type { ModInfo, ModSearchParams, ModSearchResult, ModVersion } from './types';

/**
 * Cache dos mods vindos do servidor. O catálogo mora no servidor; aqui só guardamos
 * o que as telas já pediram nesta sessão.
 */

const store = createStore();
const mods = new Map<string, ModInfo>();
const unknown = new Set<string>();
const loading = new Set<string>();

function prime(list: ModInfo[]) {
  for (const m of list) mods.set(m.id, m);
}

export async function searchMods(p: ModSearchParams): Promise<ModSearchResult> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== '' && v !== false) qs.set(k, v === true ? '1' : String(v));
  const r = await api<ModSearchResult>(`/mods/search?${qs}`);
  prime(r.hits);
  store.bump();
  return r;
}

async function fetchMods(ids: string[]) {
  const need = ids.filter((id) => !mods.has(id) && !unknown.has(id) && !loading.has(id));
  if (!need.length) return;
  need.forEach((id) => loading.add(id));
  try {
    for (let i = 0; i < need.length; i += 500) {
      const part = need.slice(i, i + 500);
      const r = await api<{ mods: ModInfo[] }>('/mods/get', { body: { ids: part } });
      prime(r.mods);
      const got = new Set(r.mods.map((m) => m.id));
      part.filter((id) => !got.has(id)).forEach((id) => unknown.add(id));
    }
  } catch {
    // servidor fora do ar: tenta de novo na próxima vez que a tela pedir
  } finally {
    need.forEach((id) => loading.delete(id));
    store.bump();
  }
}

/** Dados dos mods informados (busca no servidor o que faltar). */
export function useMods(ids: string[]): Map<string, ModInfo> {
  const v = store.useVersion();
  const key = ids.join(',');
  useEffect(() => {
    void fetchMods(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => new Map(ids.filter((id) => mods.has(id)).map((id) => [id, mods.get(id)!])), [key, v]);
}

export const cachedMod = (id: string) => mods.get(id);

const syncingDeps = new Set<string>();
const syncFailed = new Set<string>();

async function syncDeps(ids: string[]) {
  const need = ids.filter((id) => id.startsWith('mr-') && mods.has(id) && !mods.get(id)!.versionsSyncedAt && !syncingDeps.has(id) && !syncFailed.has(id));
  if (!need.length) return;
  need.forEach((id) => syncingDeps.add(id));
  store.bump();
  try {
    for (let i = 0; i < need.length; i += 40) {
      const part = need.slice(i, i + 40);
      const r = await api<{ mods: ModInfo[] }>('/mods/get', { body: { ids: part, sync: true } });
      prime(r.mods);
      part.forEach((id) => syncingDeps.delete(id));
      store.bump();
    }
  } catch {
    need.forEach((id) => syncFailed.add(id));
  } finally {
    need.forEach((id) => syncingDeps.delete(id));
    store.bump();
  }
}

/** Garante que o servidor baixou as dependências dos mods (atualiza `depSummary` no cache). */
export function useSyncDeps(ids: string[]) {
  const v = store.useVersion();
  const key = ids.join(',');
  const known = ids.filter((id) => mods.has(id)).length;
  useEffect(() => {
    void syncDeps(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, known]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ids.filter((id) => syncingDeps.has(id)).length, [key, v]);
}

/** Dependências de um mod (baixa se preciso). */
export function useModDeps(id: string) {
  const v = store.useVersion();
  const loading = useSyncDeps([id]) > 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ loading, deps: mods.get(id)?.depSummary ?? [] }), [id, v, loading]);
}

// ---------------- versões ----------------

const versions = new Map<string, ModVersion[]>(); // `${loader}|${modId}`
const versionsLoading = new Set<string>();

async function fetchVersions(ids: string[], loader: string) {
  const need = ids.filter((id) => id.startsWith('mr-') && !versions.has(`${loader}|${id}`) && !versionsLoading.has(`${loader}|${id}`));
  if (!need.length) return;
  need.forEach((id) => versionsLoading.add(`${loader}|${id}`));
  store.bump();
  try {
    // o servidor baixa as versões do Modrinth quando precisa: lotes menores respondem mais rápido
    for (let i = 0; i < need.length; i += 40) {
      const part = need.slice(i, i + 40);
      const r = await api<{ mods: ModInfo[]; versions: Record<string, ModVersion[]> }>('/mods/get', { body: { ids: part, versions: true, loader } });
      prime(r.mods);
      for (const id of part) versions.set(`${loader}|${id}`, r.versions[id] ?? []);
      store.bump();
    }
  } catch {
    // deixa sem cache para tentar de novo
  } finally {
    need.forEach((id) => versionsLoading.delete(`${loader}|${id}`));
    store.bump();
  }
}

/** Versões dos mods para o loader (o servidor baixa do Modrinth se precisar). */
export function useModVersions(ids: string[], loader: string) {
  const v = store.useVersion();
  const key = `${loader}:${ids.join(',')}`;
  useEffect(() => {
    void fetchVersions(ids, loader);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useMemo(() => {
    const map = new Map<string, ModVersion[]>();
    const pending = new Set<string>();
    for (const id of ids) {
      const vs = versions.get(`${loader}|${id}`);
      if (vs) map.set(id, vs);
      else if (versionsLoading.has(`${loader}|${id}`)) pending.add(id);
    }
    return { versions: map, pending };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, v]);
}

/** Descarta as versões em cache e pede de novo. */
export function reloadVersions(ids: string[], loader: string) {
  for (const id of ids) versions.delete(`${loader}|${id}`);
  void fetchVersions(ids, loader);
}

// ---------------- versões do Minecraft ----------------

let gameVersions: string[] | null = null;
export function useGameVersions() {
  const [list, setList] = useState<string[]>(gameVersions ?? []);
  useEffect(() => {
    if (gameVersions) return;
    api<string[]>('/game-versions')
      .then((vs) => setList((gameVersions = vs)))
      .catch(() => {});
  }, []);
  return list;
}
