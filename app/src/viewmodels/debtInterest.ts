// Interest on a debt (brief "Debts rebuild", Phase 1, 9 Dec 2026). Pure,
// tested in test/debtInterest.test.ts.
//
// A debt's standing is worked out by replaying what happened from the day
// it was taken: interest accrues, each repayment pays the interest due
// first and the rest comes off the loan.
//
//   Simple: the loan outstanding x the rate x the periods elapsed, counted
//   in the rate's own period ("2 % a month" is exactly 2 % for a calendar
//   month, whatever its length). It accrues day by day and never earns
//   interest itself.
//
//   Compound: the rate is converted to the compounding period (12 % a year
//   compounded monthly is 1 % a month) and interest is added on each
//   compounding date, counted from when interest starts. It is worked out
//   on the balance over the period, day by day, so a repayment in the
//   middle of a period counts from its day. Between compounding dates
//   nothing more is owed yet. Added interest earns interest from then on.
//
// A debt with no interest gives exactly what it always did: what is left is
// the amount borrowed less everything repaid.

export type RatePeriod = 'year' | 'month' | 'week' | 'day';
export type Compounding = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface InterestTerms {
  /** 12 means 12 %. */
  rate: number;
  ratePeriod: RatePeriod;
  method: 'simple' | 'compound';
  /** Only for compound; null otherwise. */
  compounding: Compounding | null;
  startDate: Date;
}

export interface RepaymentLike {
  id: string;
  date: Date;
  amount: number;
  /** Orders repayments on the same day (oldest first). */
  createdAt?: Date | null;
}

export interface Split {
  toInterest: number;
  toPrincipal: number;
}

const DAY = 86_400_000;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A whole-day number for a local date, safe across clock changes. */
export const dayNumber = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
const fromDayNumber = (n: number) => {
  const u = new Date(n * DAY);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
};

/** `months` calendar months after `anchor`, kept on the anchor's day (or the month's last day). */
function addMonthsKept(anchor: Date, months: number): Date {
  const y = anchor.getFullYear();
  const m = anchor.getMonth() + months;
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(anchor.getDate(), last));
}

const PER_YEAR: Record<RatePeriod, number> = { year: 1, month: 12, week: 52, day: 365 };
const COMPOUND_PERIOD: Record<Compounding, RatePeriod> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };

/** The k-th period boundary after `start`, as a day number. */
export function boundary(start: Date, period: RatePeriod, k: number): number {
  if (period === 'day') return dayNumber(start) + k;
  if (period === 'week') return dayNumber(start) + 7 * k;
  return dayNumber(addMonthsKept(start, period === 'month' ? k : 12 * k));
}

/** Periods from `start` to day `day`, in calendar terms, with the fraction of the current one. */
export function periodsSince(start: Date, period: RatePeriod, day: number): number {
  const s = dayNumber(start);
  if (day <= s) return 0;
  if (period === 'day') return day - s;
  if (period === 'week') return (day - s) / 7;
  const step = period === 'month' ? 1 : 12;
  const at = fromDayNumber(day);
  let k = Math.floor(((at.getFullYear() - start.getFullYear()) * 12 + (at.getMonth() - start.getMonth())) / step);
  while (k > 0 && boundary(start, period, k) > day) k -= 1;
  while (boundary(start, period, k + 1) <= day) k += 1;
  const a = boundary(start, period, k);
  const b = boundary(start, period, k + 1);
  return k + (day - a) / (b - a);
}

/** The rate for one compounding period, as a fraction (12 % a year monthly: 0.01). */
export function periodicRate(terms: InterestTerms): number {
  if (terms.method !== 'compound' || !terms.compounding) return terms.rate / 100;
  return ((terms.rate / 100) * PER_YEAR[terms.ratePeriod]) / PER_YEAR[COMPOUND_PERIOD[terms.compounding]];
}

/** Where a debt stands on one day while it is replayed. */
export interface InterestState {
  terms: InterestTerms | null;
  /** The day it stands on. */
  day: number;
  /** The loan still outstanding. */
  principal: number;
  /** Interest charged and not yet paid. */
  interestDue: number;
  /** Compound: the compounding period it is in, and balance x days so far in it. */
  period: number;
  weighted: number;
  /** Totals since the start. */
  interestAccrued: number;
  interestPaid: number;
  principalRepaid: number;
}

export function startState(principal: number, startDate: Date, terms: InterestTerms | null): InterestState {
  const t = terms && terms.rate > 0 ? terms : null;
  return {
    terms: t,
    day: dayNumber(startDate),
    principal: r2(principal),
    interestDue: 0,
    period: 0,
    weighted: 0,
    interestAccrued: 0,
    interestPaid: 0,
    principalRepaid: 0,
  };
}

export const balanceOf = (s: InterestState) => r2(Math.max(0, s.principal + s.interestDue));

function charge(s: InterestState, amount: number): InterestState {
  const a = r2(amount);
  if (a <= 0) return s;
  return { ...s, interestDue: r2(s.interestDue + a), interestAccrued: r2(s.interestAccrued + a) };
}

/** Moves the state on to `date`, adding the interest that accrues on the way. */
export function advance(state: InterestState, date: Date): InterestState {
  const to = dayNumber(date);
  if (to <= state.day) return state;
  const t = state.terms;
  if (!t) return { ...state, day: to };
  const start = dayNumber(t.startDate);
  let s = state;
  if (s.day < start) {
    if (to <= start) return { ...s, day: to };
    s = { ...s, day: start, period: 0, weighted: 0 };
  }

  if (t.method === 'simple' || !t.compounding) {
    const periods = periodsSince(t.startDate, t.ratePeriod, to) - periodsSince(t.startDate, t.ratePeriod, s.day);
    return { ...charge(s, Math.max(0, s.principal) * (t.rate / 100) * periods), day: to };
  }

  const unit = COMPOUND_PERIOD[t.compounding];
  const rate = periodicRate(t);
  let { period, weighted } = s;
  let day = s.day;
  let next = boundary(t.startDate, unit, period + 1);
  while (next <= to) {
    weighted += balanceOf(s) * (next - day);
    const length = next - boundary(t.startDate, unit, period);
    s = charge(s, (rate * weighted) / length);
    period += 1;
    weighted = 0;
    day = next;
    next = boundary(t.startDate, unit, period + 1);
  }
  weighted += balanceOf(s) * (to - day);
  return { ...s, day: to, period, weighted };
}

/** A repayment on the state's day: the interest due first, then the loan. */
export function pay(state: InterestState, amount: number): { state: InterestState; split: Split } {
  const paid = r2(Math.max(0, amount));
  const toInterest = r2(Math.min(paid, Math.max(0, state.interestDue)));
  const toPrincipal = r2(paid - toInterest);
  const principal = r2(Math.max(0, state.principal - toPrincipal));
  const interestDue = r2(state.interestDue - toInterest);
  // Paying everything off closes the debt: the days already in this
  // compounding period are not charged afterwards.
  const cleared = principal + interestDue <= 0.005;
  return {
    state: {
      ...state,
      ...(cleared ? { weighted: 0 } : {}),
      interestDue,
      principal,
      interestPaid: r2(state.interestPaid + toInterest),
      principalRepaid: r2(state.principalRepaid + toPrincipal),
    },
    split: { toInterest, toPrincipal },
  };
}

/** What a payment of `amount` on `date` would split into, from a state on or before that day. */
export function splitOn(state: InterestState, date: Date, amount: number): Split {
  return pay(advance(state, date), amount).split;
}

export interface DebtLike {
  principalAmount: number;
  startDate: Date;
  interest: InterestTerms | null;
}

export function byPaymentOrder(a: RepaymentLike, b: RepaymentLike): number {
  return dayNumber(a.date) - dayNumber(b.date) || (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) || a.id.localeCompare(b.id);
}

export interface Replay {
  /** Where it stands on `asOf` (or the last repayment's day, if later). */
  state: InterestState;
  /** Each repayment's split, by id. */
  splits: Map<string, Split>;
  /** The balance after each repayment, in payment order, for the Balance over time chart. */
  points: { date: Date; balance: number }[];
}

/** Replays a debt's repayments from the day it was taken to `asOf`. */
export function replayDebt(debt: DebtLike, repayments: RepaymentLike[], asOf: Date): Replay {
  let state = startState(debt.principalAmount, debt.startDate, debt.interest);
  const splits = new Map<string, Split>();
  const points: { date: Date; balance: number }[] = [{ date: debt.startDate, balance: balanceOf(state) }];
  for (const r of [...repayments].sort(byPaymentOrder)) {
    state = advance(state, r.date);
    const paid = pay(state, r.amount);
    state = paid.state;
    splits.set(r.id, paid.split);
    points.push({ date: r.date, balance: balanceOf(state) });
  }
  state = advance(state, asOf);
  return { state, splits, points };
}

export interface DebtStanding {
  /** What is left to pay today: the loan outstanding plus interest due. */
  left: number;
  principalLeft: number;
  interestDue: number;
  interestAccrued: number;
  interestPaid: number;
  principalRepaid: number;
  totalRepaid: number;
}

export function standingOf(state: InterestState): DebtStanding {
  return {
    left: balanceOf(state),
    principalLeft: r2(Math.max(0, state.principal)),
    interestDue: r2(Math.max(0, state.interestDue)),
    interestAccrued: state.interestAccrued,
    interestPaid: state.interestPaid,
    principalRepaid: state.principalRepaid,
    totalRepaid: r2(state.interestPaid + state.principalRepaid),
  };
}

/** Where a debt stands today. */
export function debtStanding(debt: DebtLike, repayments: RepaymentLike[], today: Date): DebtStanding {
  return standingOf(replayDebt(debt, repayments, today).state);
}

/**
 * The New debt form's live line: interest in the first year if nothing is
 * repaid ("About 45,000 interest in the first year if nothing is repaid").
 */
export function firstYearInterest(principal: number, terms: InterestTerms | null): number {
  if (!terms || !(terms.rate > 0) || !(principal > 0)) return 0;
  const s = startState(principal, terms.startDate, terms);
  return advance(s, addMonthsKept(terms.startDate, 12)).interestAccrued;
}

const RATE_WORD: Record<RatePeriod, string> = { year: 'a year', month: 'a month', week: 'a week', day: 'a day' };
const COMPOUND_WORD: Record<Compounding, string> = { daily: 'daily', weekly: 'weekly', monthly: 'monthly', yearly: 'yearly' };

/** The Interest tile: "12% a year" over "Compound" (or "None"). */
export function interestWords(terms: InterestTerms | null): { rate: string; method: string; compounding: string | null } {
  if (!terms || !(terms.rate > 0)) return { rate: 'None', method: '', compounding: null };
  const rate = `${Number(terms.rate.toFixed(4))}% ${RATE_WORD[terms.ratePeriod]}`;
  if (terms.method === 'compound' && terms.compounding) return { rate, method: 'Compound', compounding: COMPOUND_WORD[terms.compounding] };
  return { rate, method: 'Simple', compounding: null };
}
