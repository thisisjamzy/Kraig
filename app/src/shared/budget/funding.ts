// Funding (brief "funding and planned debt", 2 Dec 2026, Part 1): which
// planned income line pays for each basket and item, and per month what
// each line brings in against what is assigned to it. Pure; tested in
// test/funding.test.ts.
//
// A basket is funded by one income line (FirestoreBucket.fundingLineId);
// an item can be moved to another (its own fundingLineId). Older data said
// the same thing another way, and still counts: an item whose automation
// waits for one income line, and a basket whose default "paid from" is an
// income line ('income:<itemId>').

import type { ItemMonth, MonthBudget } from './monthBudget';

export type FundingItem = {
  fundingLineId?: string | null;
  automation?: { trigger?: 'due' | 'income' | 'any_income'; incomeItemId?: string | null } | null;
};
export type FundingBasket = { fundingLineId?: string | null; defaultPaidFrom?: string | null; type?: string | null } | null | undefined;

/** The income line that pays for the item: its own, else its basket's, else none. */
export function fundingFor(item: FundingItem, basket: FundingBasket): string | null {
  if (basket?.type === 'Income') return null;
  if (item.fundingLineId) return item.fundingLineId;
  if (basket?.fundingLineId) return basket.fundingLineId;
  if (item.automation?.trigger === 'income' && item.automation.incomeItemId) return item.automation.incomeItemId;
  if (basket?.defaultPaidFrom?.startsWith('income:')) return basket.defaultPaidFrom.slice(7);
  return null;
}

/** Where the item's source comes from, for "Salary, from the basket". */
export function fundingOrigin(item: FundingItem, basket: FundingBasket): 'item' | 'basket' | null {
  const line = fundingFor(item, basket);
  if (!line) return null;
  if (item.fundingLineId || (item.automation?.trigger === 'income' && item.automation.incomeItemId === line && !basket?.fundingLineId)) return 'item';
  return 'basket';
}

export interface FundingUse {
  bucketId: string;
  bucketName: string;
  /** Set when the item is funded on its own (an override), not through its basket. */
  itemId: string | null;
  name: string;
  amount: number;
}

export interface FundingRow {
  lineId: string;
  name: string;
  bucketId: string;
  bucketName: string;
  subtype: ItemMonth['incomeSubtype'];
  /** What the line brings in this month (planned). */
  expected: number;
  /** Received so far this month. */
  received: number;
  /** Planned outflow this month funded by it. */
  assigned: number;
  /** expected - assigned: free when positive, short when negative. */
  free: number;
  over: boolean;
  uses: FundingUse[];
  /** The line's expected date this month. */
  due: Date | null;
}

export interface FundingView {
  rows: FundingRow[];
  /** Planned outflow this month with no funding source. */
  unfunded: number;
  unfundedBuckets: { bucketId: string; bucketName: string; amount: number }[];
  /** At least one basket or item has a funding source (the warnings only fire then). */
  inUse: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const OUTFLOW = new Set(['Expense', 'Savings', 'Transfer']);

/**
 * The month's funding: one row per income line active in the month, and
 * what has no source. Amounts are the month's plan (monthBudget.ts, which
 * reads itemLife.ts's isItemActiveIn and planFor), display currency.
 */
export function fundingView(
  budget: Pick<MonthBudget, 'items'>,
  itemsById: Map<string, FundingItem>,
  bucketsById: Map<string, NonNullable<FundingBasket> & { name?: string }>
): FundingView {
  const lines = budget.items.filter((i) => i.type === 'Income');
  const rows = new Map<string, FundingRow>();
  for (const l of lines) {
    rows.set(l.itemId, {
      lineId: l.itemId,
      name: l.name,
      bucketId: l.bucketId,
      bucketName: l.bucketName,
      subtype: l.incomeSubtype,
      expected: r2(l.planned),
      received: r2(l.actual),
      assigned: 0,
      free: 0,
      over: false,
      uses: [],
      due: l.due,
    });
  }
  let unfunded = 0;
  let inUse = false;
  const unfundedBy = new Map<string, { bucketId: string; bucketName: string; amount: number }>();
  for (const entry of budget.items) {
    if (!OUTFLOW.has(entry.type)) continue;
    const item = itemsById.get(entry.itemId) ?? {};
    const basket = bucketsById.get(entry.bucketId);
    const line = fundingFor(item, basket);
    const amount = entry.planned;
    if (line) inUse = true;
    const row = line ? rows.get(line) : undefined;
    if (!row) {
      // No source, or a source with nothing planned this month.
      unfunded += amount;
      const u = unfundedBy.get(entry.bucketId) ?? { bucketId: entry.bucketId, bucketName: entry.bucketName, amount: 0 };
      u.amount += amount;
      unfundedBy.set(entry.bucketId, u);
      continue;
    }
    row.assigned += amount;
    const own = fundingOrigin(item, basket) === 'item';
    const existing = own ? undefined : row.uses.find((u) => u.bucketId === entry.bucketId && u.itemId === null);
    if (existing) existing.amount += amount;
    else row.uses.push({ bucketId: entry.bucketId, bucketName: entry.bucketName, itemId: own ? entry.itemId : null, name: own ? entry.name : entry.bucketName, amount });
  }
  const out = [...rows.values()].map((row) => {
    const assigned = r2(row.assigned);
    return { ...row, assigned, free: r2(row.expected - assigned), over: assigned > row.expected + 0.5, uses: row.uses.map((u) => ({ ...u, amount: r2(u.amount) })) };
  });
  out.sort((a, b) => b.expected - a.expected || a.name.localeCompare(b.name));
  return {
    rows: out,
    unfunded: r2(unfunded),
    unfundedBuckets: [...unfundedBy.values()].map((u) => ({ ...u, amount: r2(u.amount) })).sort((a, b) => b.amount - a.amount),
    inUse,
  };
}

/** "Salary: 600,000 expected. 520,000 assigned. 80,000 not yet assigned." */
export function fundingSentence(row: Pick<FundingRow, 'name' | 'expected' | 'assigned'>, fmt: (n: number) => string, words: { expected?: string; assigned?: string } = {}): { text: string; warning: string | null } {
  const free = r2(row.expected - row.assigned);
  const text = `${row.name}: ${fmt(row.expected)} ${words.expected ?? 'expected'}. ${fmt(row.assigned)} ${words.assigned ?? 'assigned'}.${free > 0.5 ? ` ${fmt(free)} not yet assigned.` : ''}`;
  const warning = free < -0.5 ? `Assigned ${fmt(-free)} more than this line brings in.` : null;
  return { text, warning };
}
