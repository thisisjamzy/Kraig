// A basket item's life over months (brief 2 Dec 2026, Task 1). Pure.
//
// - isItemActiveIn: does the item apply to a month at all? From its
//   `activeFrom` month (absent: since the basket started) to its
//   `retiredAfter` month (absent: still active). A month with its own
//   "just this month" plan (`monthOverrides`) is active whatever the range
//   says (brief 19 Dec 2026, basket edit, Task 1.3). Every list of a
//   month's items goes through it, by way of monthBudget.ts's
//   itemOccurrenceDetail.
// - planFor: the item's plan figures in a month, never rewriting history:
//   the latest "from this month onwards" change on or before it
//   (`changesFrom`), then that month's own "just this month" override
//   (`monthOverrides`). Screens read these, not `item.amount`.

import type { FirestoreBucketLineItem, ItemKind } from '@/src/shared/firestore/types';

export type ItemLifeLike = Partial<Pick<FirestoreBucketLineItem, 'activeFrom' | 'retiredAfter' | 'monthOverrides'>>;

export type ItemPlanLike = Pick<FirestoreBucketLineItem, 'amount' | 'dueDate'> &
  Partial<Pick<FirestoreBucketLineItem, 'changesFrom' | 'monthOverrides' | 'itemKind'>>;

export interface ItemPlan {
  amount: number;
  /** Day of the month it falls due, or null when it has no due day. */
  dueDay: number | null;
  /** How the money is used (null: inferred from the item, as before). */
  kind: ItemKind | null;
  /** Set for just this month. */
  isOverride: boolean;
}

/** yyyy-MM of a date, in local time. */
export function monthOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function isItemActiveIn(item: ItemLifeLike, month: string): boolean {
  if (item.monthOverrides?.[month]) return true;
  if (item.activeFrom && month < item.activeFrom) return false;
  if (item.retiredAfter && month > item.retiredAfter) return false;
  return true;
}

/** Retired: the item no longer applies after some month. */
export function isRetired(item: ItemLifeLike): boolean {
  return Boolean(item.retiredAfter);
}

/** Retired in a month (it applied before, not now). */
export function isRetiredBy(item: ItemLifeLike, month: string): boolean {
  return Boolean(item.retiredAfter && month > item.retiredAfter);
}

/** The "from this month onwards" changes in force in `month`, merged field by field. */
export function changeIn(changes: ItemPlanLike['changesFrom'], month: string): { amount?: number; dueDay?: number; itemKind?: ItemKind } | null {
  if (!changes) return null;
  const keys = Object.keys(changes)
    .filter((key) => key <= month)
    .sort();
  if (!keys.length) return null;
  return keys.reduce<{ amount?: number; dueDay?: number; itemKind?: ItemKind }>((merged, key) => ({ ...merged, ...changes[key] }), {});
}

export function planFor(item: ItemPlanLike, month: string): ItemPlan {
  const change = changeIn(item.changesFrom, month);
  const override = item.monthOverrides?.[month];
  const baseDay = item.dueDate && typeof item.dueDate.toDate === 'function' ? item.dueDate.toDate().getDate() : null;
  const overrideDay = override?.dueDate && typeof override.dueDate.toDate === 'function' ? override.dueDate.toDate().getDate() : null;
  return {
    amount: override?.amount ?? change?.amount ?? item.amount,
    dueDay: overrideDay ?? change?.dueDay ?? baseDay,
    kind: change?.itemKind ?? item.itemKind ?? null,
    isOverride: Boolean(override),
  };
}

/** The month keys after `month` in a yyyy-MM keyed record, for clearing them. */
export function keysAfter(record: Record<string, unknown> | null | undefined, month: string): string[] {
  return Object.keys(record ?? {}).filter((key) => /^\d{4}-\d{2}$/.test(key) && key > month);
}
