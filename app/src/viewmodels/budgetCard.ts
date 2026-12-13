// The Budget card's split bar and percentage (money planning brief,
// revision 4, 1.4). Pure, so the order, greys and rounding can be tested.

export type SplitTone = 1 | 2 | 3 | 4;

export interface SplitInput {
  key: string;
  name: string;
  amount: number;
}

export interface SplitPart extends SplitInput {
  /** 1 to 3 by size (darkest first); 4 is what is left ("Still to save"). */
  tone: SplitTone;
  /** Share of the whole bar, 0 to 1. */
  share: number;
}

/**
 * The bar's parts, largest first, in the three greys (a fourth part or
 * more reuses the lightest), then `rest` (what is left) in the palest.
 * Parts of 0 or less are dropped; shares are of the parts plus the rest.
 */
export function splitParts(parts: SplitInput[], rest?: SplitInput | null): SplitPart[] {
  const shown = parts.filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount);
  const left = rest && rest.amount > 0 ? rest : null;
  const total = shown.reduce((s, p) => s + p.amount, 0) + (left?.amount ?? 0);
  if (total <= 0) return [];
  const out: SplitPart[] = shown.map((p, i) => ({ ...p, tone: Math.min(i + 1, 3) as SplitTone, share: p.amount / total }));
  if (left) out.push({ ...left, tone: 4, share: left.amount / total });
  return out;
}

/**
 * A whole percentage for a pill or a ring label: value / total, rounded to
 * the nearest whole number, capped at 100, and 0 when there is no total.
 * A value short of the total never shows 100.
 */
export function wholePercent(value: number, total: number): number {
  if (!(total > 0) || !(value > 0)) return 0;
  if (value >= total) return 100;
  return Math.min(99, Math.round((value / total) * 100));
}

/** The 0 to 1 sweep for a ring: capped at 1, 0 when there is no total. */
export function ringShare(value: number, total: number): number {
  if (!(total > 0) || !(value > 0)) return 0;
  return Math.min(1, value / total);
}

/** The overflow rule (1.5): the first `limit` rows, then "See all N". */
export function overflowRows<T>(rows: T[], limit = 3): { shown: T[]; seeAll: number | null } {
  return rows.length > limit ? { shown: rows.slice(0, limit), seeAll: rows.length } : { shown: rows, seeAll: null };
}
