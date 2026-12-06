import { createAuthClient } from 'better-auth/react';
import type { Role } from '../../shared/community';
import { go } from './router';

export const authClient = createAuthClient({ baseURL: window.location.origin });

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role: Role;
}

export function useCurrentUser(): { user: CurrentUser | null; loading: boolean } {
  const { data, isPending } = authClient.useSession();
  const u = data?.user as (CurrentUser & { role?: Role }) | undefined;
  return { user: u ? { ...u, role: u.role ?? 'user' } : null, loading: isPending };
}

export const isModerator = (u: CurrentUser | null) => u?.role === 'moderator' || u?.role === 'admin';

/** Sends to the login page and comes back to the current page afterwards. */
export function goLogin() {
  sessionStorage.setItem('afterLogin', window.location.hash || '#/catalog');
  go('login');
}
export function afterLoginTarget() {
  const t = sessionStorage.getItem('afterLogin');
  sessionStorage.removeItem('afterLogin');
  return t && !t.includes('login') ? t : '#/catalog';
}
