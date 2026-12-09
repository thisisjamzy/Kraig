// The debt page on web and tablet (docs/screens/debts/web W2b, W2c): the
// schedule table with the next payment highlighted and a total row, The
// plan card, and the repayments table with where the money went. Pure;
// tested in test/debtWebDetail.test.ts.

import { ukDate } from './debtsPage';
import type { PlanLike } from './debt';
import type { Schedule } from './debtSchedule';
import type { RepaymentLike } from './debtRepayments';

type Format = (n: number) => string;

const long = (d: Date) => ukDate(d, { day: 'numeric', month: 'short', year: 'numeric' });
const monthYear = (d: Date) => ukDate(d, { month: 'short', year: 'numeric' });
/** The nearest 100, for the splits (owner, 9 Dec 2026). */
const toHundred = (n: number) => Math.round(n / 100) * 100;

function ordinal(n: number): string {
  const rem = n % 100;
  if (rem >= 11 && rem <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

export interface ScheduleTableRow {
  key: string;
  scheduledId: string | null;
  due: string;
  /** "Next payment", "Last payment, paid off", "One-off". */
  tag: string | null;
  toInterest: number;
  offLoan: number;
  leftAfter: number;
  payment: number;
  highlight: boolean;
  late: boolean;
}

/** W2b: every payment still to come, the next one highlighted, then the total. */
export function scheduleTable(schedule: Schedule, today: Date): { rows: ScheduleTableRow[]; total: { label: string; toInterest: number; offLoan: number; payment: number } | null } {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const events = schedule.events.filter((e) => e.amount > 0.005);
  const rows = events.map((e, i) => {
    const last = i === events.length - 1 && e.balanceAfter <= 0.005;
    const late = e.date.getTime() < day;
    const toInterest = toHundred(e.toInterest);
    return {
      key: e.key,
      scheduledId: e.scheduledId,
      due: long(e.date),
      tag: last ? 'Last payment, paid off' : i === 0 ? (late ? 'Overdue' : 'Next payment') : e.kind === 'scheduled' ? 'One-off' : null,
      toInterest,
      offLoan: Math.max(0, Math.round(e.amount) - toInterest),
      leftAfter: Math.max(0, toHundred(e.balanceAfter)),
      payment: Math.round(e.amount),
      highlight: i === 0,
      late: i === 0 && late,
    };
  });
  if (!rows.length) return { rows, total: null };
  return {
    rows,
    total: {
      label: `Still to pay, ${rows.length} ${rows.length === 1 ? 'payment' : 'payments'}`,
      toInterest: rows.reduce((s, r) => s + r.toInterest, 0),
      offLoan: rows.reduce((s, r) => s + r.offLoan, 0),
      payment: rows.reduce((s, r) => s + r.payment, 0),
    },
  };
}

const EVERY: Record<PlanLike['interval'], string> = { weekly: 'a week', biweekly: 'every two weeks', monthly: 'a month', yearly: 'a year' };

/** W2b The plan: Pay, On, From, Paid off, Interest still to pay. Null without a repeating plan. */
export function planCard(plan: PlanLike | null, schedule: Schedule, from: string | null, owed: boolean, format: Format): { label: string; value: string; amount?: boolean }[] | null {
  if (!plan || !plan.isActive) return null;
  const d = plan.nextPaymentDate;
  const on =
    plan.interval === 'monthly'
      ? `The ${ordinal(d.getDate())} of each month`
      : plan.interval === 'yearly'
        ? `Every ${ukDate(d, { day: 'numeric', month: 'long' })}`
        : `${ukDate(d, { weekday: 'long' })}s, from ${ukDate(d, { day: 'numeric', month: 'short' })}`;
  const interest = schedule.events.reduce((s, e) => s + toHundred(e.toInterest), 0);
  const rows: { label: string; value: string; amount?: boolean }[] = [
    { label: owed ? 'They pay' : 'Pay', value: `${format(plan.amount)} ${EVERY[plan.interval]}` },
    { label: 'On', value: on },
    { label: owed ? 'Into' : 'From', value: from ?? 'Not chosen' },
    { label: 'Paid off', value: schedule.paidOffOn ? monthYear(schedule.paidOffOn) : 'Not at this plan' },
  ];
  if (interest > 0) rows.push({ label: 'Interest still to pay', value: `About ${format(interest)}`, amount: true });
  return rows;
}

export interface RepaymentTableRow {
  id: string;
  date: string;
  sub: string;
  toInterest: number;
  offLoan: number;
  amount: number;
}

/** W2c: newest first; where the money went; the total row. */
export function repaymentsTable(list: RepaymentLike[], owed: boolean) {
  const sorted = [...list].sort((a, b) => b.date.getTime() - a.date.getTime());
  const firstId = sorted[sorted.length - 1]?.id;
  const rows: RepaymentTableRow[] = sorted.map((r) => {
    const from = r.wallet ? `${owed ? 'Into' : 'From'} ${r.wallet}` : 'Record only';
    return {
      id: r.id,
      date: long(r.date),
      sub: r.id === firstId && sorted.length > 1 ? `First payment, ${from.charAt(0).toLowerCase()}${from.slice(1)}` : from,
      toInterest: Math.round(r.toInterest),
      offLoan: Math.round(r.toPrincipal),
      amount: Math.round(r.amount),
    };
  });
  const interest = rows.reduce((s, r) => s + r.toInterest, 0);
  const loan = rows.reduce((s, r) => s + r.offLoan, 0);
  return {
    rows,
    total: rows.length
      ? { label: owed ? 'Paid back so far' : 'Repaid so far', sub: `${rows.length} ${rows.length === 1 ? 'payment' : 'payments'}`, toInterest: interest, offLoan: loan, amount: interest + loan }
      : null,
    where: { total: interest + loan, loan, interest },
  };
}
