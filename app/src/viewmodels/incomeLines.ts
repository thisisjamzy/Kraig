// Income lines (money planning brief, revision 4, section 3): their own
// list, not items in Income baskets. Pure: progress for a month, returns
// on an investment, the borrowing check every income total uses, and the
// mapping from an old Income basket item (used by getIncomeLine and the
// migration). Tested in test/incomeLines.test.ts.

import type { IncomeLineKind } from '@/src/shared/firestore/types';

export interface IncomeLineView {
  id: string;
  name: string;
  kind: IncomeLineKind;
  mode: 'lump_sum' | 'trickle';
  amount: number;
  trickleEvery: 'day' | 'week' | null;
  trickleAmount: number | null;
  cadence: string | null;
  expectedOn: Date | null;
  walletId: string | null;
  currency: string | null;
  linkedExpenseId: string | null;
  /** True while it is still read from its old Income basket item. */
  legacy: boolean;
  legacyBucketId: string | null;
  archived: boolean;
  /** "From <month> onwards" plan changes (for trickle: the trickle amount). */
  changesFrom?: Record<string, { amount: number }>;
  /** "Just <month>" plans: the month's whole expected amount. */
  monthOverrides?: Record<string, { amount: number }>;
}

/** A transaction as income totals see it. */
export interface IncomeTx {
  amount: number;
  date: Date;
  forMonth?: string | null;
  type?: string | null;
  incomeSubtype?: string | null;
  /** The income line it was recorded against. */
  lineId?: string | null;
  /** Borrowed money: the debt it belongs to. */
  debtId?: string | null;
}

export const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/**
 * Loan money arriving (3.3): never income. Today's records are Income
 * transactions marked debt_financing; the brief's own type is borrowing.
 */
export function isBorrowing(tx: { type?: string | null; incomeSubtype?: string | null }): boolean {
  return tx.type === 'borrowing' || tx.incomeSubtype === 'debt_financing';
}

/** The month a transaction counts for: its forMonth, else its date's month (section 2). */
export function countsFor(tx: { date: Date; forMonth?: string | null }): string {
  return tx.forMonth || monthOf(tx.date);
}

function daysIn(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Days of `month` gone by `today`, today included (0 before it, all of it after). */
function daysElapsed(month: string, today: Date): number {
  const now = monthOf(today);
  if (now < month) return 0;
  if (now > month) return daysIn(month);
  return today.getDate();
}

/** What a line is expected to bring in `month`. */
/** The latest "from this month onwards" amount on or before `month`, if any. */
function changedAmount(changes: IncomeLineView['changesFrom'], month: string): number | null {
  if (!changes) return null;
  const key = Object.keys(changes)
    .filter((k) => k <= month)
    .sort()
    .pop();
  return key ? changes[key].amount : null;
}

/** The amount in force in `month` before any "just this month" plan: the trickle amount for a trickle line. */
export function amountFrom(line: Pick<IncomeLineView, 'mode' | 'amount' | 'trickleAmount' | 'changesFrom'>, month: string): number {
  return changedAmount(line.changesFrom, month) ?? (line.mode === 'trickle' && line.trickleAmount ? line.trickleAmount : line.amount);
}

export function expectedIn(
  line: Pick<IncomeLineView, 'mode' | 'amount' | 'trickleEvery' | 'trickleAmount' | 'cadence' | 'expectedOn' | 'changesFrom' | 'monthOverrides'>,
  month: string
): number {
  // Just this month (brief 19 Dec 2026, basket edit): the month's whole figure.
  const override = line.monthOverrides?.[month];
  if (override) return override.amount;
  const changed = changedAmount(line.changesFrom, month);
  const trickle = line.mode === 'trickle' ? (changed ?? line.trickleAmount) : null;
  if (line.mode === 'trickle' && trickle) {
    const days = daysIn(month);
    return line.trickleEvery === 'week' ? Math.round((trickle * days) / 7) : trickle * days;
  }
  const amount = changed ?? line.amount;
  if ((line.cadence ?? '').toLowerCase() === 'once') return line.expectedOn && monthOf(line.expectedOn) === month ? amount : 0;
  return amount;
}

export interface IncomeProgress {
  received: number;
  expected: number;
  /** Trickle lines: what the plan says should be in by today. */
  plannedByToday: number | null;
  /** Trickle lines: received less planned by today (negative: behind). */
  aheadBy: number | null;
}

/** 3.2: received, expected, and for trickle lines the pace. Loans never count. */
export function incomeProgress(line: IncomeLineView, month: string, transactions: IncomeTx[], today: Date): IncomeProgress {
  const received = transactions.filter((t) => t.lineId === line.id && !isBorrowing(t) && countsFor(t) === month).reduce((s, t) => s + t.amount, 0);
  const expected = expectedIn(line, month);
  if (line.mode !== 'trickle' || !line.trickleAmount) return { received, expected, plannedByToday: null, aheadBy: null };
  const days = daysElapsed(month, today);
  const plannedByToday = line.trickleEvery === 'week' ? Math.round((line.trickleAmount * days) / 7) : line.trickleAmount * days;
  return { received, expected, plannedByToday, aheadBy: received - plannedByToday };
}

export interface Returns {
  invested: number;
  returned: number;
  /** Whole percent of what was put in. */
  percent: number;
  count: number;
}

/** 3.2: the returns an investment return line has brought, against the expense that bought it. */
export function returnsFor(invested: number, returns: number[]): Returns {
  const returned = returns.reduce((s, r) => s + r, 0);
  return { invested, returned, percent: invested > 0 ? Math.round((returned / invested) * 100) : 0, count: returns.length };
}

/**
 * 3.1 migration: an old line's kind. Salary when the name says salary or pay
 * (the word, so "Client payment" stays Other). Loans (debt_financing) are
 * not income: null.
 */
export function kindFromLegacy(name: string, subtype: string | null | undefined): IncomeLineKind | null {
  if (subtype === 'debt_financing') return null;
  if (subtype === 'other') return 'other';
  return /salary|\bpay\b|payroll|paycheck|wages/i.test(name) ? 'salary' : 'other';
}

/** An old Income basket item read as an income line (its id kept). */
export function incomeLineFromLegacy(
  id: string,
  bucketId: string,
  item: {
    name: string;
    amount: number;
    accountId: string | null;
    currency?: string | null;
    incomeMode?: string | null;
    incomeSubtype?: string | null;
    dueDate?: Date | null;
    recurrence?: { frequency: string } | null;
    archived?: boolean;
  },
  /** Its basket's schedule, for an item with no repeat of its own. */
  basketCadence: 'Once' | 'Monthly' = 'Monthly'
): IncomeLineView | null {
  const kind = kindFromLegacy(item.name, item.incomeSubtype);
  if (!kind) return null;
  return {
    id,
    name: item.name,
    kind,
    mode: item.incomeMode === 'trickle' ? 'trickle' : 'lump_sum',
    amount: item.amount,
    trickleEvery: null,
    trickleAmount: null,
    cadence: item.recurrence?.frequency ?? basketCadence,
    expectedOn: item.dueDate ?? null,
    walletId: item.accountId,
    currency: item.currency ?? null,
    linkedExpenseId: null,
    legacy: true,
    legacyBucketId: bucketId,
    archived: Boolean(item.archived),
  };
}

/** A line's stored plan changes in display money (brief 19 Dec 2026, basket edit). */
export function plansIn(plans: Record<string, { amount: number }> | null | undefined, toDisplay: (n: number) => number): Record<string, { amount: number }> | undefined {
  if (!plans) return undefined;
  return Object.fromEntries(Object.entries(plans).map(([month, p]) => [month, { amount: toDisplay(p.amount) }]));
}
