/**
 * Tipos e regras compartilhados entre o site (src/) e o servidor (server/).
 */

/**
 * - category: só agrupa (não recebe votos)
 * - capability: substitui/otimiza um sistema do jogo → dois mods com a mesma capacidade PODEM ser redundantes
 * - feature: adiciona/faz algo (biomas, estruturas, animações…) → mods convivem
 * - trait: característica (leve, só cliente, estilo vanilla…)
 * - ecosystem: integração/addon (addon de Create, integração com JEI…)
 */
export type TagKind = 'category' | 'capability' | 'feature' | 'trait' | 'ecosystem';
export const TAG_KINDS: TagKind[] = ['category', 'capability', 'feature', 'trait', 'ecosystem'];
export const TAG_KIND_LABEL: Record<TagKind, string> = {
  category: 'Categoria',
  capability: 'Capacidade',
  feature: 'Funcionalidade',
  trait: 'Característica',
  ecosystem: 'Ecossistema',
};
export const TAG_KIND_HELP: Record<TagKind, string> = {
  category: 'Só agrupa outras tags; não recebe votos.',
  capability: 'Substitui ou otimiza um sistema do jogo. Dois mods com a mesma capacidade podem ser redundantes — o montador avisa.',
  feature: 'Adiciona ou faz algo (biomas, estruturas, animações…). Mods com a mesma funcionalidade convivem.',
  trait: 'Característica do mod: leve, só cliente, estilo vanilla…',
  ecosystem: 'Integração ou addon de outro mod.',
};

export type TagStatus = 'approved' | 'proposed' | 'rejected' | 'deprecated';

export interface CommunityTag {
  id: string;
  name: string;
  description: string;
  parentId: string | null;
  kind: TagKind;
  status: TagStatus;
  aliasOf: string | null;
  createdBy: string | null;
  createdAt: number;
  /** quantos mods têm essa tag com score acima do limite */
  modCount: number;
}

export interface ModTagScore {
  tagId: string;
  up: number;
  down: number;
  /** voto do usuário atual: 1, -1 ou 0 */
  myVote: number;
}

export type PairKind = 'redundant' | 'complementary' | 'incompatible' | 'needs_patch';
export const PAIR_KINDS: PairKind[] = ['redundant', 'complementary', 'incompatible', 'needs_patch'];
export const PAIR_LABEL: Record<PairKind, string> = {
  redundant: 'Redundantes (fazem a mesma coisa)',
  complementary: 'Complementares (funcionam juntos)',
  incompatible: 'Incompatíveis (quebram juntos)',
  needs_patch: 'Precisam de patch para funcionar juntos',
};
export const PAIR_SHORT: Record<PairKind, string> = {
  redundant: 'redundantes',
  complementary: 'complementares',
  incompatible: 'incompatíveis',
  needs_patch: 'precisam de patch',
};

export interface PairClaim {
  id: string;
  modA: string;
  modB: string;
  nameA: string;
  nameB: string;
  kind: PairKind;
  note: string;
  sourceUrl: string;
  up: number;
  down: number;
  myVote: number;
  createdAt: number;
}

export type Role = 'user' | 'moderator' | 'admin';

// ---------------- regras de pontuação ----------------

/** Fração de "concordo". */
export const ratio = (up: number, down: number) => (up + down ? up / (up + down) : 0);

/**
 * Limite inferior do intervalo de Wilson (95%): pontuação conservadora que considera
 * quantos votos existem. 1 voto positivo ≈ 0.21; 10 de 10 ≈ 0.72; 50 de 50 ≈ 0.93.
 */
export function wilson(up: number, down: number, z = 1.96) {
  const n = up + down;
  if (!n) return 0;
  const p = up / n;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
}

/**
 * Uma tag/relação "vale" quando a maioria concorda e há votos suficientes.
 * Os mínimos são baixos de propósito enquanto a comunidade é pequena — ajuste aqui.
 */
export const MIN_VOTES = 1;
export const MIN_RATIO = 0.6;
export const isAccepted = (up: number, down: number) => up + down >= MIN_VOTES && ratio(up, down) >= MIN_RATIO;

export const pairKey = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

export const pct = (up: number, down: number) => `${Math.round(ratio(up, down) * 100)}%`;
