import { useEffect, useMemo } from 'react';
import { api } from './api';
import { createStore } from './store';
import { replacePack } from './packs';
import type { Pack } from './types';
import type { PackVersion, PublishRequest, VersionChannel } from '../../shared/packVersions';

export * from '../../shared/packVersions';

/** Versões publicadas de cada pack (carregadas sob demanda). */

const store = createStore();
const cache = new Map<string, PackVersion[]>();
const loading = new Set<string>();
const errors = new Map<string, string>();

async function load(packId: string) {
  if (cache.has(packId) || loading.has(packId)) return;
  loading.add(packId);
  try {
    cache.set(packId, await api<PackVersion[]>(`/packs/${packId}/versions`));
    errors.delete(packId);
  } catch (e) {
    errors.set(packId, (e as Error).message);
  }
  loading.delete(packId);
  store.bump();
}

export function usePackVersions(packId: string) {
  const v = store.useVersion();
  useEffect(() => void load(packId), [packId, v]);
  return useMemo(() => ({ versions: cache.get(packId), error: errors.get(packId) }), [packId, v]);
}

export async function publishVersion(packId: string, req: PublishRequest) {
  const v = await api<PackVersion>(`/packs/${packId}/versions`, { body: req });
  cache.set(packId, [v, ...(cache.get(packId) ?? [])]);
  store.bump();
  return v;
}

export async function promoteVersion(packId: string, versionId: string) {
  const v = await api<PackVersion>(`/packs/${packId}/versions/${versionId}/promote`, { method: 'POST' });
  cache.set(
    packId,
    (cache.get(packId) ?? []).map((x) => (x.id === v.id ? v : x)),
  );
  store.bump();
}

export async function restoreVersion(packId: string, versionId: string) {
  replacePack(await api<Pack>(`/packs/${packId}/versions/${versionId}/restore`, { method: 'POST' }));
}

export async function regenerateShareToken(packId: string) {
  replacePack(await api<Pack>(`/packs/${packId}/share-token`, { method: 'POST' }));
}

/** Link do pack que o mod Workbench Sync segue: um canal ou uma versão específica. */
export const manifestUrl = (pack: Pack, ref: VersionChannel | string) => `${location.origin}/api/m/${pack.shareToken}/${ref}/manifest.json`;
/** Kit para a instância: o mod + a configuração com o link do canal. */
export const kitUrl = (pack: Pack, channel: VersionChannel) => `/api/m/${pack.shareToken}/${channel}/kit.zip`;
/** Instância pronta para o Prism/MultiMC, com o Workbench Sync no pré-lançamento. */
export const prismUrl = (pack: Pack, channel: VersionChannel) => `/api/m/${pack.shareToken}/${channel}/prism.zip`;
/** Só o .jar do Workbench Sync. */
export const syncJarUrl = '/api/sync/workbench-sync.jar';
