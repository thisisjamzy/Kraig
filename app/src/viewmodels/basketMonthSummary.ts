// One basket's figures for one month (brief 19 Dec 2026, basket edit,
// Task 1). Pure. The month note, the item rows, the Baskets list card and
// the item panel all read these; no screen adds up its own total.
//
// The month's lines come from the month budget (monthBudget.ts), which
// already decides, for every item, whether it applies to the month
// (isItemActiveIn, with a "just this month" plan counting as active) and
// what it plans (planFor), and from the income lines' own schedule
// (incomeLineItems.ts) for income. An item is active in the month exactly
// when it has a line; every other item of the basket is listed too, with
// its last plan, so a basket's page never hides anything.

import { lineTotals } from '@/src/shared/budget/basketTotals';

export { lineTotals };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** A month line of the basket, as the month budget gives it. */
export interface SummaryLine {
  itemId: string;
  name: string;
  planned: number;
  actual: number;
  transactionIds: string[];
  transferIds: string[];
}

/** One of the basket's stored items (or income lines), whatever the month. */
export interface SummaryStoredItem {
  id: string;
  name: string;
  /** Retired by this month (its last month is before it). */
  retired: boolean;
  /** Its plan in the month had it applied: planFor, or the income line's schedule. Display money. */
  lastPlan: number;
}

export interface SummaryItem {
  itemId: string;
  name: string;
  /** Has a plan this month. */
  active: boolean;
  /** Planned this month (0 when not active). */
  planned: number;
  /** Recorded against it this month (0 when not active: that money is unplanned). */
  actual: number;
  /** How many records count against it this month. */
  count: number;
  retired: boolean;
  /** Not active: the plan it would have, shown muted. Active: the month's plan. */
  lastPlan: number;
}

export interface BasketMonthSummary {
  planned: number;
  /** Recorded against its planned lines. */
  actual: number;
  /** Linked records counting against its planned lines. */
  count: number;
  /** Recorded against its items with no plan this month. */
  unplanned: number;
  unplannedCount: number;
  /** Active items first (in the budget's order), then the rest, retired last, each by name. */
  items: SummaryItem[];
}

export function basketMonthSummary(input: {
  lines: SummaryLine[];
  items: SummaryStoredItem[];
  offPlan: { amount: number; count: number };
}): BasketMonthSummary {
  const { planned, actual, count } = lineTotals(input.lines);
  // An item can have more than one line only in odd data; fold them.
  const byItem = new Map<string, SummaryItem>();
  for (const l of input.lines) {
    const seen = byItem.get(l.itemId);
    const count = l.transactionIds.length + l.transferIds.length;
    if (seen) {
      seen.planned = r2(seen.planned + l.planned);
      seen.actual = r2(seen.actual + l.actual);
      seen.count += count;
      seen.lastPlan = seen.planned;
      continue;
    }
    byItem.set(l.itemId, { itemId: l.itemId, name: l.name, active: true, planned: r2(l.planned), actual: r2(l.actual), count, retired: false, lastPlan: r2(l.planned) });
  }
  const others: SummaryItem[] = input.items
    .filter((i) => !byItem.has(i.id))
    .map((i) => ({ itemId: i.id, name: i.name, active: false, planned: 0, actual: 0, count: 0, retired: i.retired, lastPlan: r2(i.lastPlan) }))
    .sort((a, b) => Number(a.retired) - Number(b.retired) || a.name.localeCompare(b.name));
  return {
    planned,
    actual,
    count,
    unplanned: r2(input.offPlan.amount),
    unplannedCount: input.offPlan.count,
    items: [...byItem.values(), ...others],
  };
}
