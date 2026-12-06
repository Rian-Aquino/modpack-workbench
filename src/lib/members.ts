import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { PackActivity, PackMembers } from '../../shared/mods';

/** Editors of a pack, invitation and activity log. */

export function usePackMembers(packId: string) {
  const [members, setMembers] = useState<PackMembers | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    api<PackMembers>(`/packs/${packId}/members`)
      .then((m) => {
        setMembers(m);
        setError('');
      })
      .catch((e) => setError((e as Error).message));
  }, [packId]);
  useEffect(reload, [reload]);
  return { members, error, reload };
}

export const newInvite = (packId: string) => api<{ invite: string }>(`/packs/${packId}/invite`, { method: 'POST' });
export const disableInvite = (packId: string) => api(`/packs/${packId}/invite`, { method: 'DELETE' });
export const removeMember = (packId: string, userId: string) => api(`/packs/${packId}/members/${userId}`, { method: 'DELETE' });
export const inviteUrl = (token: string) => `${location.origin}/#/join/${token}`;

export interface InviteInfo {
  packId: string;
  name: string;
  owner: string;
  role: 'owner' | 'editor' | null;
}
export const inviteInfo = (token: string) => api<InviteInfo>(`/invites/${token}`);
export const acceptInvite = (token: string) => api<{ packId: string }>(`/invites/${token}/accept`, { method: 'POST' });

/** Pack activity. `refresh` changes when the pack changes, to show the action just taken. */
export function usePackActivity(packId: string, refresh: unknown) {
  const [items, setItems] = useState<PackActivity[] | null>(null);
  const [more, setMore] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    // waits for the draft save (which batches changes for 400 ms) before fetching
    const t = setTimeout(() => {
      api<PackActivity[]>(`/packs/${packId}/activity`)
        .then((a) => {
          if (!live) return;
          setItems(a);
          setMore(a.length === 40);
          setError('');
        })
        .catch((e) => live && setError((e as Error).message));
    }, 1200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [packId, refresh]);
  const loadMore = async () => {
    const last = items?.[items.length - 1];
    if (!last) return;
    const next = await api<PackActivity[]>(`/packs/${packId}/activity?before=${last.id}`);
    setItems([...(items ?? []), ...next]);
    setMore(next.length === 40);
  };
  return { items, error, more, loadMore };
}
