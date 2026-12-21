'use client';

// Development only: the web Debts list pages (brief "Debts rebuild",
// Phase 8) on the designs' sample figures: ?screen=W1, W1b, W1P (Paid), W1C or W1A (Archived).

import dynamic from 'next/dynamic';
import type { ArchivedDebt } from '@/src/viewmodels/debtsPage';
import { useState } from 'react';
import type { DebtFigures } from '@/src/viewmodels/debtsPage';
import { repaymentMonth } from '@/src/viewmodels/debtRepaymentMonths';

// Loaded on demand, so the web screens stay out of the phone line.
const DebtsWebClosedView = dynamic(() => import('@/src/screens/DebtsWeb/DebtsWebClosedScreen').then((m) => m.DebtsWebClosedView), { ssr: false });
const DebtsWebRepaymentsView = dynamic(() => import('@/src/screens/DebtsWeb/DebtsWebRepaymentsScreen').then((m) => m.DebtsWebRepaymentsView), { ssr: false });
const DebtsWebListView = dynamic(() => import('@/src/screens/DebtsWeb/DebtsWebListScreen').then((m) => m.DebtsWebListView), { ssr: false });

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const today = d(2026, 12, 9);
const f = (over: Partial<DebtFigures>): DebtFigures => ({
  id: 'x', name: 'Debt', lender: '', direction: 'owe', status: 'active', principal: 100_000, left: 100_000, totalRepaid: 0, principalRepaid: 0,
  next: null, upcoming: [], paidOffAt: null, settledAt: null, expectedAmount: 0, expectedDate: null, paysForBaskets: 0, ...over,
});
const terms = { rate: 12, ratePeriod: 'year' as const, method: 'compound' as const, compounding: 'monthly' as const, startDate: d(2026, 5, 28) };

const debts: DebtFigures[] = [
  f({ id: 'bank', name: 'Bank loan, Afriland', lender: 'Afriland', principal: 1_000_000, left: 640_000, totalRepaid: 405_000, principalRepaid: 360_000, interestAccrued: 45_000, terms, startDate: d(2026, 5, 28),
    next: { amount: 75_000, date: d(2026, 12, 28) }, upcoming: [{ date: d(2026, 12, 28), amount: 75_000, from: 'Afriland current account', last: false, toInterest: 6_420 }] }),
  f({ id: 'phone', name: 'Phone on credit', lender: 'Tech Hub Limbe', principal: 100_000, left: 65_000, totalRepaid: 35_000, principalRepaid: 35_000, startDate: d(2026, 9, 1),
    next: { amount: 20_000, date: d(2026, 12, 1) }, upcoming: [{ date: d(2026, 12, 1), amount: 20_000, from: null, last: false }] }),
  f({ id: 'family', name: 'Family loan, Uncle Peter', lender: 'Family', principal: 100_000, left: 80_000, totalRepaid: 40_000, principalRepaid: 20_000, startDate: d(2026, 3, 15) }),
  f({ id: 'marie', name: 'Marie pays you back', lender: 'Marie', direction: 'owed', principal: 100_000, left: 75_000, totalRepaid: 25_000, principalRepaid: 25_000, startDate: d(2026, 8, 2),
    next: { amount: 25_000, date: d(2026, 12, 15) }, upcoming: [{ date: d(2026, 12, 15), amount: 25_000, from: null, last: false }] }),
  f({ id: 'sgc', name: 'Loan from SGC', status: 'planned', left: 0, expectedAmount: 500_000, expectedDate: d(2027, 1, 10), paysForBaskets: 2, confidence: 'likely', createdAt: d(2026, 12, 2), terms }),
  f({ id: 'laptop', name: 'Laptop loan, Ecobank', lender: 'Ecobank', principal: 450_000, left: 0, totalRepaid: 450_000, startDate: d(2026, 1, 10), paidOffAt: d(2026, 9, 14) }),
  f({ id: 'school', name: 'School fees, Aunt Grace', lender: 'Family', principal: 200_000, left: 0, totalRepaid: 200_000, startDate: d(2025, 9, 5), paidOffAt: d(2026, 3, 2) }),
  f({ id: 'moto', name: 'Moto loan, Paul', lender: 'Friend', status: 'forgiven', principal: 60_000, left: 0, totalRepaid: 0, startDate: d(2026, 2, 3), settledAt: d(2026, 11, 20) }),
  f({ id: 'event', name: 'Event loan, Mboa Finance', status: 'not_happened', left: 0, expectedAmount: 300_000, expectedDate: d(2026, 10, 15), createdAt: d(2026, 9, 20) }),
];

const paid = [
  { id: 'r7', debtId: 'family', date: d(2026, 12, 3), amount: 10_000, fromWallet: false },
  { id: 'r6', debtId: 'bank', date: d(2026, 11, 28), amount: 75_000, fromWallet: true },
];
function MonthPreview() {
  const [month, setMonth] = useState('2026-12');
  const view = repaymentMonth(debts, paid, month, today);
  return <DebtsWebRepaymentsView view={view} onPrev={() => view.prev && setMonth(view.prev)} onNext={() => view.next && setMonth(view.next)} />;
}


const SAMPLE_ARCHIVED: ArchivedDebt[] = [
  { id: 'phone', name: 'Phone on credit', status: 'active', direction: 'owe', amount: 20_000, archivedAt: new Date(2026, 9, 2) },
  { id: 'car', name: 'Car loan', status: 'planned', direction: 'owe', amount: 2_000_000, archivedAt: new Date(2026, 11, 1) },
];

export function WebPreview({ screen }: { screen: string }) {
  if (screen === 'W1R') return <MonthPreview />;
  if (screen === 'W1C') return <DebtsWebClosedView figures={debts} loading={false} error={null} />;
  if (screen === 'W1A') return <DebtsWebClosedView figures={debts} archived={SAMPLE_ARCHIVED} onRestore={async () => {}} loading={false} error={null} kind="archived" />;
  return (
    <DebtsWebListView
      figures={debts}
      today={today}
      closed={{ paidOff: 2, settled: 1, notHappened: 1 }}
      basket={{ available: 120_000, remaining: 95_000 }}
      loading={false}
      error={null}
      initialTab={screen === 'W1b' ? 'planned' : screen === 'W1P' ? 'paid' : 'owe'}
    />
  );
}
