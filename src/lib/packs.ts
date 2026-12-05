import { useEffect, useMemo } from 'react';
import { notifyError } from './notify';
import { api, ApiError } from './api';
import { createStore } from './store';
import type { Pack, PackPatch } from './types';
import type { OwnMod } from '../../shared/ownMods';

/** Packs da conta, guardados no servidor. Mudanças aparecem na hora e são salvas logo em seguida. */

const store = createStore();
let packs: Pack[] | null = null;
let state: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
let error = '';

export function resetPacks() {
  packs = null;
  state = 'idle';
  error = '';
  pending.clear();
  store.bump();
}

async function load() {
  // só carrega a partir de 'idle' (erros esperam um resetPacks, ex.: depois do login)
  if (state !== 'idle') return;
  state = 'loading';
  try {
    packs = await api<Pack[]>('/packs');
    state = 'ready';
  } catch (e) {
    state = 'error';
    error = e instanceof ApiError && e.status === 401 ? 'login' : (e as Error).message;
  }
  store.bump();
}

export function usePacks() {
  const v = store.useVersion();
  useEffect(() => void load(), [v]);
  return useMemo(() => ({ packs, state, error }), [v]);
}

export function usePack(id: string) {
  const { packs: list, state: st, error: err } = usePacks();
  return { pack: list?.find((p) => p.id === id), state: st, error: err };
}

export async function createPack(data: PackPatch) {
  const p = await api<Pack>('/packs', { body: data });
  packs = [p, ...(packs ?? [])];
  store.bump();
  return p;
}

// salva com um pequeno atraso para juntar mudanças seguidas (ex.: digitando o nome)
const pending = new Map<string, { patch: PackPatch; timer: ReturnType<typeof setTimeout> }>();

export function updatePack(id: string, patch: PackPatch) {
  packs = (packs ?? []).map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p));
  store.bump();
  const cur = pending.get(id);
  if (cur) clearTimeout(cur.timer);
  const merged = { ...cur?.patch, ...patch };
  pending.set(id, {
    patch: merged,
    timer: setTimeout(async () => {
      pending.delete(id);
      try {
        await api(`/packs/${id}`, { method: 'PATCH', body: merged });
      } catch (e) {
        notifyError((e as Error).message, 'Não foi possível salvar o pack');
        state = 'idle';
        void load();
      }
    }, 400),
  });
}

/** Adiciona mods ao pack (ignora os que já estão). */
export function addToPack(pack: Pack, ids: string[]) {
  const toAdd = ids.filter((id) => !pack.modIds.includes(id));
  if (toAdd.length) updatePack(pack.id, { modIds: [...pack.modIds, ...toAdd] });
}

/** Troca o pack pela versão que veio do servidor (descarta uma gravação pendente dele). */
export function replacePack(p: Pack) {
  const cur = pending.get(p.id);
  if (cur) clearTimeout(cur.timer);
  pending.delete(p.id);
  packs = (packs ?? []).map((x) => (x.id === p.id ? p : x));
  store.bump();
}

/** Busca o pack de novo no servidor (ex.: o Workbench Sync mudou o rascunho). Não mexe se houver gravação pendente. */
export async function refreshPack(id: string) {
  if (pending.has(id)) return;
  try {
    const p = await api<Pack>(`/packs/${id}`);
    if (!pending.has(id)) replacePack(p);
  } catch {
    // tenta de novo na próxima vez
  }
}

export async function deletePack(id: string) {
  await api(`/packs/${id}`, { method: 'DELETE' });
  forgetPack(id);
}

/** Tira o pack da lista local (ex.: o editor saiu do pack). */
export function forgetPack(id: string) {
  packs = (packs ?? []).filter((p) => p.id !== id);
  store.bump();
}

/** Volta a carregar a lista (ex.: entrou num pack por convite). */
export function reloadPacks() {
  state = 'idle';
  store.bump();
}

/** Manda um .jar como mod próprio do pack (ou como versão nova de um que já está nele). */
export async function uploadOwnMod(packId: string, file: File) {
  const res = await fetch(`/api/packs/${packId}/own-mods`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/java-archive', 'x-file-name': encodeURIComponent(file.name) },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
  replacePack(data.pack as Pack);
  return data as { pack: Pack; mod: OwnMod; warning?: string };
}

export function duplicatePack(p: Pack) {
  return createPack({
    name: `${p.name} (cópia)`,
    mcVersion: p.mcVersion,
    loader: p.loader,
    loaderVersion: p.loaderVersion,
    modIds: p.modIds,
    pinned: p.pinned,
    ignoredWarnings: p.ignoredWarnings,
    files: p.files,
    ignoredFiles: p.ignoredFiles,
    instanceSettings: p.instanceSettings,
    ownMods: p.ownMods,
  });
}
