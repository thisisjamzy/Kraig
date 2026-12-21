// The Debts pages on web and tablet (docs/screens/debts/web W1, W1b, W1C;
// brief "Debts rebuild", Phase 8): the three summary cards, the table rows
// for each tab, Coming up for the next 30 days and the closed debts.
// Built from the same figures as the phone list (debtsPage.ts). Pure;
// tested in test/debtsWeb.test.ts.

import { interestWords } from './debtInterest';
import { percentOf, ukDate, type DebtFigures, type DebtsTab } from './debtsPage';

type Format = (n: number) => string;

const DAY = 86_400_000;
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const short = (d: Date) => ukDate(d, { day: 'numeric', month: 'short' });
const long = (d: Date) => ukDate(d, { day: 'numeric', month: 'short', year: 'numeric' });
const toHundred = (n: number) => Math.round(n / 100) * 100;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "in 8 months", "in under a month". */
function monthsBetween(from: Date, to: Date): string {
  const m = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() - (to.getDate() < from.getDate() ? 1 : 0);
  return m < 1 ? 'in under a month' : `in ${plural(m, 'month', 'months')}`;
}

const isOpen = (d: DebtFigures) => d.status === 'active' && d.left > 0.005;
const isPlanned = (d: DebtFigures) => d.status === 'planned';

/** A cell's two lines; `tone` colours the first (amber for late, link for an action). */
export interface Cell {
  value: string;
  sub?: string;
  tone?: 'late' | 'link' | 'muted' | 'green';
  subTone?: 'late' | 'link';
}

export interface WebSummary {
  owe: { amount: number; share: number; percent: number; line: string };
  owed: { amount: number; share: number; percent: number; line: string };
  planned: { amount: number; date: Date | null; line: string };
}

export function webSummary(debts: DebtFigures[], format: Format): WebSummary {
  const owe = debts.filter((d) => isOpen(d) && d.direction === 'owe');
  const owed = debts.filter((d) => isOpen(d) && d.direction === 'owed');
  const planned = debts.filter(isPlanned);
  const sum = (list: DebtFigures[], f: (d: DebtFigures) => number) => list.reduce((s, d) => s + f(d), 0);
  const total = (list: DebtFigures[]) => sum(list, (d) => d.principal + (d.interestAccrued ?? 0));
  const paid = (list: DebtFigures[]) => sum(list, (d) => d.totalRepaid);
  const shareOf = (list: DebtFigures[]) => (total(list) > 0 ? Math.min(1, paid(list) / total(list)) : 0);
  const oweLeft = sum(owe, (d) => d.left);
  const owedLeft = sum(owed, (d) => d.left);
  const people = new Set(owed.map((d) => d.lender || d.name)).size;
  const first = [...planned].sort((a, b) => (a.expectedDate?.getTime() ?? Infinity) - (b.expectedDate?.getTime() ?? Infinity))[0];
  const baskets = sum(planned, (d) => d.paysForBaskets);
  return {
    owe: {
      amount: oweLeft,
      share: shareOf(owe),
      percent: percentOf(shareOf(owe), oweLeft),
      line: owe.length ? `Paid ${format(paid(owe))} of ${format(total(owe))} across ${plural(owe.length, 'debt', 'debts')}` : 'Nothing to pay back',
    },
    owed: {
      amount: owedLeft,
      share: shareOf(owed),
      percent: percentOf(shareOf(owed), owedLeft),
      line: owed.length ? `Back ${format(paid(owed))} of ${format(total(owed))} from ${plural(people, 'person', 'people')}` : 'Nobody owes you',
    },
    planned: {
      amount: sum(planned, (d) => d.expectedAmount),
      date: first?.expectedDate ?? null,
      line: planned.length ? `${plural(planned.length, 'loan', 'loans')} expected${baskets ? `, pays for ${plural(baskets, 'basket', 'baskets')}` : ''}` : 'Nothing planned',
    },
  };
}

export interface WebRow {
  id: string;
  ring: { share: number; state: 'active' | 'overdue' | 'planned' | 'paidOff' };
  name: string;
  sub: string;
  cells: Cell[];
}

const SURE: Record<string, { value: string; sub: string }> = {
  confirmed: { value: 'Confirmed', sub: 'In every forecast' },
  likely: { value: 'Likely', sub: 'Counted in forecasts' },
  uncertain: { value: 'Uncertain', sub: 'Optimistic only' },
};

/** W1 columns: Interest, Next payment, Left to pay. W1b (planned): How sure, Expected, Amount. */
export function webRows(tab: DebtsTab, debts: DebtFigures[], today: Date, format: Format): WebRow[] {
  // Paid (owner, 21 Dec 2026): what each paid-off debt was. Borrowed, Paid off on, Repaid.
  if (tab === 'paid') {
    return debts
      .filter((d) => d.status === 'active' && d.left <= 0.005)
      .sort((a, b) => (b.paidOffAt?.getTime() ?? 0) - (a.paidOffAt?.getTime() ?? 0))
      .map((d) => {
        const owe = d.direction === 'owe';
        const w = interestWords(d.terms ?? null);
        const interest = d.totalRepaid - d.principal;
        return {
          id: d.id,
          ring: { share: 1, state: 'paidOff' as const },
          name: d.name,
          sub: [d.lender, owe ? 'you owed' : 'owed to you'].filter(Boolean).join(' · '),
          cells: [
            { value: format(d.principal), sub: d.startDate ? `${owe ? 'Taken' : 'Lent'} ${long(d.startDate)}` : d.terms ? w.rate : undefined },
            { value: d.paidOffAt ? long(d.paidOffAt) : 'Paid off', sub: d.startDate && d.paidOffAt ? monthsBetween(d.startDate, d.paidOffAt) : undefined },
            { value: format(d.totalRepaid), sub: interest > 0.5 ? `${format(interest)} interest` : undefined },
          ],
        };
      });
  }
  if (tab === 'planned') {
    return debts
      .filter(isPlanned)
      .sort((a, b) => (a.expectedDate?.getTime() ?? Infinity) - (b.expectedDate?.getTime() ?? Infinity))
      .map((d) => {
        const days = d.expectedDate ? Math.round((dayOf(d.expectedDate) - dayOf(today)) / DAY) : null;
        const w = interestWords(d.terms ?? null);
        return {
          id: d.id,
          ring: { share: 0, state: 'planned' as const },
          name: d.name,
          sub: [d.createdAt ? `Planned on ${long(d.createdAt)}` : 'Planned', d.paysForBaskets ? `pays for ${plural(d.paysForBaskets, 'basket', 'baskets')}` : ''].filter(Boolean).join(' · '),
          cells: [
            SURE[d.confidence ?? 'likely'],
            {
              value: d.expectedDate ? long(d.expectedDate) : 'No date',
              sub: days === null ? undefined : days > 1 ? `in ${days} days` : days === 1 ? 'tomorrow' : days === 0 ? 'today' : `${-days} days late`,
              subTone: days !== null && days < 0 ? ('late' as const) : undefined,
            },
            {
              value: format(d.expectedAmount),
              sub: d.terms ? w.rate : undefined,
            },
          ],
        };
      });
  }
  const direction = tab === 'owe' ? 'owe' : 'owed';
  return debts
    .filter((d) => isOpen(d) && d.direction === direction)
    .sort((a, b) => (a.next ? dayOf(a.next.date) : Infinity) - (b.next ? dayOf(b.next.date) : Infinity) || a.name.localeCompare(b.name))
    .map((d) => {
      const late = Boolean(d.next && dayOf(d.next.date) < dayOf(today));
      const w = interestWords(d.terms ?? null);
      const share = d.principal > 0 ? Math.min(1, d.principalRepaid / d.principal) : 0;
      const next: Cell = d.next
        ? late
          ? {
              value: format(d.next.amount),
              sub: `Due since ${short(d.next.date)}`,
              tone: 'late',
              subTone: 'late',
            }
          : { value: format(d.next.amount), sub: short(d.next.date) }
        : direction === 'owe'
          ? {
              value: 'No plan yet',
              sub: 'Set a plan',
              tone: 'muted',
              subTone: 'link',
            }
          : { value: 'No date set', tone: 'muted' };
      return {
        id: d.id,
        ring: {
          share,
          state: late ? ('overdue' as const) : ('active' as const),
        },
        name: d.name,
        sub: [d.lender, d.startDate ? `${direction === 'owe' ? 'taken' : 'lent'} ${long(d.startDate)}` : ''].filter(Boolean).join(' · '),
        cells: [
          d.terms
            ? {
                value: w.rate,
                sub: [w.method, w.compounding?.toLowerCase()].filter(Boolean).join(', '),
              }
            : { value: 'No interest' },
          next,
          {
            value: format(d.left),
            sub: `of ${format(toHundred(d.principal + (d.interestAccrued ?? 0)))}`,
          },
        ],
      };
    });
}

export interface ComingUpRow {
  key: string;
  debtId: string;
  date: Date;
  tone: 'overdue' | 'in' | 'upcoming';
  name: string;
  sub: string;
  amount: string;
}

/** Coming up, the next 30 days across every debt (overdue first), and what you pay in them. */
export function comingUp(debts: DebtFigures[], today: Date, format: Format, days = 30): { rows: ComingUpRow[]; total: number } {
  const end = dayOf(today) + days * DAY;
  const rows: (ComingUpRow & { pay: number })[] = [];
  for (const d of debts.filter(isOpen)) {
    d.upcoming.forEach((u, i) => {
      if (dayOf(u.date) > end) return;
      const late = dayOf(u.date) < dayOf(today);
      const owed = d.direction === 'owed';
      const lateDays = Math.round((dayOf(today) - dayOf(u.date)) / DAY);
      const interest = u.toInterest ?? 0;
      rows.push({
        key: `${d.id}-${i}`,
        debtId: d.id,
        date: u.date,
        tone: late ? 'overdue' : owed ? 'in' : 'upcoming',
        name: d.name,
        sub: late
          ? `Overdue by ${plural(lateDays, 'day', 'days')}`
          : owed
            ? 'Owed to you'
            : interest > 0.5
              ? `${format(toHundred(interest))} interest, ${format(toHundred(u.amount - interest))} off the loan`
              : u.last
                ? 'Last payment'
                : u.from
                  ? `From ${u.from}`
                  : 'Repayment',
        amount: owed ? `+${format(u.amount)}` : format(u.amount),
        pay: owed ? 0 : u.amount,
      });
    });
  }
  rows.sort((a, b) => a.date.getTime() - b.date.getTime());
  const total = rows.reduce((s, r) => s + r.pay, 0);
  return {
    rows: rows.map((r) => ({
      key: r.key,
      debtId: r.debtId,
      date: r.date,
      tone: r.tone,
      name: r.name,
      sub: r.sub,
      amount: r.amount,
    })),
    total,
  };
}

export type ClosedFilter = 'all' | 'paid' | 'settled' | 'not_happened' | 'archived';

export interface ClosedWebRow {
  id: string;
  ring: {
    share: number;
    state: 'paidOff' | 'forgiven' | 'settled' | 'planned';
  };
  name: string;
  sub: string;
  how: Cell;
  closedOn: string;
  amount: string;
  kind: Exclude<ClosedFilter, 'all'>;
}

/** W1C: every closed debt, newest first. */
export function closedWeb(debts: DebtFigures[], filter: ClosedFilter, format: Format): ClosedWebRow[] {
  const rows: (ClosedWebRow & { at: number })[] = [];
  for (const d of debts) {
    const owe = d.direction === 'owe';
    if (d.status === 'active' && d.left <= 0.005) {
      rows.push({
        id: d.id,
        ring: { share: 1, state: 'paidOff' },
        name: d.name,
        sub: [d.lender, d.startDate ? `${owe ? 'taken' : 'lent'} ${long(d.startDate)}` : ''].filter(Boolean).join(' · '),
        how: {
          value: 'Paid off',
          sub: `All ${format(d.totalRepaid)} ${owe ? 'repaid' : 'paid back'}`,
          tone: 'green',
        },
        closedOn: d.paidOffAt ? long(d.paidOffAt) : '',
        amount: format(d.principal),
        kind: 'paid',
        at: d.paidOffAt?.getTime() ?? 0,
      });
    } else if (d.status === 'forgiven' || d.status === 'cancelled') {
      const share = d.principal > 0 ? Math.min(1, d.principalRepaid / d.principal) : 0;
      rows.push({
        id: d.id,
        ring: {
          share,
          state: d.status === 'forgiven' ? 'forgiven' : 'settled',
        },
        name: d.name,
        sub: [d.lender, d.startDate ? `${owe ? 'taken' : 'lent'} ${long(d.startDate)}` : ''].filter(Boolean).join(' · '),
        how: {
          value: d.status === 'forgiven' ? 'Forgiven' : 'Cancelled by the lender',
          sub: d.totalRepaid > 0 ? `After ${format(d.totalRepaid)} ${owe ? 'repaid' : 'paid back'}` : 'Nothing was repaid',
        },
        closedOn: d.settledAt ? long(d.settledAt) : '',
        amount: format(d.principal),
        kind: 'settled',
        at: d.settledAt?.getTime() ?? 0,
      });
    } else if (d.status === 'not_happened') {
      rows.push({
        id: d.id,
        ring: { share: 0, state: 'planned' },
        name: d.name,
        sub: d.createdAt ? `Planned on ${long(d.createdAt)}` : 'Planned',
        how: {
          value: 'Did not happen',
          sub: d.expectedDate ? `Was expected ${short(d.expectedDate)}` : undefined,
        },
        closedOn: d.expectedDate ? long(d.expectedDate) : '',
        amount: format(d.expectedAmount),
        kind: 'not_happened',
        at: d.expectedDate?.getTime() ?? 0,
      });
    }
  }
  return rows
    .filter((r) => filter === 'all' || r.kind === filter)
    .sort((a, b) => b.at - a.at)
    .map((r) => {
      const { at, ...rest } = r;
      void at;
      return rest;
    });
}

/** "2 paid off, 1 forgiven or cancelled, 1 did not happen, 1 archived", or null when none. */
export function closedCounts(c: { paidOff: number; settled: number; notHappened: number; archived?: number }): string | null {
  const parts = [c.paidOff ? `${c.paidOff} paid off` : '', c.settled ? `${c.settled} forgiven or cancelled` : '', c.notHappened ? `${c.notHappened} did not happen` : '', c.archived ? `${c.archived} archived` : ''].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}
