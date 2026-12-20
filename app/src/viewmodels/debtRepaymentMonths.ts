// Repayments by month (owner, 20 Dec 2026): every repayment of the debts
// you owe for one month, paid and still to pay, with a step to the month
// before and after. Paid ones are the repayments recorded in the month;
// still to pay are the plans' payments that fall in it (this month also
// holds the overdue ones). Replaces Upcoming repayments (D16) on phone and
// web. Pure; tested in test/debtRepaymentMonths.test.ts.

import type { DebtFigures } from './debtsPage';
import { ukDate } from './debtsPage';

const r2 = (n: number) => Math.round(n * 100) / 100;
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const short = (d: Date) => ukDate(d, { day: 'numeric', month: 'short' });
export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const addMonths = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + n, 1));
};

export interface RecordedRepayment {
  id: string;
  debtId: string;
  date: Date;
  /** In the display currency. */
  amount: number;
  /** Paid from a wallet (it has an expense). */
  fromWallet: boolean;
}

export interface RepaymentRow {
  key: string;
  debtId: string;
  name: string;
  date: Date;
  /** "Paid 3 Dec", "Due 28 Dec · from MTN MoMo", "Overdue since 1 Nov". */
  line: string;
  amount: number;
  tone: 'paid' | 'late' | 'due';
}

export interface RepaymentMonth {
  month: string;
  /** "December 2026". */
  label: string;
  /** The month before and after with anything in reach; null at either end. */
  prev: string | null;
  next: string | null;
  planned: number;
  paid: number;
  toPay: number;
  paidRows: RepaymentRow[];
  toPayRows: RepaymentRow[];
}

/** Turns a ?month= value into a month key, or this month. */
export function monthParam(value: string | null | undefined, today: Date): string {
  return value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : monthKey(today);
}

export function repaymentMonth(debts: DebtFigures[], repayments: RecordedRepayment[], month: string, today: Date): RepaymentMonth {
  const owe = debts.filter((d) => d.direction === 'owe');
  const nameOf = new Map(owe.map((d) => [d.id, d.name]));
  const current = monthKey(today);

  const paidRows: RepaymentRow[] = repayments
    .filter((r) => nameOf.has(r.debtId) && monthKey(r.date) === month)
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .map((r) => ({
      key: `paid:${r.debtId}:${r.id}`,
      debtId: r.debtId,
      name: nameOf.get(r.debtId)!,
      date: r.date,
      line: r.fromWallet ? `Paid ${short(r.date)}` : `Paid ${short(r.date)} · not from a wallet`,
      amount: r.amount,
      tone: 'paid' as const,
    }));

  // A month already over has nothing still to pay: what was missed is overdue now.
  const toPayRows: RepaymentRow[] = [];
  if (month >= current) {
    for (const d of owe) {
      if (d.status !== 'active') continue;
      d.upcoming.forEach((u, i) => {
        if (u.amount <= 0.005) return;
        const at = monthKey(u.date);
        const late = dayOf(u.date) < dayOf(today);
        if (at !== month && !(late && month === current)) return;
        const parts = late ? [`Overdue since ${short(u.date)}`] : [`Due ${short(u.date)}`, u.last ? 'last payment' : u.from ? `from ${u.from}` : null].filter(Boolean);
        toPayRows.push({ key: `due:${d.id}:${i}`, debtId: d.id, name: d.name, date: u.date, line: parts.join(' · '), amount: u.amount, tone: late ? 'late' : 'due' });
      });
    }
    toPayRows.sort((a, b) => dayOf(a.date) - dayOf(b.date) || a.name.localeCompare(b.name));
  }

  // Reach: the first month anything was paid to the last month a plan pays, this month at least.
  const months = [current, ...repayments.filter((r) => nameOf.has(r.debtId)).map((r) => monthKey(r.date)), ...owe.filter((d) => d.status === 'active').flatMap((d) => d.upcoming.map((u) => monthKey(u.date)))];
  const first = months.reduce((a, b) => (b < a ? b : a));
  const last = months.reduce((a, b) => (b > a ? b : a));
  const [y, m] = month.split('-').map(Number);
  const at = new Date(y, m - 1, 1);

  const paid = r2(paidRows.reduce((s, r) => s + r.amount, 0));
  const toPay = r2(toPayRows.reduce((s, r) => s + r.amount, 0));
  return {
    month,
    label: at.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
    prev: month > first ? addMonths(month, -1) : null,
    next: month < last ? addMonths(month, 1) : null,
    planned: r2(paid + toPay),
    paid,
    toPay,
    paidRows,
    toPayRows,
  };
}
