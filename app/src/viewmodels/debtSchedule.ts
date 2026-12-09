// A debt's repayment schedule: the repeating plan's payments and the
// scheduled one-off repayments (FirestoreScheduledRepayment) together, in
// date order, with the balance owed after each. A scheduled repayment of
// "Everything left" pays the balance left on its date after every earlier
// repayment, planned and made (made ones are already out of the balance
// passed in), so it changes on its own when the balance or the plan does.
// Pure; tested in test/debtSchedule.test.ts.

import { addPlanInterval, nextPayment, type PlanLike } from './debt';
import { advance, balanceOf, pay, type InterestState } from './debtInterest';

const r2 = (n: number) => Math.round(n * 100) / 100;
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export interface ScheduledLike {
  id: string;
  date: Date;
  amountMode: 'set' | 'everything';
  amount: number | null;
  /** Already recorded on the debt: out of the balance, not scheduled any more. */
  recorded: boolean;
}

export interface ScheduleEvent {
  key: string;
  kind: 'repeating' | 'scheduled';
  scheduledId: string | null;
  date: Date;
  amount: number;
  everything: boolean;
  /** What's owed after it; below zero when set amounts add up to more than the balance. */
  balanceAfter: number;
  /** How it splits (interest first); all off the loan on a debt with no interest. */
  toInterest: number;
  toPrincipal: number;
}

export interface Schedule {
  events: ScheduleEvent[];
  /** Each scheduled repayment's amount now ("Everything left" resolved). */
  amountOf: Map<string, number>;
  /** How far the scheduled repayments go past what's owed (0 when they don't). */
  overBy: number;
  /** The day the last payment clears it; null when the plan never does. */
  paidOffOn: Date | null;
  /** Interest the plan still pays, to the day it is paid off. */
  interestToPay: number;
}

/**
 * The schedule from today on. The repeating plan stops once the balance is
 * gone; scheduled repayments always appear (an "Everything left" one after
 * the balance is gone is 0). On the same day, the repeating payment counts
 * first.
 *
 * With `interest` (where the debt stands today, from replayDebt), interest
 * accrues between payments, each payment pays it first, and `balance` is
 * read from that state instead. A plan that pays less than the interest
 * never clears it: the schedule stops at `limit` and paidOffOn is null.
 */
export function repaymentSchedule(
  balance: number,
  plan: PlanLike | null,
  scheduled: ScheduledLike[],
  limit = 600,
  interest: InterestState | null = null
): Schedule {
  const pending = scheduled.filter((s) => !s.recorded).sort((a, b) => dayOf(a.date) - dayOf(b.date) || a.id.localeCompare(b.id));
  const events: ScheduleEvent[] = [];
  const amountOf = new Map<string, number>();
  let state = interest;
  let left = state ? balanceOf(state) : r2(balance);
  let lowest = left;
  let interestToPay = 0;
  let paidOffOn: Date | null = null;

  // Before a payment on `date`: what is owed then (interest added).
  const owedOn = (date: Date) => {
    if (!state) return left;
    state = advance(state, date);
    left = r2(balanceOf(state) - Math.max(0, -lowest));
    return left;
  };
  const settle = (date: Date, amount: number): { toInterest: number; toPrincipal: number } => {
    const before = left;
    left = r2(left - amount);
    let split = { toInterest: 0, toPrincipal: amount };
    if (state) {
      const paid = pay(state, amount);
      state = paid.state;
      split = paid.split;
      interestToPay = r2(interestToPay + split.toInterest);
    }
    if (before > 0.005 && left <= 0.005 && !paidOffOn) paidOffOn = date;
    return split;
  };

  const first = nextPayment(plan);
  let repeatDate: Date | null = plan && first && plan.amount > 0 ? first.date : null;
  let repeatAmount = first?.amount ?? 0;
  let repeatCount = 0;
  let i = 0;

  while ((i < pending.length || (repeatDate && left > 0.005)) && events.length < limit) {
    const s = pending[i];
    const takeRepeat = repeatDate && left > 0.005 && (!s || dayOf(repeatDate) <= dayOf(s.date));
    if (takeRepeat && repeatDate && plan) {
      const owed = owedOn(repeatDate);
      const amount = r2(Math.min(repeatAmount, owed));
      const split = settle(repeatDate, amount);
      events.push({ key: `repeat:${repeatCount}`, kind: 'repeating', scheduledId: null, date: repeatDate, amount, everything: false, balanceAfter: left, ...split });
      repeatCount += 1;
      // After a one-off "next payment" override, the plan resumes on its own date.
      const nextDate: Date = repeatCount === 1 && plan.nextOverride ? plan.nextPaymentDate : addPlanInterval(repeatDate, plan.interval);
      repeatDate = dayOf(nextDate) <= dayOf(repeatDate) ? addPlanInterval(repeatDate, plan.interval) : nextDate;
      repeatAmount = plan.amount;
      continue;
    }
    if (!s) break;
    const everything = s.amountMode === 'everything';
    const owed = owedOn(s.date);
    const amount = everything ? r2(Math.max(0, owed)) : r2(Math.max(0, s.amount ?? 0));
    const split = settle(s.date, amount);
    lowest = Math.min(lowest, left);
    amountOf.set(s.id, amount);
    events.push({ key: `scheduled:${s.id}`, kind: 'scheduled', scheduledId: s.id, date: s.date, amount, everything, balanceAfter: left, ...split });
    i += 1;
  }
  return { events, amountOf, overBy: r2(Math.max(0, -lowest)), paidOffOn, interestToPay };
}

/** The balance expected just before `date`, leaving out one scheduled repayment (the one being edited). */
export function balanceBefore(
  balance: number,
  plan: PlanLike | null,
  scheduled: ScheduledLike[],
  date: Date,
  leaveOut: string | null = null,
  interest: InterestState | null = null
): number {
  const others = scheduled.filter((s) => s.id !== leaveOut);
  const { events } = repaymentSchedule(balance, plan, others, 600, interest);
  if (interest) {
    // Interest up to that day on what the earlier payments leave.
    let state = interest;
    for (const e of events) {
      if (dayOf(e.date) > dayOf(date) || (e.kind === 'scheduled' && dayOf(e.date) === dayOf(date))) break;
      state = pay(advance(state, e.date), e.amount).state;
    }
    return r2(balanceOf(advance(state, date)));
  }
  let left = balance;
  for (const e of events) {
    if (dayOf(e.date) > dayOf(date) || (e.kind === 'scheduled' && dayOf(e.date) === dayOf(date))) break;
    left = e.balanceAfter;
  }
  return r2(Math.max(0, left));
}

/**
 * The "Plan a repayment" form's Impact card and warnings: "Plans a 250,000
 * repayment on 15 Dec from UBA. Your debt would be fully repaid."
 */
export function scheduledImpact(
  input: { amount: number; date: Date; from: string | null; expected: number; overBy: number; everything: boolean },
  format: (n: number) => string
): { lines: string[]; warnings: string[]; tooMuch: boolean } {
  if (!(input.amount > 0)) {
    return { lines: [input.everything ? 'Nothing will be left to repay on that date.' : 'Enter the amount to see what changes.'], warnings: [], tooMuch: false };
  }
  const day = input.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const after = r2(input.expected - input.amount);
  const lines = [`Plans a ${format(input.amount)} repayment on ${day}${input.from ? ` from ${input.from}` : ''}.`];
  lines.push(after <= 0.005 ? 'Your debt would be fully repaid.' : `You would still owe ${format(after)} after it.`);
  const warnings: string[] = [];
  const tooMuch = !input.everything && input.amount > input.expected + 0.005;
  if (tooMuch) warnings.push(`That's more than the ${format(input.expected)} expected to be owed on ${day}.`);
  if (input.overBy > 0.005) warnings.push(`Your scheduled repayments add up to ${format(input.overBy)} more than what you owe.`);
  return { lines, warnings, tooMuch };
}

const shortDay = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * A debt's next payment and its plan in words, from the repeating plan
 * and the dated repayments together (owner, 7 Dec 2026): any planned
 * repayment gives a next payment, not only a repeating plan.
 *   - A repeating plan: its sentence (planSentence, passed in).
 *   - No repeating plan, dated repayments that clear what is owed:
 *     "Paid off in full on 12 Jan 2027" (one) or "Paid off by 12 Mar 2027,
 *     in 3 repayments".
 *   - Otherwise "Not set".
 */
export function debtNextAndPlan(
  balance: number,
  plan: PlanLike | null,
  scheduled: ScheduledLike[],
  repeatingSentence: string | null,
  interest: InterestState | null = null
): { next: { amount: number; date: Date } | null; planText: string; paysOff: boolean } {
  if (interest) balance = balanceOf(interest);
  if (balance <= 0.005) return { next: null, planText: plan && plan.isActive && repeatingSentence ? repeatingSentence : 'Not set', paysOff: false };
  const { events } = repaymentSchedule(balance, plan && plan.isActive ? plan : null, scheduled, 600, interest);
  const first = events.find((e) => e.amount > 0.005) ?? null;
  const next = first ? { amount: first.amount, date: first.date } : null;
  if (plan && plan.isActive && repeatingSentence) return { next, planText: repeatingSentence, paysOff: false };
  const dated = events.filter((e) => e.kind === 'scheduled' && e.amount > 0.005);
  const clearedAt = events.findIndex((e) => e.balanceAfter <= 0.005);
  if (dated.length && clearedAt >= 0) {
    const last = events[clearedAt];
    const count = events.slice(0, clearedAt + 1).filter((e) => e.amount > 0.005).length;
    return { next, planText: count === 1 ? `Paid off in full on ${shortDay(last.date)}` : `Paid off by ${shortDay(last.date)}, in ${count} repayments`, paysOff: true };
  }
  return { next, planText: 'Not set', paysOff: false };
}

export interface BalancePoint {
  date: Date;
  balance: number;
}

export interface BalanceOverTime {
  /** What has happened: the start, then the balance after each repayment, ending today (solid line). */
  past: BalancePoint[];
  /** The plan from today: today, then the balance after each planned payment (dashed line). */
  plan: BalancePoint[];
  today: BalancePoint;
  /** Growing when interest adds more than the plan takes off (or there is no plan). */
  trend: 'shrinking' | 'growing' | 'flat';
}

/**
 * The Balance over time chart (D07, W2): past solid, plan dashed, today
 * marked, and whether the debt is shrinking or growing.
 */
export function balanceOverTime(past: BalancePoint[], today: Date, todayBalance: number, schedule: Schedule, hasInterest: boolean): BalanceOverTime {
  const now = { date: today, balance: r2(todayBalance) };
  const history = [...past.filter((p) => dayOf(p.date) <= dayOf(today)), now];
  const plan = [now, ...schedule.events.filter((e) => e.amount > 0.005).map((e) => ({ date: e.date, balance: r2(Math.max(0, e.balanceAfter)) }))];
  let trend: BalanceOverTime['trend'] = 'flat';
  if (todayBalance > 0.005) {
    const last = plan[plan.length - 1].balance;
    if (schedule.paidOffOn || (plan.length > 1 && last < todayBalance - 0.005)) trend = 'shrinking';
    else if (hasInterest) trend = 'growing';
  }
  return { past: history, plan, today: now, trend };
}
