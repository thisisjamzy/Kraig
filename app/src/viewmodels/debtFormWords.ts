// The phone debt forms' words and checks (docs/screens/debts/phone
// D04-1 to D04-4, D04E, D04P-1 to D04P-4). Pure; tested in
// test/debtFormWords.test.ts.
//
// Live lines round to the nearest 100 (owner, 9 Dec 2026): "About
// 126,800 interest in the first year if nothing is repaid."

import { firstYearInterest, interestWords, startState, type InterestTerms } from './debtInterest';
import { repaymentSchedule } from './debtSchedule';
import { ukDate } from './debtsPage';
import type { PlanLike } from './debt';

const toHundred = (n: number) => Math.round(n / 100) * 100;
const long = (d: Date) => ukDate(d, { day: 'numeric', month: 'short', year: 'numeric' });
const short = (d: Date) => ukDate(d, { day: 'numeric', month: 'short' });
const monthYear = (d: Date) => ukDate(d, { month: 'short', year: 'numeric' });

/** The interest step's live line. */
export function interestPreview(principal: number, terms: InterestTerms | null, mode: 'taken' | 'planned', format: (n: number) => string): string | null {
  if (!terms || !(terms.rate > 0) || !(principal > 0)) return null;
  const n = toHundred(firstYearInterest(principal, terms));
  return mode === 'planned' ? `About ${format(n)} interest in the first year once it arrives.` : `About ${format(n)} interest in the first year if nothing is repaid.`;
}

/** The paying-back step's live line: when it is paid off and the interest on the way. */
export function planPreview(principal: number, startDate: Date, terms: InterestTerms | null, plan: PlanLike | null, format: (n: number) => string): string | null {
  if (!plan || !(plan.amount > 0) || !(principal > 0)) return null;
  const state = startState(principal, startDate, terms);
  const schedule = repaymentSchedule(principal, plan, [], 600, terms ? state : null);
  if (!schedule.paidOffOn) return terms ? 'At this amount it is never paid off: the interest grows faster than the payments.' : null;
  const interest = toHundred(schedule.interestToPay);
  return interest > 0 ? `Paid off by ${monthYear(schedule.paidOffOn)}. About ${format(interest)} interest in total.` : `Paid off by ${monthYear(schedule.paidOffOn)}.`;
}

/** The money step's line under the wallet: what is recorded. */
export function walletLine(amount: number, walletName: string | null, date: Date, format: (n: number) => string): string | null {
  if (!walletName || !(amount > 0)) return null;
  return `${format(amount)} is recorded as Debt financing income on ${short(date)}`;
}

/** Edit debt's two interest rows: "12% a year" and "Compound, monthly, from 28 May 2026". */
export function interestRows(terms: InterestTerms | null): { rate: string; how: string } {
  if (!terms || !(terms.rate > 0)) return { rate: 'No interest', how: 'Add a rate to work it out' };
  const w = interestWords(terms);
  const how = w.compounding ? `${w.method}, ${w.compounding.toLowerCase()}, from ${long(terms.startDate)}` : `${w.method}, from ${long(terms.startDate)}`;
  return { rate: w.rate, how };
}

/** Whether two sets of terms are the same (Edit debt only rewrites the interest when they differ). */
export function sameInterest(a: InterestTerms | null, b: InterestTerms | null): boolean {
  if (!a || !(a.rate > 0)) return !b || !(b.rate > 0);
  if (!b) return false;
  return a.rate === b.rate && a.ratePeriod === b.ratePeriod && a.method === b.method && (a.method === 'simple' || a.compounding === b.compounding) && a.startDate.getTime() === b.startDate.getTime();
}

export type FieldErrors = Partial<Record<string, string>>;

/** New debt: what stops a step from moving on. */
export function newDebtErrors(
  step: 1 | 2 | 3 | 4,
  f: { name: string; amount: string; cash: boolean; walletId: string; interestOn: boolean; rate: string; planOn: boolean; planAmount: string }
): FieldErrors {
  const e: FieldErrors = {};
  if (step === 1) {
    if (!f.name.trim()) e.name = 'Give it a name';
    if (!(Number(f.amount) > 0)) e.amount = 'Enter the amount';
  }
  if (step === 2 && f.cash && !f.walletId) e.wallet = 'Choose the wallet';
  if (step === 3 && f.interestOn && !(Number(f.rate) > 0)) e.rate = 'Enter the rate';
  if (step === 4 && f.planOn && !(Number(f.planAmount) > 0)) e.planAmount = 'Enter the amount';
  return e;
}

/** Plan a debt: what stops a step from moving on. */
export function planDebtErrors(step: 1 | 2 | 3 | 4, f: { name: string; amount: string; date: string; interestOn: boolean; rate: string }): FieldErrors {
  const e: FieldErrors = {};
  if (step === 1) {
    if (!f.name.trim()) e.name = 'Give it a name';
    if (!(Number(f.amount) > 0)) e.amount = 'Enter the amount';
    if (!f.date) e.date = 'Choose the date';
  }
  if (step === 3 && f.interestOn && !(Number(f.rate) > 0)) e.rate = 'Enter the rate';
  return e;
}

