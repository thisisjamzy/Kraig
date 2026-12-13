// Funding: which planned income line pays for each basket item, per month,
// and what each line brings in against what is planned from it. Pure;
// tested in test/funding.test.ts and test/incomeLinks.test.ts.
//
// Brief "income links", 7 Dec 2026 (replacing Part 1 of "funding and
// planned debt", 2 Dec 2026). The link lives on the ITEM:
//
//   funding: [{ lineId, amount }]   amount null = the whole plan (or what
//                                   is left of it after the other entries)
//
// and follows the never-rewrite-history rule like the amount and due day:
//   - "From <month> onwards": changesFrom[month].funding
//   - "Just <month>":         fundingOverrides[month]
// (the 2 Dec build stores planHistory as changesFrom and planOverrides as
// monthOverrides; funding gets its own override record because
// monthOverrides entries are written whole by the amount editors).
//
// An empty list means "not linked" on purpose. A missing one falls back to
// what older data said, so nothing linked before stops counting:
//   1. the item's own fundingLineId (2 Dec 2026, an item moved to a line);
//   2. its basket's fundingLineId (2 Dec 2026, a whole basket funded);
//   3. an automation waiting for one income line;
//   4. a basket whose default "paid from" is an income line.
// A basket's defaultLineId (7 Dec 2026) only starts NEW items linked; it is
// never read here.

import { planFor, type ItemPlanLike } from './itemLife';
import type { FundingEntry, ItemKind } from '@/src/shared/firestore/types';
import type { ItemMonth, MonthBudget } from './monthBudget';

export type { FundingEntry };

export type FundingItem = {
  funding?: FundingEntry[] | null;
  fundingOverrides?: Record<string, FundingEntry[] | null> | null;
  changesFrom?: Record<string, { amount?: number; dueDay?: number; itemKind?: ItemKind; funding?: FundingEntry[] | null }> | null;
  /** Legacy (2 Dec 2026): an item moved onto a line. */
  fundingLineId?: string | null;
  automation?: { trigger?: 'due' | 'income' | 'any_income'; incomeItemId?: string | null } | null;
};
export type FundingBasket = {
  /** 7 Dec 2026: the line new items start linked to. Not read for existing items. */
  defaultLineId?: string | null;
  /** Legacy (2 Dec 2026): the whole basket funded by one line. */
  fundingLineId?: string | null;
  defaultPaidFrom?: string | null;
  type?: string | null;
} | null | undefined;

/** A month's link with the amount filled in. */
export interface FundingShare {
  lineId: string;
  amount: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const OUTFLOW = new Set(['Expense', 'Savings', 'Transfer']);

/** The line a legacy (pre 7 Dec) record links the item to, if any. */
export function legacyLine(item: FundingItem, basket: FundingBasket): string | null {
  if (item.fundingLineId) return item.fundingLineId;
  if (basket?.fundingLineId) return basket.fundingLineId;
  if (item.automation?.trigger === 'income' && item.automation.incomeItemId) return item.automation.incomeItemId;
  if (basket?.defaultPaidFrom?.startsWith('income:')) return basket.defaultPaidFrom.slice(7);
  return null;
}

/**
 * The stored entries in force in `month`, amounts as stored: that month's
 * own override, else the latest "from onwards" change, else the item's
 * own list, else the legacy link. Income items are never linked.
 */
export function storedFundingIn(item: FundingItem, month: string, basket?: FundingBasket): FundingEntry[] {
  if (basket?.type === 'Income') return [];
  const override = item.fundingOverrides?.[month];
  if (item.fundingOverrides && month in item.fundingOverrides) return clean(override);
  const keys = Object.keys(item.changesFrom ?? {})
    .filter((key) => key <= month && item.changesFrom![key] && 'funding' in item.changesFrom![key])
    .sort();
  if (keys.length) return clean(item.changesFrom![keys[keys.length - 1]].funding);
  if (Array.isArray(item.funding)) return clean(item.funding);
  const legacy = legacyLine(item, basket);
  return legacy ? [{ lineId: legacy, amount: null }] : [];
}

/**
 * Loans as sources (money planning brief 3.3). A loan's money is never an
 * income line: an item it pays for stores `{ debtId, amount }`. Read here,
 * the one place stored entries come in, it becomes the key `debt:<id>` in
 * `lineId`, so no income lookup ever finds it; fundingPatch and
 * toStoredFunding turn it back into `{ debtId }` when it is saved.
 * logic/funding.ts's fundingSource tells the two kinds apart.
 */
export const DEBT_KEY_PREFIX = 'debt:';
export const debtFundingKey = (debtId: string) => `${DEBT_KEY_PREFIX}${debtId}`;
export const isDebtKey = (lineId: string | null | undefined): boolean => Boolean(lineId?.startsWith(DEBT_KEY_PREFIX));
export const debtIdOfKey = (lineId: string): string | null => (isDebtKey(lineId) ? lineId.slice(DEBT_KEY_PREFIX.length) : null);

/**
 * The key a debt's "pays for" uses: its old Debt financing line while it
 * still has one (planned before 11 Dec 2026, not yet migrated), else its own.
 */
export function debtLineKey(debt: { id: string; incomeLineId?: string | null; fundingMovedAt?: unknown }): string {
  return debt.incomeLineId && !debt.fundingMovedAt ? debt.incomeLineId : debtFundingKey(debt.id);
}

/** A basket's default source as saved: a loan goes in defaultDebtId, income in defaultLineId. */
export function basketDefaultFields(key: string | null): { defaultLineId: string | null; defaultDebtId: string | null } {
  const debtId = key ? debtIdOfKey(key) : null;
  return debtId ? { defaultLineId: null, defaultDebtId: debtId } : { defaultLineId: key, defaultDebtId: null };
}

/** A basket's default source as the app keys it (its 2 Dec 2026 fundingLineId last). */
export function basketDefaultKey(b: { defaultDebtId?: string | null; defaultLineId?: string | null; fundingLineId?: string | null } | null | undefined): string | null {
  if (!b) return null;
  return b.defaultDebtId ? debtFundingKey(b.defaultDebtId) : (b.defaultLineId ?? b.fundingLineId ?? null);
}

/** As stored: `{ lineId, amount }` for income, `{ debtId, amount }` for a loan. */
export type StoredFundingEntry = { lineId: string; amount: number | null } | { debtId: string; amount: number | null };

export function toStoredFunding(entries: FundingEntry[]): StoredFundingEntry[] {
  return entries.map((e) => {
    const amount = e.amount === null ? null : r2(e.amount);
    const debtId = debtIdOfKey(e.lineId);
    return debtId ? { debtId, amount } : { lineId: e.lineId, amount };
  });
}

function clean(list: (FundingEntry | StoredFundingEntry)[] | null | undefined): FundingEntry[] {
  return (list ?? [])
    .map((e) => {
      const raw = e as { lineId?: unknown; debtId?: unknown; amount?: unknown };
      const lineId = typeof raw.debtId === 'string' && raw.debtId ? debtFundingKey(raw.debtId) : typeof raw.lineId === 'string' ? raw.lineId : '';
      return { lineId, amount: typeof raw.amount === 'number' && raw.amount >= 0 ? raw.amount : null };
    })
    .filter((e) => e.lineId);
}

/**
 * Fills the amounts in: entries with an amount keep it; the first entry
 * without one takes what is left of `planned` (never below zero); any
 * further entry without one gets nothing. Entries of the same line merge.
 */
export function fillShares(entries: FundingEntry[], planned: number, convert: (n: number) => number = (n) => n): FundingShare[] {
  const fixed = entries.reduce((s, e) => s + (e.amount === null ? 0 : convert(e.amount)), 0);
  let rest = Math.max(0, planned - fixed);
  const out = new Map<string, number>();
  for (const e of entries) {
    let amount: number;
    if (e.amount === null) {
      amount = rest;
      rest = 0;
    } else amount = convert(e.amount);
    out.set(e.lineId, r2((out.get(e.lineId) ?? 0) + amount));
  }
  return [...out].map(([lineId, amount]) => ({ lineId, amount }));
}

/**
 * The month's links with their amounts. `planned` defaults to the item's
 * plan for the month (planFor); the month budget passes its own figure (in
 * the display currency, with weekly items' occurrences counted) and a
 * converter for stored amounts.
 */
export function fundingFor(
  item: FundingItem & Partial<ItemPlanLike>,
  month: string,
  opts: { planned?: number; basket?: FundingBasket; convert?: (n: number) => number } = {}
): FundingShare[] {
  const planned = opts.planned ?? (typeof item.amount === 'number' ? planFor(item as ItemPlanLike, month).amount : 0);
  return fillShares(storedFundingIn(item, month, opts.basket), planned, opts.convert);
}

/** The line with the biggest share, for single-line readers (Ready to pay, transfers). */
export function primaryLine(shares: FundingShare[]): string | null {
  if (!shares.length) return null;
  return [...shares].sort((a, b) => b.amount - a.amount)[0].lineId;
}

/** Planned but not linked to any line: what the shares leave of the plan. */
export function unlinkedPart(shares: FundingShare[], planned: number): number {
  return r2(Math.max(0, planned - shares.reduce((s, e) => s + e.amount, 0)));
}

/** A split: more than one line, or one line with a set amount. */
export function isSplit(entries: FundingEntry[]): boolean {
  return entries.length > 1 || (entries.length === 1 && entries[0].amount !== null);
}

/** "Whatever is left": the line's expected amount less everything else linked to it, never below zero. */
export function remainderAmount(expected: number, othersLinked: number): number {
  return r2(Math.max(0, expected - othersLinked));
}

/**
 * Percentage entry: "5%" of the line's expected amount becomes an amount
 * on save. Returns the amount and the line shown before saving ("5% of
 * 200,000 = 10,000"), or null when the text is not a percentage. Only the
 * amount is ever stored.
 */
export function percentToAmount(text: string, base: number, fmt: (n: number) => string = (n) => Math.round(n).toLocaleString('en-US')): { amount: number; note: string } | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*%\s*$/.exec(text);
  if (!m) return null;
  const pct = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(pct) || pct < 0) return null;
  const amount = Math.round((pct / 100) * base * 100) / 100;
  return { amount, note: `${m[1]}% of ${fmt(base)} = ${fmt(amount)}` };
}

// ---------------------------------------------------------------------------
// The month view: per income line, what is planned from it.

export interface FundingUse {
  bucketId: string;
  bucketName: string;
  itemId: string;
  name: string;
  type: ItemMonth['type'];
  /** The share of the item's plan this month from this line. */
  amount: number;
  /** The line's "whatever is left" item. */
  remainder: boolean;
  /** Linked with other lines too. */
  split: boolean;
}

export interface FundingRow {
  lineId: string;
  name: string;
  bucketId: string;
  bucketName: string;
  subtype: ItemMonth['incomeSubtype'];
  /** Expected wallet. */
  accountId: string | null;
  /** What the line brings in this month (planned). */
  expected: number;
  /** Received so far this month. */
  received: number;
  /** Planned outflow this month linked to it. */
  assigned: number;
  /** expected - assigned: not yet planned when positive, over-planned when negative. */
  free: number;
  over: boolean;
  /** Linked items, basket before item, in basket then item order; the remainder last. */
  uses: FundingUse[];
  /** The split by type, for reporting. */
  byType: { Expense: number; Savings: number; Transfer: number };
  /** The line's expected date this month. */
  due: Date | null;
  remainderItemId: string | null;
}

export interface FundingView {
  rows: FundingRow[];
  /** Planned outflow this month linked to no line (or to a line with nothing this month). */
  unfunded: number;
  unfundedBuckets: { bucketId: string; bucketName: string; amount: number }[];
  unfundedItems: { bucketId: string; bucketName: string; itemId: string; name: string; amount: number }[];
  /** At least one item is linked (the warnings only fire then). */
  inUse: boolean;
}

/**
 * The month's funding from the month budget (monthBudget.ts fills each
 * entry's `funding` through fundingFor, and works the remainder items out):
 * one row per income line active in the month, and what has no line.
 */
export function fundingView(budget: Pick<MonthBudget, 'items'>): FundingView {
  const rows = new Map<string, FundingRow>();
  for (const l of budget.items) {
    if (l.type !== 'Income') continue;
    rows.set(l.itemId, {
      lineId: l.itemId,
      name: l.name,
      bucketId: l.bucketId,
      bucketName: l.bucketName,
      subtype: l.incomeSubtype,
      accountId: l.accountId,
      expected: r2(l.planned),
      received: r2(l.actual),
      assigned: 0,
      free: 0,
      over: false,
      uses: [],
      byType: { Expense: 0, Savings: 0, Transfer: 0 },
      due: l.due,
      remainderItemId: l.remainderItemId ?? null,
    });
  }
  let unfunded = 0;
  let inUse = false;
  const unfundedBy = new Map<string, { bucketId: string; bucketName: string; amount: number }>();
  const unfundedItems: FundingView['unfundedItems'] = [];
  const noteUnfunded = (entry: ItemMonth, amount: number) => {
    if (amount <= 0.004) return;
    unfunded += amount;
    const u = unfundedBy.get(entry.bucketId) ?? { bucketId: entry.bucketId, bucketName: entry.bucketName, amount: 0 };
    u.amount += amount;
    unfundedBy.set(entry.bucketId, u);
    unfundedItems.push({ bucketId: entry.bucketId, bucketName: entry.bucketName, itemId: entry.itemId, name: entry.name, amount: r2(amount) });
  };
  for (const entry of budget.items) {
    if (!OUTFLOW.has(entry.type)) continue;
    const shares = entry.funding ?? [];
    if (shares.length) inUse = true;
    let linked = 0;
    for (const s of shares) {
      const row = rows.get(s.lineId);
      if (!row) continue; // A line with nothing this month (a one-off in another month).
      linked += s.amount;
      row.assigned += s.amount;
      if (entry.type !== 'Income') row.byType[entry.type as 'Expense' | 'Savings' | 'Transfer'] += s.amount;
      row.uses.push({
        bucketId: entry.bucketId,
        bucketName: entry.bucketName,
        itemId: entry.itemId,
        name: entry.name,
        type: entry.type,
        amount: r2(s.amount),
        remainder: entry.remainderOf === s.lineId,
        split: shares.length > 1,
      });
    }
    noteUnfunded(entry, r2(entry.planned - linked));
  }
  const out = [...rows.values()].map((row) => {
    const assigned = r2(row.assigned);
    const uses = [...row.uses].sort((a, b) => Number(a.remainder) - Number(b.remainder) || a.bucketName.localeCompare(b.bucketName) || a.name.localeCompare(b.name));
    return {
      ...row,
      assigned,
      free: r2(row.expected - assigned),
      over: assigned > row.expected + 0.5,
      uses,
      byType: { Expense: r2(row.byType.Expense), Savings: r2(row.byType.Savings), Transfer: r2(row.byType.Transfer) },
    };
  });
  out.sort((a, b) => b.expected - a.expected || a.name.localeCompare(b.name));
  return {
    rows: out,
    unfunded: r2(unfunded),
    unfundedBuckets: [...unfundedBy.values()].map((u) => ({ ...u, amount: r2(u.amount) })).sort((a, b) => b.amount - a.amount),
    unfundedItems: unfundedItems.sort((a, b) => a.bucketName.localeCompare(b.bucketName) || a.name.localeCompare(b.name)),
    inUse,
  };
}

/** "200,000 expected. 180,000 planned. 20,000 not yet planned." */
export function fundingSentence(row: Pick<FundingRow, 'expected' | 'assigned'>, fmt: (n: number) => string): { text: string; warning: string | null } {
  const free = r2(row.expected - row.assigned);
  const text = `${fmt(row.expected)} expected. ${fmt(row.assigned)} planned.${free > 0.5 ? ` ${fmt(free)} not yet planned.` : ''}`;
  const warning = free < -0.5 ? `Planned ${fmt(-free)} more than this brings in` : null;
  return { text, warning };
}

/** Expenses, Savings, Transfers and Not yet planned, each with its share of the expected amount. */
export function typeSplit(row: Pick<FundingRow, 'expected' | 'byType' | 'free'>): { key: 'Expense' | 'Savings' | 'Transfer' | 'free'; label: string; amount: number; percent: number }[] {
  const total = Math.max(row.expected, row.byType.Expense + row.byType.Savings + row.byType.Transfer);
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
  const free = Math.max(0, row.free);
  return [
    { key: 'Expense' as const, label: 'Expenses', amount: row.byType.Expense, percent: pct(row.byType.Expense) },
    { key: 'Savings' as const, label: 'Savings', amount: row.byType.Savings, percent: pct(row.byType.Savings) },
    { key: 'Transfer' as const, label: 'Transfers', amount: row.byType.Transfer, percent: pct(row.byType.Transfer) },
    { key: 'free' as const, label: 'Not yet planned', amount: r2(free), percent: pct(free) },
  ];
}

// ---------------------------------------------------------------------------
// Writing a link change without rewriting history (the write side is
// shared/firestore/funding.ts; this decides the fields).

export type LinkScope = 'month' | 'future';

/**
 * The fields to set and remove to give an item `entries` in `month`:
 *   - an item that never repeats has one month: its own list changes;
 *   - "Just <month>": that month's override;
 *   - "From <month> onwards": a dated change, and that month's own
 *     override goes (it would hide the change), like the amount editor.
 * An empty list stores "not linked" on purpose.
 */
export function fundingPatch(month: string, entries: FundingEntry[], scope: LinkScope, recurring: boolean, existingChange?: Record<string, unknown> | null): { set: Record<string, unknown>; remove: string[] } {
  const list = toStoredFunding(entries);
  if (!recurring) return { set: { funding: list }, remove: [] };
  if (scope === 'month') return { set: { [`fundingOverrides.${month}`]: list }, remove: [] };
  return { set: { [`changesFrom.${month}`]: { ...(existingChange ?? {}), funding: list } }, remove: [`fundingOverrides.${month}`] };
}

/** Adds (or moves) one line to an item's entries: Move here replaces them, Split keeps them and adds this one with an amount. */
export function withLine(entries: FundingEntry[], lineId: string, how: 'link' | 'move' | 'split', amount: number | null = null): FundingEntry[] {
  if (how === 'move' || !entries.length) return [{ lineId, amount: how === 'split' ? amount : null }];
  if (how === 'link') return entries.some((e) => e.lineId === lineId) ? entries : [{ lineId, amount: null }];
  const others = entries.filter((e) => e.lineId !== lineId);
  return [...others, { lineId, amount }];
}

// ---------------------------------------------------------------------------
// What is left unplanned on a line, and whether a link fits in it (owner,
// 7 Dec 2026): an expense can never be linked to an income for more than
// what that income still has unplanned.

/** Room on a line for one item: its money not yet planned, plus what this item already takes from it. */
export function lineRoom(free: number, alreadyOnLine: number): number {
  return r2(Math.max(0, free) + Math.max(0, alreadyOnLine));
}

/**
 * The first line a set of links asks more of than it has left, or null
 * when they all fit. `lines` gives each line's free amount this month
 * (expected less planned; a line with nothing this month has none);
 * `current` is what the item takes from each line now (its own share
 * already counts in `free`).
 */
export function fundingOverLine(
  entries: FundingEntry[],
  planned: number,
  lines: { lineId: string; name: string; free: number; active: boolean }[],
  current: FundingShare[] = []
): { lineId: string; name: string; room: number; asked: number } | null {
  for (const s of fillShares(entries, planned)) {
    const line = lines.find((l) => l.lineId === s.lineId);
    const room = line && line.active ? lineRoom(line.free, current.find((c) => c.lineId === s.lineId)?.amount ?? 0) : 0;
    if (s.amount > room + 0.5) return { lineId: s.lineId, name: line?.name ?? 'This income', room, asked: s.amount };
  }
  return null;
}
