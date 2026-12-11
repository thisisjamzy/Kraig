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
export function expectedIn(line: Pick<IncomeLineView, 'mode' | 'amount' | 'trickleEvery' | 'trickleAmount' | 'cadence' | 'expectedOn'>, month: string): number {
  if (line.mode === 'trickle' && line.trickleAmount) {
    const days = daysIn(month);
    return line.trickleEvery === 'week' ? Math.round((line.trickleAmount * days) / 7) : line.trickleAmount * days;
  }
  if ((line.cadence ?? '').toLowerCase() === 'once') return line.expectedOn && monthOf(line.expectedOn) === month ? line.amount : 0;
  return line.amount;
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
  }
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
    cadence: item.recurrence?.frequency ?? 'Monthly',
    expectedOn: item.dueDate ?? null,
    walletId: item.accountId,
    currency: item.currency ?? null,
    linkedExpenseId: null,
    legacy: true,
    legacyBucketId: bucketId,
    archived: Boolean(item.archived),
  };
}
