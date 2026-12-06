import { db } from './db.ts';
import type { PackRole } from '../../shared/mods.ts';

/**
 * Who can touch a pack: the owner (pack.user_id) does everything; editors (pack_member) change the draft, push from
 * their instance and publish versions. Only the owner deletes the pack, changes the secret link and manages editors.
 */
export async function packRole(pack: { id: string; user_id: string }, userId: string): Promise<PackRole | null> {
  if (pack.user_id === userId) return 'owner';
  const m = await db.selectFrom('pack_member').select('user_id').where('pack_id', '=', pack.id).where('user_id', '=', userId).executeTakeFirst();
  return m ? 'editor' : null;
}

/** User names (to show the owner, editors and activity). */
export async function userNames(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db
    .selectFrom('user')
    .select(['id', 'name'])
    .where('id', 'in', [...new Set(ids)])
    .execute();
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Log actions that change the draft (to tell an editor about the others' changes). */
export const DRAFT_ACTIONS = ['pack.edit', 'pack.dev_push', 'pack.own_mod', 'pack.restore'];
