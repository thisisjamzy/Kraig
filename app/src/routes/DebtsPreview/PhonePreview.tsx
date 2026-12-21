'use client';

// Development only (app/dev/debts/phone): the phone Debts views on the
// designs' sample figures. Lives in src/routes because only routes reach
// the phone line (docs/UI-LINES.md).

import { DebtsListView } from '@/src/phone/screens/DebtsList/DebtsListScreen';
import { DebtDetailView } from '@/src/phone/screens/DebtDetail/DebtDetailScreen';
import { DebtNewScreen } from '@/src/phone/screens/DebtNew/DebtNewScreen';
import { PlanDebtScreen } from '@/src/phone/screens/PlanDebt/PlanDebtScreen';
import { DebtScheduleView } from '@/src/phone/screens/DebtSchedule/DebtScheduleScreen';
import { PlannedDebtView } from '@/src/phone/screens/PlannedDebt/PlannedDebtScreen';
import { SettleSheet } from '@/src/phone/screens/Debts/OutcomeSheets';
import { paysForView, plannedHero, plannedRepaymentRows } from '@/src/viewmodels/plannedDebtPage';
import { DebtRepaymentsView } from '@/src/phone/screens/DebtRepayments/DebtRepaymentsScreen';
import { advance, pay, replayDebt, startState, balanceOf, type InterestTerms } from '@/src/viewmodels/debtInterest';
import { balanceOverTime, repaymentSchedule } from '@/src/viewmodels/debtSchedule';
import { monthlyDrop, repaymentWords, repaymentsPage, schedulePage, upcomingWords, type RepaymentLike } from '@/src/viewmodels/debtRepayments';
import { debtsPage, type DebtFigures } from '@/src/viewmodels/debtsPage';
import { debtDetailPage, type DetailInput } from '@/src/viewmodels/debtDetailPage';
import { formatMoney } from '@/src/widgets/Money/Money';
import { useState } from 'react';
import { DebtsUpcomingView } from '@/src/phone/screens/DebtsUpcoming/DebtsUpcomingScreen';
import { repaymentMonth } from '@/src/viewmodels/debtRepaymentMonths';
import { loanUse } from '@/src/viewmodels/loanUse';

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

// D07 and D08: the Afriland loan replayed (1,000,000 on 28 May at 12% a
// year compounded monthly; 30,000 then 75,000 a month).
const terms: InterestTerms = { rate: 12, ratePeriod: 'year', method: 'compound', compounding: 'monthly', startDate: d(2026, 5, 28) };
const paid = [30_000, 75_000, 75_000, 75_000, 75_000, 75_000].map((amount, i) => ({ id: `r${i + 1}`, amount, date: d(2026, 6 + i, 28) }));
function afriland() {
  let s = startState(1_000_000, d(2026, 5, 28), terms);
  const list: RepaymentLike[] = [];
  const wallets = ['MTN MoMo', null, null, null, 'Afriland current account', 'Afriland current account'];
  paid.forEach((r, i) => {
    const p = pay(advance(s, r.date), r.amount);
    s = p.state;
    list.push({ id: r.id, date: r.date, amount: r.amount, toInterest: p.split.toInterest, toPrincipal: p.split.toPrincipal, wallet: wallets[i], transactionId: wallets[i] ? `t${i}` : null, note: '' });
  });
  return { state: advance(s, today), list };
}
function scheduleModel() {
  const { state } = afriland();
  const left = balanceOf(state);
  const plan = { amount: 75_000, interval: 'monthly' as const, nextPaymentDate: d(2026, 12, 28), isActive: true };
  const schedule = repaymentSchedule(left, plan, [], 600, state);
  const past = replayDebt({ principalAmount: 1_000_000, startDate: d(2026, 5, 28), interest: terms }, paid, today).points;
  const chart = balanceOverTime(past, today, left, schedule, true);
  return { state, left, schedule, chart, page: schedulePage(schedule, today, chart.trend, monthlyDrop(left, today, schedule.paidOffOn), formatMoney), principal: 1_000_000 };
}
const noop = async () => {};

// D09 to D12: Loan from SGC, 500,000 expected on 10 Jan into SGC current
// account; Shop stock (two orders) and Rent assigned, 50,000 not yet.
function sgc() {
  const expected = d(2027, 1, 10);
  const funded = [
    { bucketId: 'rent', bucketName: 'Rent', itemId: 'jan', name: 'January', amount: 150_000, due: d(2027, 1, 15), recurring: true },
    { bucketId: 'shop', bucketName: 'Shop stock', itemId: 'o1', name: 'First order', amount: 150_000, due: d(2027, 1, 12), recurring: false },
    { bucketId: 'shop', bucketName: 'Shop stock', itemId: 'o2', name: 'Second order', amount: 150_000, due: d(2027, 1, 26), recurring: false },
  ];
  const shown = [funded[1], funded[2], funded[0]].map((f) => (f.bucketId === 'rent' ? { ...f, name: 'January rent' } : f));
  const terms = { rate: 12, ratePeriod: 'year' as const, method: 'compound' as const, compounding: 'monthly' as const, startDate: expected };
  const repayments = Array.from({ length: 11 }, (_, i) => ({ date: d(2027, 2 + i, 10), amount: 48_000 }));
  const ok = async () => true;
  return {
    debt: { id: 'sgc', name: 'Loan from SGC', lender: 'Société Générale', status: 'planned', confidence: 'likely', expectedAmount: 500_000, expectedWalletId: 'w1', currency: 'XAF', interest: null, notes: '' },
    planned: true,
    page: {
      hero: plannedHero({ expectedDate: expected, amount: 500_000, lender: 'Société Générale', wallet: 'SGC current account', confidence: 'likely', terms, planned: true, today }, formatMoney),
      paysFor: paysForView(shown, 500_000, formatMoney),
      repayments: plannedRepaymentRows(repayments, formatMoney),
    },
    funded,
    selectable: [
      { id: 'u/e', bucketId: 'u', bucketName: 'Utilities', name: 'Electricity', dueDate: d(2027, 1, 20), amount: 25_000 },
      { id: 'u/i', bucketId: 'u', bucketName: 'Utilities', name: 'Internet', dueDate: d(2027, 1, 22), amount: 20_000 },
      { id: 'shop/s', bucketId: 'shop', bucketName: 'Shop stock', name: 'Shelving', dueDate: d(2027, 1, 28), amount: 80_000 },
    ],
    otherLines: [{ lineId: 'salary', name: 'Salary' }],
    wallets: [{ id: 'w1', name: 'SGC current account' }],
    walletId: 'w1',
    wallet: 'SGC current account',
    amount: 500_000,
    expected,
    currency: 'XAF',
    busy: false,
    loading: false,
    error: null,
    cameIn: ok,
    cameInPartly: ok,
    notHappened: ok,
    resolveAll: ok,
    changeDate: ok,
    addItems: ok,
    saveEdit: ok,
    deletePlan: ok,
  };
}
const PLANNED_SHEET: Record<string, string> = { D09A: 'items', D09D: 'date', D09M: 'menu', D10: 'cameIn', 'D11-1': 'partly', 'D12-1': 'not' };

// Repayments by month (D16): the bank loan's plan and its recorded repayments.
const monthDebts: DebtFigures[] = debts.map((x) =>
  x.id === 'bank' ? { ...x, upcoming: events.map((e, i) => ({ date: e.date, amount: e.amount, from: 'Afriland current account', last: i === events.length - 1 })) } : x.id === 'phone' ? { ...x, upcoming: [{ date: d(2026, 12, 1), amount: 20_000, from: null, last: false }] } : x
);
const monthPaid = [
  { id: 'r7', debtId: 'family', date: d(2026, 12, 3), amount: 10_000, fromWallet: false },
  { id: 'r6', debtId: 'bank', date: d(2026, 11, 28), amount: 75_000, fromWallet: true },
  { id: 'r5', debtId: 'bank', date: d(2026, 10, 28), amount: 75_000, fromWallet: true },
];
function MonthPreview() {
  const [month, setMonth] = useState('2026-12');
  const view = repaymentMonth(monthDebts, monthPaid, month, today);
  return <DebtsUpcomingView view={view} onPrev={() => view.prev && setMonth(view.prev)} onNext={() => view.next && setMonth(view.next)} />;
}

// A planned loan after it came in (D03L): planned against spent.
export const sampleLoanUse = loanUse(
  {
    received: 500_000,
    items: [
      { bucketId: 'rent', bucketName: 'Rent', itemId: 'jan', name: 'January rent', planned: 200_000, actual: 200_000, share: 200_000 },
      { bucketId: 'school', bucketName: 'School', itemId: 'fees', name: 'Second term fees', planned: 150_000, actual: 50_000, share: 150_000 },
      { bucketId: 'school', bucketName: 'School', itemId: 'books', name: 'Books', planned: 50_000, actual: 65_000, share: 50_000 },
    ],
  },
  formatMoney
);

export function PhonePreview({ screen }: { screen: string }) {
  if (screen === 'D16') return <MonthPreview />;
  // The forms (Phase 4) on their own logic, signed out: empty fields.
  const form = /^D04(P?)-([1-4])$/.exec(screen);
  if (form) {
    const step = Number(form[2]) as 1 | 2 | 3 | 4;
    return form[1] ? <PlanDebtScreen initialStep={step} /> : <DebtNewScreen direction="owe" initialStep={step} />;
  }
  if (screen === 'D01b') return <DebtsListView page={debtsPage([], today, formatMoney)} />;
  if (screen.startsWith('D01')) {
    const tab = screen === 'D01c' ? 'owed' : screen === 'D01d' ? 'planned' : screen === 'D01P' ? 'paid' : 'owe';
    return <DebtsListView page={debtsPage(debts, today, formatMoney)} archivedCount={2} initialTab={tab} />;
  }
  if (screen === 'D09' || screen in PLANNED_SHEET || screen === 'D11-2' || screen === 'D12-2') {
    return (
      <PlannedDebtView
        v={sgc() as never}
        initialSheet={(PLANNED_SHEET[screen] ?? null) as never}
        initialStep={screen === 'D11-2' ? 'cover' : screen === 'D12-2' ? 'unfunded' : null}
      />
    );
  }
  if (screen === 'D13') {
    const s = { kind: 'cancelled', open: true, busy: false, error: null, close: () => {}, confirm: async () => true, reopen: noop };
    return (
      <>
        <DebtDetailView debtId="bank" name="Bank loan, Afriland" page={debtDetailPage(bank, today, formatMoney)} formHref={href} canSettle onSettle={() => {}} onReopen={noop} onArchive={noop} />
        <SettleSheet s={s as never} debtName="Bank loan, Afriland" amount={640_000} />
      </>
    );
  }
  if (screen === 'D07') {
    const model = scheduleModel();
    const details = (e: Parameters<typeof upcomingWords>[1]) => ({ ...upcomingWords('Bank loan, Afriland', e, formatMoney), paidFrom: 'Afriland current account', budget: { label: 'Debt repayments, Dec', href: '#' }, reminder: 'On the day', oneOff: false, scheduled: null });
    return <DebtScheduleView debtId="bank" model={model} details={details as never} skip={noop as never} removeOneOff={noop as never} />;
  }
  if (screen === 'D08') {
    const { list } = afriland();
    const byId = new Map(list.map((r) => [r.id, r]));
    return (
      <DebtRepaymentsView
        debtId="bank"
        v={{ owed: false, page: repaymentsPage(list, false, today, formatMoney), find: (id) => byId.get(id) ?? null, words: (r) => repaymentWords(r, false, formatMoney), remove: async () => true, saveNote: noop }}
      />
    );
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
      onExport={() => {}}
      loanUse={screen === 'D03L' ? sampleLoanUse : null}
    />
  );
}
