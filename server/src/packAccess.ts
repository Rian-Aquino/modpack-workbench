import { db } from './db.ts';
import type { PackRole } from '../../shared/mods.ts';

/**
 * Quem pode mexer num pack: o dono (pack.user_id) faz tudo; editores (pack_member) mexem no rascunho, mandam pela
 * instância e publicam versões. Só o dono apaga o pack, troca o link secreto e cuida dos editores.
 */
export async function packRole(pack: { id: string; user_id: string }, userId: string): Promise<PackRole | null> {
  if (pack.user_id === userId) return 'owner';
  const m = await db.selectFrom('pack_member').select('user_id').where('pack_id', '=', pack.id).where('user_id', '=', userId).executeTakeFirst();
  return m ? 'editor' : null;
}

/** Nomes dos usuários (para mostrar dono, editores e atividade). */
export async function userNames(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db
    .selectFrom('user')
    .select(['id', 'name'])
    .where('id', 'in', [...new Set(ids)])
    .execute();
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Ações do registro que mudam o rascunho (para avisar o editor de mudanças dos outros). */
export const DRAFT_ACTIONS = ['pack.edit', 'pack.dev_push', 'pack.own_mod', 'pack.restore'];
