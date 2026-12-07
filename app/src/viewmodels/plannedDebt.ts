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

/**
 * "What will this pay for?" (brief "income links", 7 Dec 2026, Part 5): the
 * Add uses picker links existing items to the debt's line; a new basket is
 * only made when chosen; "Decide later" does neither.
 */
export type DebtPurpose = { kind: 'link'; items: { bucketId: string; itemId: string }[] } | { kind: 'create' } | { kind: 'later' };

export function planDebtPurpose(purpose: DebtPurpose): { createBasket: boolean; links: { bucketId: string; itemId: string }[] } {
  if (purpose.kind === 'link') return { createBasket: false, links: purpose.items.map((i) => ({ bucketId: i.bucketId, itemId: i.itemId })) };
  return { createBasket: purpose.kind === 'create', links: [] };
}

const PRIORITY_RANK: Record<string, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3 };

/**
 * The items linked to a line in a month, wherever they are, in Priorities
 * order (Must have first, then due date, then priority), with the share
 * each takes from the line. "It came in partly" and "It did not happen"
 * work on these.
 */
export function linkedItemsOf<
  T extends { itemId: string; bucketId: string; bucketName: string; name: string; type: string; planned: number; funding: { lineId: string; amount: number }[]; due: Date | null; recurring: boolean; necessity: string | null; priority: string | null },
>(lineId: string, items: T[]): (T & { id: string; amount: number })[] {
  return items
    .filter((i) => i.type !== 'Income' && i.funding.some((f) => f.lineId === lineId))
    .map((i) => ({ ...i, id: `${i.bucketId}/${i.itemId}`, amount: i.funding.filter((f) => f.lineId === lineId).reduce((s, f) => s + f.amount, 0) }))
    .sort(
      (a, b) =>
        Number(b.necessity === 'MustHave') - Number(a.necessity === 'MustHave') ||
        (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity) ||
        (PRIORITY_RANK[a.priority ?? 'Medium'] ?? 2) - (PRIORITY_RANK[b.priority ?? 'Medium'] ?? 2) ||
        a.bucketName.localeCompare(b.bucketName) ||
        a.name.localeCompare(b.name)
    );
}
