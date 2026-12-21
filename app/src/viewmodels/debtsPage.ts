// The phone Debts list (D01, D01b, D01c, D01d, D01L) and Upcoming
// repayments (D16), from each debt's figures. Pure; tested in
// test/debtsPage.test.ts. The logic hook (src/logic/debtsList) works out
// each debt's standing today and its schedule with interest
// (src/shared/debt/interest.ts) and passes them in.
//
// Rules (brief "Debts rebuild", 9 Dec 2026):
//   - the summary ring is the share of everything owed that is paid
//     (repaid over repaid plus what is left);
//   - a row's grey line: "Next 75,000 on 28 Dec", "20,000 due since 1 Dec"
//     or "No plan yet"; owed to you: "Due back 15 Dec" or "No date set";
//     planned: "Expected 10 Jan · pays for 2 baskets";
//   - overdue only turns the ring amber, never the text;
//   - lists are "next payment first", up to 5 rows on D01.

import type { InterestTerms } from './debtInterest';
import type { DebtRingState } from '@/src/widgets/Debts/DebtRing';

export interface DebtFigures {
  id: string;
  name: string;
  lender: string;
  direction: 'owe' | 'owed';
  status: 'active' | 'forgiven' | 'cancelled' | 'planned' | 'not_happened';
  principal: number;
  /** What is left today, interest included. */
  left: number;
  totalRepaid: number;
  principalRepaid: number;
  /** The next payment (the first one of the schedule), overdue or not. */
  next: { amount: number; date: Date } | null;
  /** The payments to come, for Upcoming repayments: date, amount, where from, whether it is the last. */
  upcoming: { date: Date; amount: number; from: string | null; last: boolean; toInterest?: number }[];
  paidOffAt: Date | null;
  settledAt: Date | null;
  /** Planned: what is expected and when, and how many baskets it pays for. */
  expectedAmount: number;
  expectedDate: Date | null;
  paysForBaskets: number;
  /** For the web table (W1): taken on, the interest terms, interest so far, how sure, planned on. */
  startDate?: Date;
  terms?: InterestTerms | null;
  interestAccrued?: number;
  confidence?: 'confirmed' | 'likely' | 'uncertain';
  createdAt?: Date | null;
}

export type DebtsTab = 'owe' | 'owed' | 'planned' | 'paid';

export interface DebtRow {
  id: string;
  name: string;
  line: string;
  amount: number;
  unit: 'left' | 'to come' | 'expected' | 'repaid';
  ring: { share: number; state: DebtRingState };
  /** For sorting: the next payment's day (planned: the expected day). */
  sortDate: number;
}

export interface DebtsPage {
  /** No debts at all, closed ones included (D01b). */
  empty: boolean;
  summary: {
    owe: number;
    paid: number;
    total: number;
    /** 0 to 1. */
    share: number;
    percent: number;
    /** "75,000 to Afriland on 28 Dec", or null. */
    next: { amount: number; to: string; date: Date } | null;
    owed: { amount: number; people: number };
  };
  closed: { paidOff: number; settled: number; notHappened: number };
  tabs: Record<DebtsTab, DebtRow[]>;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** en-GB dates as the designs write them: "2 Sep", never "2 Sept". */
export const ukDate = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', opts).replace('Sept', 'Sep');
const short = (d: Date) => ukDate(d, { day: 'numeric', month: 'short' });

/** A percentage that never says 100 while something is left, nor 0 once something is paid. */
export function percentOf(share: number, left: number): number {
  if (left <= 0.005) return 100;
  const p = Math.round(share * 100);
  if (share > 0 && p === 0) return 1;
  return Math.min(99, p);
}

const isOpen = (d: DebtFigures) => d.status === 'active' && d.left > 0.005;
const isPaidOff = (d: DebtFigures) => d.status === 'active' && d.left <= 0.005;

function overdue(d: DebtFigures, today: Date): boolean {
  return Boolean(d.next && dayOf(d.next.date) < dayOf(today));
}

function rowOf(d: DebtFigures, today: Date, format: (n: number) => string): DebtRow {
  if (d.status === 'planned' || d.status === 'not_happened') {
    const parts = [d.expectedDate ? `Expected ${short(d.expectedDate)}` : 'No date yet'];
    if (d.paysForBaskets > 0) parts.push(`pays for ${d.paysForBaskets} ${d.paysForBaskets === 1 ? 'basket' : 'baskets'}`);
    return {
      id: d.id,
      name: d.name,
      line: parts.join(' · '),
      amount: d.expectedAmount,
      unit: 'expected',
      ring: { share: 0, state: 'planned' },
      sortDate: d.expectedDate ? dayOf(d.expectedDate) : Infinity,
    };
  }
  const late = overdue(d, today);
  const share = d.principal > 0 ? Math.min(1, d.principalRepaid / d.principal) : 0;
  let line: string;
  if (d.direction === 'owed') line = d.next ? `Due back ${short(d.next.date)}` : 'No date set';
  else if (!d.next) line = 'No plan yet';
  else if (late) line = `${format(d.next.amount)} due since ${short(d.next.date)}`;
  else line = `Next ${format(d.next.amount)} on ${short(d.next.date)}`;
  return {
    id: d.id,
    name: d.name,
    line,
    amount: d.left,
    unit: d.direction === 'owed' ? 'to come' : 'left',
    ring: { share, state: late ? 'overdue' : 'active' },
    sortDate: d.next ? dayOf(d.next.date) : Infinity,
  };
}

const byNextPayment = (a: DebtRow, b: DebtRow) => a.sortDate - b.sortDate || a.name.localeCompare(b.name);

export function debtsPage(debts: DebtFigures[], today: Date, format: (n: number) => string): DebtsPage {
  const owing = debts.filter((d) => isOpen(d) && d.direction === 'owe');
  const owedToYou = debts.filter((d) => isOpen(d) && d.direction === 'owed');
  const planned = debts.filter((d) => d.status === 'planned');

  const owe = r2(owing.reduce((s, d) => s + d.left, 0));
  const paid = r2(owing.reduce((s, d) => s + d.totalRepaid, 0));
  const total = r2(owe + paid);
  const share = total > 0 ? paid / total : 0;

  // Next: the soonest payment still to come (an overdue one shows on its row).
  const soonest = owing.filter((d) => d.next && dayOf(d.next.date) >= dayOf(today)).sort((a, b) => dayOf(a.next!.date) - dayOf(b.next!.date))[0] ?? null;
  const people = new Set(owedToYou.map((d) => (d.lender || d.name).trim().toLowerCase())).size;

  return {
    empty: debts.length === 0,
    summary: {
      owe,
      paid,
      total,
      share,
      percent: percentOf(share, owe),
      next: soonest?.next ? { amount: soonest.next.amount, to: soonest.lender || soonest.name, date: soonest.next.date } : null,
      owed: { amount: r2(owedToYou.reduce((s, d) => s + d.left, 0)), people },
    },
    closed: {
      paidOff: debts.filter(isPaidOff).length,
      settled: debts.filter((d) => d.status === 'forgiven' || d.status === 'cancelled').length,
      notHappened: debts.filter((d) => d.status === 'not_happened').length,
    },
    tabs: {
      owe: owing.map((d) => rowOf(d, today, format)).sort(byNextPayment),
      owed: owedToYou.map((d) => rowOf(d, today, format)).sort(byNextPayment),
      planned: planned.map((d) => rowOf(d, today, format)).sort(byNextPayment),
      // Paid off, newest first (owner, 21 Dec 2026: a Paid tab after Planned).
      paid: closedRows(debts, 'paid').map((r, i) => ({ ...r, unit: 'repaid' as const, sortDate: i })),
    },
  };
}

export type DebtsSort = 'next' | 'amount' | 'name';
export const SORT_WORD: Record<DebtsSort, string> = { next: 'next payment', amount: 'amount left', name: 'name' };
export const NEXT_SORT: Record<DebtsSort, DebtsSort> = { next: 'amount', amount: 'name', name: 'next' };

/** See all (D01L): one tab's rows in the chosen order. */
export function sortedRows(rows: DebtRow[], sort: DebtsSort): DebtRow[] {
  if (sort === 'amount') return [...rows].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  if (sort === 'name') return [...rows].sort((a, b) => a.name.localeCompare(b.name));
  return [...rows].sort(byNextPayment);
}

/** "3 debts, 785,000 left" */
export function tabSummary(tab: DebtsTab, rows: DebtRow[], format: (n: number) => string): string {
  const n = rows.length;
  const total = r2(rows.reduce((s, r) => s + r.amount, 0));
  const noun = tab === 'planned' ? (n === 1 ? 'planned debt' : 'planned debts') : n === 1 ? 'debt' : 'debts';
  const tail = tab === 'owe' ? 'left' : tab === 'owed' ? 'to come' : tab === 'paid' ? 'repaid' : 'expected';
  return `${n} ${noun}, ${format(total)} ${tail}`;
}

export const TAB_TITLE: Record<DebtsTab, string> = { owe: 'You owe', owed: 'Owed to you', planned: 'Planned', paid: 'Paid off' };

/** Closed debts (the closed rows card): paid off, forgiven or cancelled, did not happen, archived. */
export type ClosedKind = 'paid' | 'settled' | 'not_happened' | 'archived';
export const CLOSED_TITLE: Record<ClosedKind, string> = { paid: 'Paid off', settled: 'Forgiven or cancelled', not_happened: 'Did not happen', archived: 'Archived' };

/** An archived debt as the archive lists it (debts with archivedAt set). */
export interface ArchivedDebt {
  id: string;
  name: string;
  status: DebtFigures['status'];
  direction: 'owe' | 'owed';
  /** Left today (balance); planned ones: what was expected. */
  amount: number;
  archivedAt: Date | null;
}

/** "Archived 3 Dec · 120,000 left", newest first. */
export function archivedRows(list: ArchivedDebt[], format: (n: number) => string): { id: string; name: string; line: string; amount: number; ring: { share: number; state: DebtRingState } }[] {
  return [...list]
    .sort((a, b) => (b.archivedAt?.getTime() ?? 0) - (a.archivedAt?.getTime() ?? 0))
    .map((d) => {
      const when = d.archivedAt ? `Archived ${short(d.archivedAt)}` : 'Archived';
      const planned = d.status === 'planned' || d.status === 'not_happened';
      const what = planned ? 'planned' : d.status === 'forgiven' ? 'forgiven' : d.status === 'cancelled' ? 'cancelled' : d.amount <= 0.005 ? 'paid off' : `${format(d.amount)} ${d.direction === 'owed' ? 'to come' : 'left'}`;
      return { id: d.id, name: d.name, line: `${when} · ${what}`, amount: d.amount, ring: { share: planned ? 0 : d.amount <= 0.005 ? 1 : 0, state: (planned ? 'planned' : d.amount <= 0.005 ? 'paidOff' : 'settled') as DebtRingState } };
    });
}

export function closedRows(debts: DebtFigures[], kind: ClosedKind): { id: string; name: string; line: string; amount: number; ring: { share: number; state: DebtRingState } }[] {
  if (kind === 'archived') return [];
  const pick = debts.filter((d) => (kind === 'paid' ? isPaidOff(d) : kind === 'settled' ? d.status === 'forgiven' || d.status === 'cancelled' : d.status === 'not_happened'));
  return pick
    .map((d) => {
      if (kind === 'not_happened') {
        return { id: d.id, name: d.name, line: d.expectedDate ? `Was expected ${short(d.expectedDate)}` : 'Did not happen', amount: d.expectedAmount, ring: { share: 0, state: 'planned' as DebtRingState }, at: d.expectedDate };
      }
      if (kind === 'paid') {
        return { id: d.id, name: d.name, line: d.paidOffAt ? `Paid off on ${short(d.paidOffAt)}` : 'Paid off', amount: d.totalRepaid, ring: { share: 1, state: 'paidOff' as DebtRingState }, at: d.paidOffAt };
      }
      const share = d.principal > 0 ? Math.min(1, d.principalRepaid / d.principal) : 0;
      const word = d.status === 'forgiven' ? 'Forgiven' : 'Cancelled';
      return { id: d.id, name: d.name, line: d.settledAt ? `${word} on ${short(d.settledAt)}` : word, amount: d.totalRepaid, ring: { share, state: (d.status === 'forgiven' ? 'forgiven' : 'settled') as DebtRingState }, at: d.settledAt };
    })
    .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))
    .map((row) => ({ id: row.id, name: row.name, line: row.line, amount: row.amount, ring: row.ring }));
}

export interface UpcomingMonth {
  key: string;
  label: string;
  total: number;
  rows: { debtId: string; name: string; line: string; amount: number; date: Date }[];
}

/**
 * Upcoming repayments across every debt you owe (D16), grouped by month
 * with the month's total; overdue ones first in the current month.
 */
export function upcomingRepayments(debts: DebtFigures[], today: Date, months = 6): UpcomingMonth[] {
  const start = new Date(today.getFullYear(), today.getMonth(), 1);
  const end = new Date(today.getFullYear(), today.getMonth() + months, 1);
  const rows = debts
    .filter((d) => isOpen(d) && d.direction === 'owe')
    .flatMap((d) =>
      d.upcoming
        .filter((u) => u.amount > 0.005 && u.date < end)
        .map((u) => {
          const late = dayOf(u.date) < dayOf(today);
          const parts = late ? [`Overdue since ${short(u.date)}`] : [short(u.date), u.last ? 'last payment' : u.from ? `from ${u.from}` : null].filter(Boolean);
          // Overdue ones count in this month.
          const at = late ? start : u.date;
          return { debtId: d.id, name: d.name, line: parts.join(' · '), amount: u.amount, date: u.date, at };
        })
    )
    .sort((a, b) => dayOf(a.date) - dayOf(b.date) || a.name.localeCompare(b.name));
  const out: UpcomingMonth[] = [];
  for (const r of rows) {
    const key = `${r.at.getFullYear()}-${r.at.getMonth()}`;
    let month = out.find((m) => m.key === key);
    if (!month) {
      const label = r.at.toLocaleDateString('en-GB', { month: 'long', ...(r.at.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
      month = { key, label, total: 0, rows: [] };
      out.push(month);
    }
    month.rows.push({ debtId: r.debtId, name: r.name, line: r.line, amount: r.amount, date: r.date });
    month.total = r2(month.total + r.amount);
  }
  return out;
}
