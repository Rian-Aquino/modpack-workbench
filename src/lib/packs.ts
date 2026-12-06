import { useEffect, useMemo } from 'react';
import { notifyError } from './notify';
import i18n from '../i18n';
import { api, ApiError } from './api';
import { createStore } from './store';
import type { Pack, PackPatch } from './types';
import type { OwnMod } from '../../shared/ownMods';

/** The account's packs, stored on the server. Changes show up right away and are saved right after. */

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
  // only loads from 'idle' (errors wait for a resetPacks, e.g. after signing in)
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

// saves with a small delay to batch consecutive changes (e.g. while typing the name)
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
        notifyError((e as Error).message, i18n.t('common.errors.savePack'));
        state = 'idle';
        void load();
      }
    }, 400),
  });
}

/** Adds mods to the pack (skips the ones already in it). */
export function addToPack(pack: Pack, ids: string[]) {
  const toAdd = ids.filter((id) => !pack.modIds.includes(id));
  if (toAdd.length) updatePack(pack.id, { modIds: [...pack.modIds, ...toAdd] });
}

/** Replaces the pack with the copy that came from the server (drops a pending save of it). */
export function replacePack(p: Pack) {
  const cur = pending.get(p.id);
  if (cur) clearTimeout(cur.timer);
  pending.delete(p.id);
  packs = (packs ?? []).map((x) => (x.id === p.id ? p : x));
  store.bump();
}

/** Fetches the pack again from the server (e.g. Workbench Sync changed the draft). Leaves it alone if a save is pending. */
export async function refreshPack(id: string) {
  if (pending.has(id)) return;
  try {
    const p = await api<Pack>(`/packs/${id}`);
    if (!pending.has(id)) replacePack(p);
  } catch {
    // try again next time
  }
}

export async function deletePack(id: string) {
  await api(`/packs/${id}`, { method: 'DELETE' });
  forgetPack(id);
}

/** Removes the pack from the local list (e.g. the editor left the pack). */
export function forgetPack(id: string) {
  packs = (packs ?? []).filter((p) => p.id !== id);
  store.bump();
}

/** Loads the list again (e.g. after joining a pack through an invitation). */
export function reloadPacks() {
  state = 'idle';
  store.bump();
}

const httpError = async (res: Response) => {
  const data = await res.json().catch(() => ({}));
  return new Error(data.error ?? i18n.t('common.errors.http', { status: res.status }));
};

/**
 * Uploads a .jar as a custom mod of the pack (or as a new version of one already in it). The bytes go straight to
 * the file storage through a link from the server (the API doesn't take big bodies), then the server checks them.
 */
export async function uploadOwnMod(packId: string, file: File) {
  const bytes = await file.arrayBuffer();
  const sha512 = [...new Uint8Array(await crypto.subtle.digest('SHA-512', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const link = await fetch(`/api/packs/${packId}/uploads`, { method: 'POST', credentials: 'include' });
  if (!link.ok) throw await httpError(link);
  const up = (await link.json()) as { id: string; url: string; headers: Record<string, string> };
  const sent = await fetch(up.url, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', ...up.headers }, body: bytes });
  if (!sent.ok) throw await httpError(sent);
  const res = await fetch(`/api/packs/${packId}/own-mods`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ uploadId: up.id, sha512, filename: file.name }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? i18n.t('common.errors.http', { status: res.status }));
  replacePack(data.pack as Pack);
  return data as { pack: Pack; mod: OwnMod; warning?: string };
}

export function duplicatePack(p: Pack) {
  return createPack({
    name: i18n.t('common.copySuffix', { name: p.name }),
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
