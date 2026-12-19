// What "Plan for <Month>" and "Change amount" write to a basket item
// (brief 19 Dec 2026, basket edit, Tasks 3.3 and 3.4). Pure: the Firestore
// helper (bucketBudget.ts planItem) turns it into one update. History is
// never rewritten:
//
// - "Just <month>": that month's own plan (monthOverrides), and the month
//   is no longer skipped. The item applies to that month whatever its
//   range or schedule says (itemLife.ts isItemActiveIn).
// - "From <month> onwards": a retired item is restored, one that starts
//   later starts that month, and a repeating item's plan changes from that
//   month (changesFrom). A one-off item moves to that month. If the
//   schedule still gives it no date that month (a yearly item, say), the
//   month gets its own plan too, so it is planned there as asked.

import { itemOccurrenceDetail, type BudgetItemLike } from './monthBudget';
import { itemRepeats } from './bucketProgress';
import type { CadenceBasket } from './cadence';

export type PlanScope = 'month' | 'future';

export interface PlanPatch {
  month: string;
  /** Field paths to set. Dates are JS Dates (the helper stores Timestamps). */
  set: Record<string, unknown>;
  /** Field paths to delete. */
  clear: string[];
  /** Take the month out of excludedMonths. */
  unskip: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function dayIn(month: string, day: number): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, Math.min(Math.max(1, day), new Date(y, m, 0).getDate()));
}

export function planPatch(item: BudgetItemLike, month: string, plan: { amount: number; dueDay: number | null }, scope: PlanScope, bucket?: CadenceBasket | null): PlanPatch {
  const amount = r2(plan.amount);
  const currentDay = item.dueDate ? item.dueDate.toDate().getDate() : null;
  const day = plan.dueDay ?? currentDay;
  const due = day ? dayIn(month, day) : null;
  const override = { amount, ...(due ? { dueDate: due } : {}) };
  if (scope === 'month') return { month, set: { [`monthOverrides.${month}`]: override }, clear: [], unskip: true };

  const set: Record<string, unknown> = {};
  const clear: string[] = [`monthOverrides.${month}`];
  if (item.retiredAfter && item.retiredAfter < month) clear.push('retiredAfter');
  if (item.activeFrom && item.activeFrom > month) set.activeFrom = month;
  if (!itemRepeats(item as never, bucket)) {
    // A one-off: it moves to this month.
    set.amount = amount;
    set.dueDate = due ?? dayIn(month, 1);
    return { month, set, clear, unskip: true };
  }
  set[`changesFrom.${month}`] = { ...(item.changesFrom?.[month] ?? {}), amount, ...(plan.dueDay ? { dueDay: plan.dueDay } : {}) };
  // Would the schedule give it a date this month once changed?
  const after = {
    ...item,
    retiredAfter: clear.includes('retiredAfter') ? null : item.retiredAfter,
    activeFrom: (set.activeFrom as string | undefined) ?? item.activeFrom,
    excludedMonths: (item.excludedMonths ?? []).filter((m) => m !== month),
    changesFrom: { ...(item.changesFrom ?? {}), [month]: set[`changesFrom.${month}`] as { amount: number } },
    monthOverrides: Object.fromEntries(Object.entries(item.monthOverrides ?? {}).filter(([k]) => k !== month)),
  } as BudgetItemLike;
  if (!itemOccurrenceDetail(after, month, bucket)) {
    set[`monthOverrides.${month}`] = override;
    clear.shift();
  }
  return { month, set, clear, unskip: true };
}
