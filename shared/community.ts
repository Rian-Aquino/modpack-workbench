/**
 * Types and rules shared between the site (src/) and the server (server/).
 * Labels shown to users live in the site's translations (src/i18n, `community.*`).
 */

/**
 * - category: only groups (takes no votes)
 * - capability: replaces/optimizes a game system → two mods with the same capability MAY be redundant
 * - feature: adds/does something (biomes, structures, animations…) → mods live together
 * - trait: a trait (lightweight, library, vanilla style…)
 * - ecosystem: integration/addon (Create addon, JEI integration…)
 */
export type TagKind = 'category' | 'capability' | 'feature' | 'trait' | 'ecosystem';
export const TAG_KINDS: TagKind[] = ['category', 'capability', 'feature', 'trait', 'ecosystem'];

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
  /** how many mods have this tag with a score above the threshold */
  modCount: number;
}

export interface ModTagScore {
  tagId: string;
  up: number;
  down: number;
  /** the current user's vote: 1, -1 or 0 */
  myVote: number;
}

export type PairKind = 'redundant' | 'complementary' | 'incompatible' | 'needs_patch';
export const PAIR_KINDS: PairKind[] = ['redundant', 'complementary', 'incompatible', 'needs_patch'];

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

// ---------------- scoring rules ----------------

/** Share of "agree" votes. */
export const ratio = (up: number, down: number) => (up + down ? up / (up + down) : 0);

/**
 * Lower bound of the Wilson interval (95%): a conservative score that takes into account
 * how many votes there are. 1 upvote ≈ 0.21; 10 of 10 ≈ 0.72; 50 of 50 ≈ 0.93.
 */
export function wilson(up: number, down: number, z = 1.96) {
  const n = up + down;
  if (!n) return 0;
  const p = up / n;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
}

/**
 * A tag/relation "counts" when most voters agree and there are enough votes.
 * The minimums are low on purpose while the community is small — tune them here.
 */
export const MIN_VOTES = 1;
export const MIN_RATIO = 0.6;
export const isAccepted = (up: number, down: number) => up + down >= MIN_VOTES && ratio(up, down) >= MIN_RATIO;

export const pairKey = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

export const pct = (up: number, down: number) => `${Math.round(ratio(up, down) * 100)}%`;
