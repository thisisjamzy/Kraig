'use client';

// Development only (app/dev/debts/phone): the phone Debts views on the
// designs' sample figures. Lives in src/routes because only routes reach
// the phone line (docs/UI-LINES.md).

import { DebtsListView } from '@/src/phone/screens/DebtsList/DebtsListScreen';
import { DebtDetailView } from '@/src/phone/screens/DebtDetail/DebtDetailScreen';
import { DebtNewScreen } from '@/src/phone/screens/DebtNew/DebtNewScreen';
import { PlanDebtScreen } from '@/src/phone/screens/PlanDebt/PlanDebtScreen';
import { debtsPage, type DebtFigures } from '@/src/viewmodels/debtsPage';
import { debtDetailPage, type DetailInput } from '@/src/viewmodels/debtDetailPage';
import { formatMoney } from '@/src/widgets/Money/Money';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const today = d(2026, 12, 8);

const f = (over: Partial<DebtFigures>): DebtFigures => ({
  id: 'x', name: 'Debt', lender: '', direction: 'owe', status: 'active', principal: 100_000, left: 100_000, totalRepaid: 0, principalRepaid: 0,
  next: null, upcoming: [], paidOffAt: null, settledAt: null, expectedAmount: 0, expectedDate: null, paysForBaskets: 0, ...over,
});

const debts: DebtFigures[] = [
  f({ id: 'bank', name: 'Bank loan, Afriland', lender: 'Afriland', principal: 1_000_000, left: 640_000, totalRepaid: 405_000, principalRepaid: 360_000, next: { amount: 75_000, date: d(2026, 12, 28) } }),
  f({ id: 'phone', name: 'Phone on credit', principal: 100_000, left: 65_000, totalRepaid: 35_000, principalRepaid: 35_000, next: { amount: 20_000, date: d(2026, 12, 1) } }),
  f({ id: 'family', name: 'Family loan, Uncle Peter', principal: 125_000, left: 80_000, totalRepaid: 40_000, principalRepaid: 20_000 }),
  f({ id: 'paul', name: 'Paul', lender: 'Paul', direction: 'owed', principal: 50_000, left: 30_000, totalRepaid: 20_000, principalRepaid: 20_000, next: { amount: 30_000, date: d(2026, 12, 15) } }),
  f({ id: 'marie', name: 'Marie, school fees', lender: 'Marie', direction: 'owed', principal: 45_000, left: 45_000 }),
  f({ id: 'sgc', name: 'Loan from SGC', status: 'planned', left: 0, expectedAmount: 500_000, expectedDate: d(2027, 1, 10), paysForBaskets: 2 }),
  f({ id: 'o1', name: 'Old loan', left: 0, totalRepaid: 300_000, paidOffAt: d(2026, 6, 1) }),
  f({ id: 'o2', name: 'Laptop', left: 0, totalRepaid: 200_000, paidOffAt: d(2026, 3, 1) }),
  f({ id: 'tv', name: 'TV', status: 'cancelled', left: 0, settledAt: d(2026, 12, 5) }),
  f({ id: 'nh', name: 'Car loan', status: 'not_happened', left: 0, expectedAmount: 2_000_000, expectedDate: d(2026, 11, 1) }),
];

const events = [
  { key: 'a', date: d(2026, 12, 28), amount: 75_000, toInterest: 6_400, toPrincipal: 68_600, everything: false, scheduledId: null },
  { key: 'b', date: d(2027, 1, 28), amount: 75_000, toInterest: 5_714, toPrincipal: 69_286, everything: false, scheduledId: null },
  { key: 'c', date: d(2027, 2, 28), amount: 75_000, toInterest: 5_021, toPrincipal: 69_979, everything: false, scheduledId: null },
];
const bank: DetailInput = {
  name: 'Bank loan, Afriland', lender: 'Afriland First Bank', direction: 'owe', status: 'active', principal: 1_000_000, startDate: d(2026, 5, 28),
  interest: { rate: '12% a year', method: 'Compound', startDate: d(2026, 5, 28) },
  standing: { left: 640_000, interestAccrued: 45_000, interestPaid: 45_000, principalRepaid: 360_000, totalRepaid: 405_000 },
  hasPlan: true, events, paidOffOn: d(2027, 8, 28), paidOffAt: null, settled: null,
  repayments: [
    { id: 'r6', date: d(2026, 11, 28), amount: 75_000, wallet: 'Afriland current account', transactionId: 't' },
    { id: 'r5', date: d(2026, 10, 28), amount: 75_000, wallet: 'Afriland current account', transactionId: 't' },
    { id: 'r4', date: d(2026, 9, 28), amount: 75_000, wallet: 'MTN MoMo', transactionId: 't' },
    { id: 'r3', date: d(2026, 8, 28), amount: 60_000, wallet: null, transactionId: null },
    { id: 'r2', date: d(2026, 7, 28), amount: 60_000, wallet: null, transactionId: null },
    { id: 'r1', date: d(2026, 6, 28), amount: 60_000, wallet: null, transactionId: null },
  ],
  walletName: 'Afriland current account', priority: 'high', notes: 'For the shop fit-out. Statement comes on the 25th.', reference: 'DB-7K2QXM',
};

const DETAIL: Record<string, DetailInput> = {
  D03: bank,
  D03b: bank,
  D03M: bank,
  D03c: { ...bank, events: [{ key: 'z', date: d(2026, 11, 28), amount: 75_000, toInterest: 0, toPrincipal: 75_000, everything: false, scheduledId: null }, ...events.slice(0, 2)] },
  D03d: { ...bank, hasPlan: false, events: [], paidOffOn: null },
  D03e: { ...bank, standing: { left: 0, interestAccrued: 82_000, interestPaid: 82_000, principalRepaid: 1_000_000, totalRepaid: 1_082_000 }, events: [], paidOffAt: d(2026, 12, 3) },
  D03f: { ...bank, lender: 'Afriland', status: 'cancelled', settled: { kind: 'cancelled', amount: 640_000, date: d(2026, 12, 5) } },
  D03O: {
    ...bank, name: 'Paul', lender: 'Paul Mbah', direction: 'owed', principal: 50_000, startDate: d(2026, 9, 2), interest: null,
    standing: { left: 30_000, interestAccrued: 0, interestPaid: 0, principalRepaid: 20_000, totalRepaid: 20_000 },
    events: [{ key: 'e', date: d(2026, 12, 15), amount: 30_000, toInterest: 0, toPrincipal: 30_000, everything: true, scheduledId: 's' }],
    paidOffOn: null, repayments: [{ id: 'r', date: d(2026, 11, 3), amount: 20_000, wallet: 'MTN MoMo', transactionId: 't' }], walletName: 'MTN MoMo', reference: 'DB-3PQ8LA',
  },
};

const href = () => '#';
const noop = async () => {};

export function PhonePreview({ screen }: { screen: string }) {
  // The forms (Phase 4) on their own logic, signed out: empty fields.
  const form = /^D04(P?)-([1-4])$/.exec(screen);
  if (form) {
    const step = Number(form[2]) as 1 | 2 | 3 | 4;
    return form[1] ? <PlanDebtScreen initialStep={step} /> : <DebtNewScreen direction="owe" initialStep={step} />;
  }
  if (screen === 'D01b') return <DebtsListView page={debtsPage([], today, formatMoney)} />;
  if (screen.startsWith('D01')) {
    const tab = screen === 'D01c' ? 'owed' : screen === 'D01d' ? 'planned' : 'owe';
    return <DebtsListView page={debtsPage(debts, today, formatMoney)} initialTab={tab} />;
  }
  const input = DETAIL[screen] ?? bank;
  return (
    <DebtDetailView
      debtId="bank"
      name={input.name}
      page={debtDetailPage(input, today, formatMoney)}
      formHref={href}
      canSettle={screen !== 'D03e' && screen !== 'D03f'}
      onSettle={() => {}}
      onReopen={noop}
      onArchive={noop}
      initialDetails={screen === 'D03b'}
      initialMenu={screen === 'D03M'}
    />
  );
}
