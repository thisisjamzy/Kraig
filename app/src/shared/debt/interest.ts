// Stored debts and repayments to the interest engine
// (src/viewmodels/debtInterest.ts), and the figures every repayment write
// stores back. A debt without the interest fields (every debt before 9 Dec
// 2026) reads as no interest, with interest accrued and paid 0 and the loan
// repaid equal to everything repaid: exactly what it showed before.

import type { Timestamp } from 'firebase/firestore';
import {
  advance,
  balanceOf,
  boundary,
  dayNumber,
  periodsSince,
  replayDebt,
  standingOf,
  type DebtLike,
  type InterestState,
  type InterestTerms,
  type RepaymentLike,
  type Split,
} from '@/src/viewmodels/debtInterest';
import type { FirestoreDebtInterest } from '@/src/shared/firestore/types';

type DateLike = Timestamp | Date | { toDate(): Date } | null | undefined;
const toDate = (v: DateLike): Date | null => (v == null ? null : v instanceof Date ? v : typeof v.toDate === 'function' ? v.toDate() : null);

export interface StoredDebtLike {
  principalAmount: number;
  startDate: DateLike;
  interest?: (Omit<FirestoreDebtInterest, 'startDate'> & { startDate: DateLike }) | null;
}

export interface StoredRepaymentLike {
  id: string;
  amount: number;
  date: DateLike;
  createdAt?: DateLike;
}

/** The debt's interest terms, or null for none (missing, or a 0 rate). */
export function interestTermsOf(debt: StoredDebtLike): InterestTerms | null {
  const i = debt.interest;
  if (!i || !(Number(i.rate) > 0)) return null;
  const start = toDate(i.startDate) ?? toDate(debt.startDate) ?? new Date();
  return {
    rate: Number(i.rate),
    ratePeriod: i.ratePeriod,
    method: i.method,
    compounding: i.method === 'compound' ? (i.compounding ?? 'monthly') : null,
    startDate: start,
  };
}

export function debtLikeOf(debt: StoredDebtLike): DebtLike {
  return { principalAmount: Number(debt.principalAmount) || 0, startDate: toDate(debt.startDate) ?? new Date(0), interest: interestTermsOf(debt) };
}

export function repaymentLikesOf(list: StoredRepaymentLike[]): RepaymentLike[] {
  return list.map((r) => ({ id: r.id, amount: Number(r.amount) || 0, date: toDate(r.date) ?? new Date(0), createdAt: toDate(r.createdAt) }));
}

export interface DebtFigures {
  currentBalance: number;
  totalRepaid: number;
  interestAccrued: number;
  interestPaid: number;
  principalRepaid: number;
}

/**
 * The figures a debt stores after a repayment write, worked out from every
 * repayment, and each repayment's split. `asOf` is today: what is left
 * includes the interest added up to it.
 */
export function debtFigures(debt: StoredDebtLike, repayments: StoredRepaymentLike[], asOf: Date): { figures: DebtFigures; splits: Map<string, Split>; state: InterestState } {
  const { state, splits } = replayDebt(debtLikeOf(debt), repaymentLikesOf(repayments), asOf);
  const s = standingOf(state);
  const totalRepaid = Math.round(repayments.reduce((sum, r) => sum + (Number(r.amount) || 0), 0) * 100) / 100;
  return {
    figures: { currentBalance: s.left, totalRepaid, interestAccrued: s.interestAccrued, interestPaid: s.interestPaid, principalRepaid: s.principalRepaid },
    splits,
    state,
  };
}

/** Where a debt stands today, for the screens. */
export function debtStateToday(debt: StoredDebtLike, repayments: StoredRepaymentLike[], today: Date): InterestState {
  return replayDebt(debtLikeOf(debt), repaymentLikesOf(repayments), today).state;
}

/** True when a stored split differs from the one worked out now. */
export function splitChanged(stored: { toInterest?: number; toPrincipal?: number } | undefined, split: Split | undefined): boolean {
  if (!split) return false;
  return Math.abs((stored?.toInterest ?? -1) - split.toInterest) > 0.005 || Math.abs((stored?.toPrincipal ?? -1) - split.toPrincipal) > 0.005;
}

const COMPOUND_UNIT = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' } as const;

/**
 * Where a debt stands today from its stored figures alone, when its
 * repayments are not to hand (the Debt repayments budget lines, lists):
 * the loan and interest left on `interestAsOf` (the day of the last
 * repayment write), with the balance taken as unchanged since its
 * compounding period began, then moved on to today. Use debtStateToday
 * when the repayments are loaded.
 */
export function stateFromStored(
  debt: StoredDebtLike & {
    currentBalance?: number;
    interestAccrued?: number;
    interestPaid?: number;
    principalRepaid?: number;
    totalRepaid?: number;
    interestAsOf?: DateLike;
  },
  today: Date
): InterestState {
  const terms = interestTermsOf(debt);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  if (!terms) {
    const left = Math.max(0, Number(debt.currentBalance ?? 0) || 0);
    return { terms: null, day: dayNumber(today), principal: left, interestDue: 0, period: 0, weighted: 0, interestAccrued: 0, interestPaid: 0, principalRepaid: debt.totalRepaid ?? 0 };
  }
  const principalAmount = Number(debt.principalAmount) || 0;
  const repaidLoan = debt.principalRepaid ?? debt.totalRepaid ?? 0;
  const asOf = toDate(debt.interestAsOf) ?? toDate(debt.startDate) ?? today;
  const day = Math.min(dayNumber(asOf), dayNumber(today));
  const base: InterestState = {
    terms,
    day,
    principal: Math.max(0, r2(principalAmount - repaidLoan)),
    interestDue: Math.max(0, r2((debt.interestAccrued ?? 0) - (debt.interestPaid ?? 0))),
    period: 0,
    weighted: 0,
    interestAccrued: debt.interestAccrued ?? 0,
    interestPaid: debt.interestPaid ?? 0,
    principalRepaid: repaidLoan,
  };
  let state = base;
  if (terms.method === 'compound' && terms.compounding && day > dayNumber(terms.startDate)) {
    const unit = COMPOUND_UNIT[terms.compounding];
    const period = Math.floor(periodsSince(terms.startDate, unit, day));
    // Days already in this period, at the balance then.
    state = { ...base, period, weighted: balanceOf(base) * (day - boundary(terms.startDate, unit, period)) };
  }
  return advance(state, today);
}

/**
 * Where a debt stands today for the screens: replayed from its repayments
 * when it has interest and they are loaded, else from what it stores (a
 * debt with no interest: what is left is its currentBalance, as always).
 */
export function standingStateOf(
  debt: Parameters<typeof stateFromStored>[0],
  repayments: StoredRepaymentLike[] | null,
  today: Date
): InterestState {
  if (interestTermsOf(debt) && repayments) return debtStateToday(debt, repayments, today);
  return stateFromStored(debt, today);
}
