// Savings goals (money planning brief, revision 4, section 4): money set
// aside in a savings wallet towards a target by a date. Pure maths for the
// goal screens and test 3; the wallet rule for test 4.

import { isSavingsAccount } from './wallets';
import { wholePercent } from './budgetCard';
import type { GoalSource } from '@/src/shared/firestore/types';

/** The step a monthly amount to set aside rounds up to (4.2). */
export function savingStep(currency: string | null | undefined): number {
  switch ((currency ?? 'XAF').toUpperCase()) {
    case 'XAF':
    case 'FCFA':
    case 'XOF':
      return 1_000;
    default:
      return 1;
  }
}

/** Whole months to the target date, this month included (Dec 2026 to May 2027 is 6). Never below 1. */
export function monthsLeft(today: Date, targetDate: Date): number {
  const n = (targetDate.getFullYear() - today.getFullYear()) * 12 + (targetDate.getMonth() - today.getMonth()) + 1;
  return Math.max(1, n);
}

/** What the goal's sources plan to put in each month (fixed amounts; a left-over source plans nothing it can promise). */
export function plannedMonthly(sources: GoalSource[]): number {
  return sources.filter((s) => s.type === 'income' && (s.mode ?? 'fixed') === 'fixed').reduce((sum, s) => sum + (s.amount ?? 0), 0);
}

export type GoalStatus = 'reached' | 'on_track' | 'behind' | 'nothing_planned';

export interface GoalPlan {
  saved: number;
  left: number;
  months: number;
  /** Left / months, rounded up to the saving step. */
  neededMonthly: number;
  planned: number;
  status: GoalStatus;
  /** On track: what the plan reaches beyond the target by the date. */
  spare: number;
  /** Behind: how much more a month it needs. */
  behindBy: number;
  /** Whole percent saved, never 100 while short. */
  percent: number;
}

export function goalPlan(goal: { target: number; targetDate: Date; sources: GoalSource[] }, saved: number, today: Date, currency?: string | null): GoalPlan {
  const left = Math.max(0, goal.target - saved);
  const months = monthsLeft(today, goal.targetDate);
  const step = savingStep(currency);
  const neededMonthly = left > 0 ? Math.ceil(left / months / step) * step : 0;
  const planned = plannedMonthly(goal.sources);
  const percent = wholePercent(saved, goal.target);
  if (left <= 0) return { saved, left, months, neededMonthly, planned, status: 'reached', spare: saved - goal.target, behindBy: 0, percent };
  if (planned <= 0) return { saved, left, months, neededMonthly, planned, status: 'nothing_planned', spare: 0, behindBy: neededMonthly, percent };
  if (planned >= neededMonthly) return { saved, left, months, neededMonthly, planned, status: 'on_track', spare: saved + planned * months - goal.target, behindBy: 0, percent };
  return { saved, left, months, neededMonthly, planned, status: 'behind', spare: 0, behindBy: neededMonthly - planned, percent };
}

/** Saved = contributions tagged to the goal (transfers into its wallet with its goalId). */
export function savedFor(goalId: string, transfers: { goalId?: string | null; amount: number }[]): number {
  return transfers.filter((t) => t.goalId === goalId).reduce((s, t) => s + t.amount, 0);
}

export const GOAL_WALLET_MESSAGE = 'Goals live in a savings wallet. Pick one or create one.';

/** 4.2: a goal's wallet must be a savings wallet. Null when it is; the message when not. */
export function goalWalletError(wallet: { type: string } | null | undefined): string | null {
  return wallet && isSavingsAccount(wallet) ? null : GOAL_WALLET_MESSAGE;
}
