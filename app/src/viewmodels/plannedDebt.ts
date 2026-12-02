// Planned debt (brief "funding and planned debt", Part 3), the pure parts:
// which debts count in debt figures, which forecast scenarios take a
// planned debt, what a partial amount covers, and the "At risk" cards.
// Tested in test/plannedDebt.test.ts.

import type { DebtStatus, PlannedDebtConfidence } from '@/src/shared/firestore/types';

export type Scenario = 'cautious' | 'expected' | 'optimistic';

export const CONFIDENCE_LABEL: Record<PlannedDebtConfidence, string> = { confirmed: 'Confirmed', likely: 'Likely', uncertain: 'Uncertain' };

/** A debt that exists: not planned, and not one that never happened. */
export function isRealDebt(debt: { status?: DebtStatus | null }): boolean {
  return debt.status !== 'planned' && debt.status !== 'not_happened';
}

export function isPlannedDebt(debt: { status?: DebtStatus | null }): boolean {
  return debt.status === 'planned';
}

/**
 * Whether a scenario counts a planned debt: Cautious only Confirmed,
 * Expected Confirmed and Likely, Optimistic all three. Its planned
 * repayments follow the same rule, so the money never shows coming in
 * without the repayments going out.
 */
export function countsInScenario(confidence: PlannedDebtConfidence | null | undefined, scenario: Scenario): boolean {
  const c = confidence ?? 'likely';
  if (scenario === 'optimistic') return true;
  if (scenario === 'expected') return c !== 'uncertain';
  return c === 'confirmed';
}

/**
 * "It came in partly": the funded items, in Priorities order, ticked while
 * the running total fits in what arrived. The user can change the ticks.
 */
export function coveredByPartial<T extends { id: string; amount: number }>(items: T[], received: number): { covered: Set<string>; running: { id: string; total: number; fits: boolean }[] } {
  const covered = new Set<string>();
  let used = 0;
  const running: { id: string; total: number; fits: boolean }[] = [];
  for (const item of items) {
    const fits = used + item.amount <= received + 0.004;
    if (fits) {
      used += item.amount;
      covered.add(item.id);
    }
    running.push({ id: item.id, total: Math.round((used + (fits ? 0 : item.amount)) * 100) / 100, fits });
  }
  return { covered, running };
}

export interface AtRiskDebt {
  debtId: string;
  name: string;
  expectedDate: Date;
  /** Funded items due before the money is expected. */
  items: { name: string; due: Date }[];
  text: string;
}

const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/**
 * "Rent and School fees depend on Loan from SGC, expected 10 Jan, after
 * they are due." One card per planned debt rated Likely or Uncertain that
 * funds items due before its expected date.
 */
export function atRiskDebts(
  debts: { id: string; name: string; status?: DebtStatus | null; confidence?: PlannedDebtConfidence | null; expectedDate: Date | null; incomeLineId: string | null }[],
  funded: { name: string; due: Date | null; fundingLineId: string | null }[]
): AtRiskDebt[] {
  const out: AtRiskDebt[] = [];
  for (const d of debts) {
    if (d.status !== 'planned' || !d.expectedDate || !d.incomeLineId) continue;
    if ((d.confidence ?? 'likely') === 'confirmed') continue;
    const early = funded.filter((f) => f.fundingLineId === d.incomeLineId && f.due && f.due < d.expectedDate!).map((f) => ({ name: f.name, due: f.due! }));
    if (!early.length) continue;
    const names = early.length <= 2 ? early.map((e) => e.name).join(' and ') : `${early.slice(0, 2).map((e) => e.name).join(', ')} and ${early.length - 2} more`;
    out.push({
      debtId: d.id,
      name: d.name,
      expectedDate: d.expectedDate,
      items: early,
      text: `${names} ${early.length === 1 ? 'depends' : 'depend'} on ${d.name}, expected ${day(d.expectedDate)}, after ${early.length === 1 ? 'it is' : 'they are'} due.`,
    });
  }
  return out;
}
