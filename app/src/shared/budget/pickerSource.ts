// What Add transaction's link picker offers for each transaction type
// (fix: income basket picker, 19 Dec 2026). One helper, used everywhere:
//
//   Expense  -> Expense baskets and their items (a basket with no items
//               yet is listed last, muted, and can take its first item
//               right in the form).
//   Income   -> income lines (the 10 Dec migration archived Income
//               baskets and moved their plans to lines), grouped by the
//               basket they came from (legacyBucketId), else "Income".
//   Savings  -> savings goals (11 Dec: savings are goals, not baskets).
//   Transfer -> no picker: a transfer counts toward the month's Money to
//               move line for its pair of wallets by itself.
//
// Items of another type in a live basket that a type could link to before
// (an item with an income category in an Expense basket, say) are still
// offered, beside these.

import { plannedGroups, pickerMonthName, type PickerGroup } from './pickerGroups';

export type PickerTxType = 'expense' | 'income' | 'savings' | 'transfer';
export type PickerSource = 'baskets' | 'incomeLines' | 'goals' | 'moves';

export function pickerSourceFor(type: PickerTxType): PickerSource {
  if (type === 'income') return 'incomeLines';
  if (type === 'savings') return 'goals';
  if (type === 'transfer') return 'moves';
  return 'baskets';
}

/** The tag on a basket with nothing in it yet. */
export const NO_ITEMS_TAG = 'No items yet';

/** The first option's value prefix for a group of income lines. */
export const INCOME_GROUP = 'income:';
/** The option value of a savings goal. */
export const GOAL_CHOICE = 'goal:';

/** Said above "+ New ..." when there is truly nothing to pick. */
export function emptyPickerNote(type: PickerTxType): string | null {
  if (type === 'income') return 'No income baskets yet';
  if (type === 'savings') return 'No savings goals yet';
  if (type === 'expense') return 'No expense baskets yet';
  return null;
}

/** "+ New ..." for the type: made in the form (basket) or on its own page. */
export function newChoiceFor(type: PickerTxType): { label: string; href: string | null } | null {
  if (type === 'expense') return { label: '+ New basket', href: null };
  if (type === 'income') return { label: '+ New income', href: '/budget/income/new' };
  if (type === 'savings') return { label: '+ New goal', href: '/budget/savings/new' };
  return null;
}

/* Income lines. */

export interface IncomeLineLike {
  id: string;
  name: string;
  archived: boolean;
  legacyBucketId: string | null;
}

export interface IncomePick {
  id: string;
  name: string;
  /** Its group's option value (INCOME_GROUP + basket id, or + ''). */
  group: string;
  groupName: string;
  /** The basket it came from, so a receipt links the way past ones did. */
  legacyBucketId: string | null;
  planned: boolean;
}

/**
 * Live income lines, grouped by the basket they came from where it has a
 * name, otherwise under "Income". `expected` is the line's own schedule
 * for the month (expectedIn); more than 0 is planned.
 */
export function incomePicks<L extends IncomeLineLike>(lines: L[], basketNames: Map<string, string>, expected: (line: L) => number): IncomePick[] {
  return lines
    .filter((l) => !l.archived && !l.id.startsWith('debt:'))
    .map((l) => {
      const named = l.legacyBucketId ? basketNames.get(l.legacyBucketId) : undefined;
      return {
        id: l.id,
        name: l.name,
        group: INCOME_GROUP + (named ? l.legacyBucketId : ''),
        groupName: named ?? 'Income',
        legacyBucketId: l.legacyBucketId,
        planned: expected(l) > 0,
      };
    })
    .sort((a, b) => (a.groupName === 'Income' ? 1 : 0) - (b.groupName === 'Income' ? 1 : 0) || a.groupName.localeCompare(b.groupName) || a.name.localeCompare(b.name));
}

/** One choice per group: planned when any of its lines is. */
export function incomeGroups(picks: IncomePick[]): { id: string; name: string; planned: boolean }[] {
  const byId = new Map<string, { id: string; name: string; planned: boolean }>();
  for (const p of picks) {
    const g = byId.get(p.group) ?? { id: p.group, name: p.groupName, planned: false };
    g.planned ||= p.planned;
    byId.set(p.group, g);
  }
  return [...byId.values()];
}

/* Savings goals. */

export interface GoalLike {
  id: string;
  name: string;
  walletId: string;
  archived?: boolean;
  sources?: unknown[] | null;
}

/** Live goals; planned when something is set to pay into it each month. */
export function goalPicks(goals: GoalLike[]): { id: string; value: string; name: string; walletId: string; planned: boolean }[] {
  return goals
    .filter((g) => !g.archived)
    .map((g) => ({ id: g.id, value: GOAL_CHOICE + g.id, name: g.name, walletId: g.walletId, planned: (g.sources?.length ?? 0) > 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/* Expense baskets with nothing in them yet. */

/** Live Expense baskets with no items of this type, by name. */
export function emptyBaskets(baskets: { id: string; name: string; type?: string | null; archived?: boolean }[], withItems: Set<string>): { id: string; name: string }[] {
  return baskets
    .filter((b) => !b.archived && (b.type ?? 'Expense') === 'Expense' && !withItems.has(b.id))
    .map((b) => ({ id: b.id, name: b.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The basket list: planned, then not planned, then any basket with nothing
 * in it yet as its own muted group at the end.
 */
export function basketPickerGroups<T extends { id: string; name: string; planned: boolean }>(
  baskets: T[],
  empty: { id: string; name: string }[],
  month: string,
  today: Date = new Date()
): PickerGroup[] {
  const groups = plannedGroups(baskets, month, (b) => b.planned, (b) => ({ value: b.id, label: b.name }), today);
  if (empty.length) groups.push({ label: 'No items yet', options: empty.map((b) => ({ value: b.id, label: b.name, tag: NO_ITEMS_TAG })) });
  return groups;
}

/* The inline "Add an item to <Basket>" step. */

export type NewItemScope = 'month' | 'future';

export function scopeOptions(month: string, today: Date = new Date()): { value: NewItemScope; label: string }[] {
  const name = pickerMonthName(month, today);
  return [
    { value: 'month', label: `Just ${name}` },
    { value: 'future', label: `From ${name} onwards` },
  ];
}

/** Just the month: a one-off on the date. From then on: monthly from the date. */
export function newItemSchedule(scope: NewItemScope): { recurrence: { frequency: 'Once' | 'Monthly'; interval: 1 } } {
  return { recurrence: { frequency: scope === 'month' ? 'Once' : 'Monthly', interval: 1 } };
}

/* Notes under the picker. */

/** An income line not expected in the month: still received on it, never blocked. */
export function lineNotPlannedNote(lineName: string, month: string, today: Date = new Date()): string {
  return `${lineName} is not expected in ${pickerMonthName(month, today)}. It is still recorded as received on ${lineName}.`;
}

/** The same while only the group is chosen. */
export function linesNotPlannedNote(groupName: string, month: string, today: Date = new Date()): string {
  return `Nothing in ${groupName} is expected in ${pickerMonthName(month, today)}.`;
}

/** Under a transfer between two wallets with a Money to move line that month. */
export function moveNote(
  move: { fromWalletId: string; toWalletId: string; total: number; moved: number },
  month: string,
  walletName: (id: string) => string,
  today: Date = new Date()
): string {
  const n = (x: number) => Math.round(x).toLocaleString('en-US');
  return `Counts toward ${pickerMonthName(month, today)}'s money to move from ${walletName(move.fromWalletId)} to ${walletName(move.toWalletId)}: ${n(move.moved)} of ${n(move.total)} moved.`;
}
