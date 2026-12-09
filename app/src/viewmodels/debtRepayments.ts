// Phone repayments, plan and schedule (docs/screens/debts/phone D05,
// D05b, D06, D06N, D07, D07A, D07R, D08, D08R): what each says. Pure;
// tested in test/debtRepayments.test.ts. Splits and interest totals round
// to the nearest 100 (owner, 9 Dec 2026); amounts paid stay exact.

import { advance, balanceOf, pay, type InterestState } from './debtInterest';
import { repaymentSchedule, type Schedule, type ScheduleEvent } from './debtSchedule';
import { ukDate } from './debtsPage';
import type { PlanLike } from './debt';

const toHundred = (n: number) => Math.round(n / 100) * 100;
const r2 = (n: number) => Math.round(n * 100) / 100;
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const short = (d: Date) => ukDate(d, { day: 'numeric', month: 'short' });
const long = (d: Date) => ukDate(d, { day: 'numeric', month: 'short', year: 'numeric' });
const monthYear = (d: Date) => ukDate(d, { month: 'short', year: 'numeric' });
const sameMonth = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();

// ---- D05 / D05b Record a repayment ----

export interface RepayView {
  /** "Next due 75,000", "Everything left 640,000" (received: "Everything left 30,000", "Half 15,000"). */
  chips: { label: string; amount: number }[];
  /** The live line: how it splits and what is left, or that it clears the debt. */
  line: { strong: string; rest: string | null } | null;
  /** Paying more than is owed. */
  over: string | null;
}

/**
 * `state`: where the debt stands today (interest to today). The split is
 * worked out on the payment's date, interest first.
 */
export function repayView(input: { state: InterestState; owed: boolean; who: string; next: number | null; amount: number; date: Date; today: Date }, format: (n: number) => string): RepayView {
  const { owed, amount } = input;
  const on = dayOf(input.date) > dayOf(input.today) ? advance(input.state, input.date) : input.state;
  const left = balanceOf(on);
  const chips: RepayView['chips'] = [];
  if (owed) {
    if (left > 0.005) chips.push({ label: `Everything left ${format(left)}`, amount: left });
    if (left > 1) chips.push({ label: `Half ${format(r2(left / 2))}`, amount: r2(left / 2) });
  } else {
    if (input.next && input.next > 0.005 && input.next < left - 0.005) chips.push({ label: `Next due ${format(input.next)}`, amount: input.next });
    if (left > 0.005) chips.push({ label: `Everything left ${format(left)}`, amount: left });
  }
  if (!(amount > 0)) return { chips, line: null, over: null };
  const over = amount > left + 0.005 ? `That is ${format(r2(amount - left))} more than ${owed ? 'is owed to you' : 'you owe'}.` : null;
  const { state: after, split } = pay(on, Math.min(amount, left));
  const leftAfter = balanceOf(after);
  if (leftAfter <= 0.005) {
    return { chips, line: owed ? { strong: `${input.who} will owe you nothing after this.`, rest: 'The debt moves to Paid off.' } : { strong: 'This pays it off.', rest: 'The debt moves to Paid off.' }, over };
  }
  if (split.toInterest > 0.005) {
    return {
      chips,
      line: { strong: `Interest is worked out for you: ${format(toHundred(split.toInterest))} of this covers interest and ${format(toHundred(split.toPrincipal))} comes off the loan.`, rest: `${format(leftAfter)} left after this.` },
      over,
    };
  }
  return { chips, line: { strong: `${format(leftAfter)} ${owed ? 'still to come' : 'left'} after this.`, rest: null }, over };
}

// ---- D06 Payment plan ----

/** "Paid off by Aug 2027. 9 payments left, about 32,000 interest still to pay." */
export function planProjection(state: InterestState, plan: PlanLike | null, scheduled: Parameters<typeof repaymentSchedule>[2], format: (n: number) => string): string | null {
  const left = balanceOf(state);
  if (!(left > 0.005)) return null;
  if (!plan) return 'No repeating payment. Dated repayments still count.';
  const s = repaymentSchedule(left, plan, scheduled, 600, state.terms ? state : null);
  if (!s.paidOffOn) return state.terms ? 'At this amount it is never paid off: the interest grows faster than the payments.' : null;
  const count = s.events.filter((e) => e.amount > 0.005).length;
  const interest = toHundred(s.interestToPay);
  const head = `Paid off by ${monthYear(s.paidOffOn)}. ${count} ${count === 1 ? 'payment' : 'payments'} left`;
  return interest > 0 ? `${head}, about ${format(interest)} interest still to pay.` : `${head}.`;
}

/** D06N: "Bank loan, Afriland. Normally 75,000 on 28 Dec." and "The plan carries on with 75,000 on 28 Jan." */
export function nextOnlyWords(name: string, plan: PlanLike, afterNext: Date, format: (n: number) => string): { lead: string; after: string } {
  return { lead: `${name}. Normally ${format(plan.amount)} on ${short(plan.nextPaymentDate)}.`, after: `The plan carries on with ${format(plan.amount)} on ${short(afterNext)}.` };
}

// ---- D07 Full schedule ----

export interface ScheduleRow {
  key: string;
  /** "28 Dec", or "28 Feb to 28 Jul 2027" for a run. */
  date: string;
  line: string;
  amount: number;
  /** The events it stands for (one, or a run of equal payments). */
  events: ScheduleEvent[];
  oneOff: boolean;
}

export interface SchedulePage {
  summary: string | null;
  trend: 'shrinking' | 'growing' | 'flat';
  groups: { key: string; label: string; total: number; rows: ScheduleRow[] }[];
  footer: string | null;
}

function eventLine(e: ScheduleEvent, last: boolean, format: (n: number) => string): string {
  if (last) return e.toInterest > 0.005 ? `Last payment. Paid off. ${format(toHundred(e.toInterest))} interest.` : 'Last payment. Paid off.';
  const parts: string[] = [];
  if (e.toInterest > 0.005) parts.push(`${format(toHundred(e.toPrincipal))} loan, ${format(toHundred(e.toInterest))} interest`);
  else if (e.everything) parts.push('Everything left');
  parts.push(`${format(toHundred(Math.max(0, e.balanceAfter)))} after`);
  return `${parts.join('. ')}.`;
}

/**
 * The schedule by month: this month and next on their own, then "Later",
 * where a run of equal repeating payments folds into one row ("28 Feb to
 * 28 Jul 2027, 6 payments of 75,000"). The last payment says "Paid off".
 */
export function schedulePage(schedule: Schedule, today: Date, trend: SchedulePage['trend'], monthlyDrop: number | null, format: (n: number) => string): SchedulePage {
  const events = schedule.events.filter((e) => e.amount > 0.005);
  const lastKey = schedule.paidOffOn ? events[events.length - 1]?.key : null;
  const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const groups: SchedulePage['groups'] = [];
  const later: ScheduleEvent[] = [];
  for (const e of events) {
    const own = sameMonth(e.date, today) || sameMonth(e.date, next) || dayOf(e.date) < dayOf(today);
    if (!own) {
      later.push(e);
      continue;
    }
    const at = dayOf(e.date) < dayOf(today) ? today : e.date;
    const key = `${at.getFullYear()}-${at.getMonth()}`;
    let g = groups.find((x) => x.key === key);
    if (!g) {
      // This month and next never need the year.
      g = { key, label: ukDate(at, { month: 'long' }), total: 0, rows: [] };
      groups.push(g);
    }
    g.rows.push({ key: e.key, date: short(e.date), line: dayOf(e.date) < dayOf(today) ? `Overdue. ${eventLine(e, e.key === lastKey, format)}` : eventLine(e, e.key === lastKey, format), amount: e.amount, events: [e], oneOff: e.kind === 'scheduled' });
    g.total = r2(g.total + e.amount);
  }
  if (later.length) {
    const rows: ScheduleRow[] = [];
    let i = 0;
    while (i < later.length) {
      const e = later[i];
      let j = i;
      // A run: repeating payments of the same amount, never the last one.
      while (j + 1 < later.length && later[j + 1].kind === 'repeating' && e.kind === 'repeating' && Math.abs(later[j + 1].amount - e.amount) < 0.005 && later[j + 1].key !== lastKey) j++;
      if (j - i >= 2) {
        const run = later.slice(i, j + 1);
        rows.push({ key: run[0].key, date: `${short(run[0].date)} to ${long(run[run.length - 1].date)}`, line: `${run.length} payments of ${format(e.amount)}`, amount: r2(run.reduce((s, x) => s + x.amount, 0)), events: run, oneOff: false });
        i = j + 1;
      } else {
        rows.push({ key: e.key, date: e.date.getFullYear() !== today.getFullYear() ? long(e.date) : short(e.date), line: eventLine(e, e.key === lastKey, format), amount: e.amount, events: [e], oneOff: e.kind === 'scheduled' });
        i += 1;
      }
    }
    groups.push({ key: 'later', label: 'Later', total: r2(later.reduce((s, x) => s + x.amount, 0)), rows });
  }
  const interest = toHundred(schedule.interestToPay);
  const summary = trend === 'shrinking' && monthlyDrop && monthlyDrop > 0 ? `Down about ${format(toHundred(monthlyDrop))} a month` : trend === 'growing' ? 'The interest adds more than the plan pays' : events.length ? null : 'Nothing planned yet';
  return { summary, trend, groups, footer: interest > 0 ? `About ${format(interest)} interest still to pay at this plan.` : null };
}

/** How much a month the plan takes off, on average, between today and the paid-off date. */
export function monthlyDrop(todayBalance: number, today: Date, paidOffOn: Date | null): number | null {
  if (!paidOffOn || !(todayBalance > 0)) return null;
  const months = (paidOffOn.getFullYear() - today.getFullYear()) * 12 + paidOffOn.getMonth() - today.getMonth();
  return months > 0 ? todayBalance / months : todayBalance;
}

/** D07R: "75,000 on 28 Dec" and "Bank loan, Afriland. 68,600 off the loan, 6,400 interest." */
export function upcomingWords(name: string, e: ScheduleEvent, format: (n: number) => string): { title: string; sub: string } {
  const split = e.toInterest > 0.005 ? ` ${format(toHundred(e.toPrincipal))} off the loan, ${format(toHundred(e.toInterest))} interest.` : e.everything ? ' Everything left on that date.' : '';
  return { title: `${format(e.amount)} on ${short(e.date)}`, sub: `${name}.${split}` };
}

/** D07A: "Pays it off about 1 month sooner". */
export function soonerWords(withOut: Date | null, withIt: Date | null): string | null {
  if (!withOut || !withIt) return null;
  const months = (withOut.getFullYear() - withIt.getFullYear()) * 12 + withOut.getMonth() - withIt.getMonth();
  if (months <= 0) return null;
  return `Pays it off about ${months} ${months === 1 ? 'month' : 'months'} sooner`;
}

// ---- D08 All repayments ----

export interface RepaymentLike {
  id: string;
  date: Date;
  amount: number;
  toInterest: number;
  toPrincipal: number;
  wallet: string | null;
  transactionId: string | null;
  note: string;
}

export interface RepaymentsPage {
  summary: string;
  groups: { key: string; label: string; total: number; rows: { key: string; date: string; line: string; amount: number; ids: string[] }[] }[];
}

function fromWords(r: RepaymentLike, owed: boolean): string {
  return r.wallet ? `${owed ? 'Into' : 'From'} ${r.wallet}` : 'Not from a wallet';
}

/**
 * Newest first: the two latest months on their own, then "Earlier", where
 * runs of equal payments fold ("28 Jul to 28 Sep, 3 payments of 75,000")
 * and the first one ever says so.
 */
export function repaymentsPage(list: RepaymentLike[], owed: boolean, today: Date, format: (n: number) => string): RepaymentsPage {
  const sorted = [...list].sort((a, b) => b.date.getTime() - a.date.getTime());
  const total = r2(sorted.reduce((s, r) => s + r.amount, 0));
  const interest = r2(sorted.reduce((s, r) => s + r.toInterest, 0));
  const loan = r2(sorted.reduce((s, r) => s + r.toPrincipal, 0));
  const n = sorted.length;
  const head = `${owed ? 'Received' : 'Repaid'} ${format(total)} in ${n} ${n === 1 ? 'payment' : 'payments'}`;
  const summary = interest > 0.005 ? `${head}: ${format(loan)} off the loan, ${format(interest)} interest.` : `${head}.`;
  const firstId = sorted[n - 1]?.id;
  const line = (r: RepaymentLike) => {
    if (r.id === firstId && n > 1) return r.wallet ? `First payment, ${owed ? 'into' : 'from'} ${r.wallet}` : 'First payment, not from a wallet';
    return r.toInterest > 0.005 ? `${fromWords(r, owed)}. ${format(toHundred(r.toInterest))} interest.` : fromWords(r, owed);
  };
  const months: string[] = [];
  for (const r of sorted) {
    const k = `${r.date.getFullYear()}-${r.date.getMonth()}`;
    if (!months.includes(k)) months.push(k);
  }
  const ownMonths = months.slice(0, 2);
  const groups: RepaymentsPage['groups'] = [];
  const earlier: RepaymentLike[] = [];
  for (const r of sorted) {
    const k = `${r.date.getFullYear()}-${r.date.getMonth()}`;
    if (!ownMonths.includes(k)) {
      earlier.push(r);
      continue;
    }
    let g = groups.find((x) => x.key === k);
    if (!g) {
      g = { key: k, label: ukDate(r.date, { month: 'long', ...(r.date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) }), total: 0, rows: [] };
      groups.push(g);
    }
    g.rows.push({ key: r.id, date: short(r.date), line: line(r), amount: r.amount, ids: [r.id] });
    g.total = r2(g.total + r.amount);
  }
  if (earlier.length) {
    const rows: RepaymentsPage['groups'][number]['rows'] = [];
    let i = 0;
    while (i < earlier.length) {
      const r = earlier[i];
      let j = i;
      while (j + 1 < earlier.length && earlier[j + 1].id !== firstId && r.id !== firstId && Math.abs(earlier[j + 1].amount - r.amount) < 0.005) j++;
      if (j - i >= 2) {
        const run = earlier.slice(i, j + 1);
        rows.push({ key: run[0].id, date: `${short(run[run.length - 1].date)} to ${short(run[0].date)}`, line: `${run.length} payments of ${format(r.amount)}`, amount: r2(run.reduce((s, x) => s + x.amount, 0)), ids: run.map((x) => x.id) });
        i = j + 1;
      } else {
        rows.push({ key: r.id, date: short(r.date), line: line(r), amount: r.amount, ids: [r.id] });
        i += 1;
      }
    }
    groups.push({ key: 'earlier', label: 'Earlier', total: r2(earlier.reduce((s, x) => s + x.amount, 0)), rows });
  }
  return { summary, groups };
}

/** D08R: "75,000 on 28 Nov" and "From Afriland current account. 68,100 off the loan, 6,900 interest. No note." */
export function repaymentWords(r: RepaymentLike, owed: boolean, format: (n: number) => string): { title: string; sub: string; deleteLine: string } {
  const split = r.toInterest > 0.005 ? ` ${format(toHundred(r.toPrincipal))} off the loan, ${format(toHundred(r.toInterest))} interest.` : '';
  const note = r.note.trim() ? ` ${r.note.trim()}` : ' No note.';
  const kind = owed ? 'income' : 'expense';
  return {
    title: `${format(r.amount)} on ${short(r.date)}`,
    sub: `${fromWords(r, owed)}.${split}${note}`,
    deleteLine: r.transactionId && r.wallet ? `The balance goes back up by ${format(r.amount)} and the ${kind} in ${r.wallet} is removed.` : `The balance goes back up by ${format(r.amount)}.`,
  };
}
