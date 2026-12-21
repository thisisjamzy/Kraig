// Paid tab, the archive and loans as a repayment's source (owner, 21 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { archivedRows, debtsPage, tabSummary, type DebtFigures } from '../app/src/viewmodels/debtsPage';
import { closedCounts, webRows } from '../app/src/viewmodels/debtsWeb';
import { loanOptions, loanSourcesOf, paidFromKey, paidFromLabel, paidFromOf } from '../app/src/logic/debtForm/planFields';
import { debtPlanItems, type DebtPlanInput } from '../app/src/shared/budget/debtPlanItems';
import { loanFromDoc, loanFundingOf } from '../app/src/shared/firestore/debtSchedule';
import { storedFundingIn } from '../app/src/shared/budget/funding';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const today = d(2026, 12, 21);
const base = (over: Partial<DebtFigures>): DebtFigures => ({
  id: 'x', name: 'Debt', lender: '', direction: 'owe', status: 'active', principal: 100_000, left: 100_000, totalRepaid: 0, principalRepaid: 0,
  next: null, upcoming: [], paidOffAt: null, settledAt: null, expectedAmount: 0, expectedDate: null, paysForBaskets: 0, ...over,
});
const debts = [
  base({ id: 'open', name: 'Open loan' }),
  base({ id: 'old', name: 'Old loan', left: 0, totalRepaid: 110_000, principalRepaid: 100_000, paidOffAt: d(2026, 6, 1), startDate: d(2025, 10, 1) }),
  base({ id: 'newer', name: 'Newer loan', left: 0, totalRepaid: 50_000, principal: 50_000, principalRepaid: 50_000, paidOffAt: d(2026, 11, 3) }),
];

test('Paid: paid-off debts in their own tab, newest first, and out of Owe', () => {
  const page = debtsPage(debts, today, fmt);
  assert.deepEqual(page.tabs.paid.map((r) => [r.id, r.line, r.amount, r.unit]), [
    ['newer', 'Paid off on 3 Nov', 50_000, 'repaid'],
    ['old', 'Paid off on 1 Jun', 110_000, 'repaid'],
  ]);
  assert.deepEqual(page.tabs.owe.map((r) => r.id), ['open']);
  assert.equal(tabSummary('paid', page.tabs.paid, fmt), '2 debts, 160,000 repaid');
});

test('Paid on web: borrowed, paid off on, repaid with the interest', () => {
  const rows = webRows('paid', debts, today, fmt);
  assert.deepEqual(rows.map((r) => r.id), ['newer', 'old']);
  assert.deepEqual(rows[1].cells, [
    { value: '100,000', sub: 'Taken 1 Oct 2025' },
    { value: '1 Jun 2026', sub: 'in 8 months' },
    { value: '110,000', sub: '10,000 interest' },
  ]);
  assert.equal(rows[1].ring.state, 'paidOff');
});

test('Closed debts count archived ones', () => {
  assert.equal(closedCounts({ paidOff: 0, settled: 1, notHappened: 0, archived: 2 }), '1 forgiven or cancelled, 2 archived');
  assert.equal(closedCounts({ paidOff: 0, settled: 0, notHappened: 0, archived: 0 }), null);
});

test('Archived: newest first, with what was left when archived', () => {
  const rows = archivedRows(
    [
      { id: 'a', name: 'Phone', status: 'active', direction: 'owe', amount: 20_000, archivedAt: d(2026, 10, 2) },
      { id: 'b', name: 'Paul', status: 'active', direction: 'owed', amount: 5_000, archivedAt: d(2026, 12, 1) },
      { id: 'c', name: 'Car', status: 'planned', direction: 'owe', amount: 900_000, archivedAt: null },
      { id: 'e', name: 'TV', status: 'active', direction: 'owe', amount: 0, archivedAt: d(2026, 11, 1) },
    ],
    fmt
  );
  assert.deepEqual(rows.map((r) => [r.id, r.line]), [
    ['b', 'Archived 1 Dec · 5,000 to come'],
    ['e', 'Archived 1 Nov · paid off'],
    ['a', 'Archived 2 Oct · 20,000 left'],
    ['c', 'Archived · planned'],
  ]);
});

test('A loan as Paid from: key, label, and only loans that bring money in', () => {
  assert.equal(paidFromKey({ kind: 'loan', debtId: 'car' }), 'loan:car');
  assert.deepEqual(paidFromOf('loan:car'), { kind: 'loan', debtId: 'car' });
  assert.equal(paidFromLabel('loan:car', [], [], [{ id: 'car', name: 'Car loan' }]), 'Car loan (loan)');
  assert.equal(paidFromLabel('loan:gone', [], []), 'A loan (loan)');
  const sources = loanSourcesOf(
    [
      { id: 'self', name: 'This debt', status: 'active', direction: 'owe', debtType: 'cash' },
      { id: 'sgc', name: 'SGC', status: 'planned', direction: 'owe', debtType: 'cash' },
      { id: 'card', name: 'Card', status: 'active', direction: 'owe', debtType: 'existing' },
      { id: 'paul', name: 'Paul', status: 'active', direction: 'owed', debtType: 'cash' },
      { id: 'bank', name: 'Bank', status: 'active', direction: 'owe', debtType: 'cash' },
      { id: 'tv', name: 'TV', status: 'forgiven', direction: 'owe', debtType: 'cash' },
    ] as never,
    'self'
  );
  assert.deepEqual(loanOptions(sources), [
    { value: 'loan:bank', label: 'Bank (loan)' },
    { value: 'loan:sgc', label: 'SGC (planned loan)' },
  ]);
});

test('A repayment line paid from a loan is funded by that loan', () => {
  const loans = new Map([['sgc', loanFromDoc('sgc', { accountId: 'afl' } as never)], ['old', loanFromDoc('old', { incomeLineId: 'line9' } as never)]]);
  const sgc = loanFundingOf({ kind: 'loan', debtId: 'sgc' }, loans)!;
  assert.deepEqual(sgc, [{ debtId: 'sgc', amount: null }]);
  assert.deepEqual(storedFundingIn({ funding: sgc as never }, '2026-12'), [{ lineId: 'debt:sgc', amount: null }]);
  // An older loan still keyed by its financing line.
  assert.deepEqual(loanFundingOf({ kind: 'loan', debtId: 'old' }, loans), [{ lineId: 'line9', amount: null }]);
  assert.equal(loanFundingOf({ kind: 'anyIncome' }, loans), null);
});

test('A plan paid from a loan is spending of that loan in the budget', () => {
  const ts = (x: Date) => ({ toDate: () => x, toMillis: () => x.getTime() });
  const momo = {
    id: 'momo', name: 'Momokash', debtType: 'cash', accountId: 'mtn', principalAmount: 500_000, currentBalance: 300_000, totalRepaid: 200_000, currency: 'XAF', startDate: ts(d(2026, 6, 1)),
    paymentPlan: { type: 'recurring', recurring: { amount: 50_000, interval: 'monthly', nextPaymentDate: ts(d(2026, 12, 28)), isActive: true, paidFrom: { kind: 'loan', debtId: 'sgc' } } },
  };
  const sgc = { id: 'sgc', name: 'SGC', status: 'planned', debtType: 'cash', principalAmount: 0, currentBalance: 0, totalRepaid: 0, expectedWalletId: 'afl', paymentPlan: { type: 'none' }, startDate: ts(d(2026, 12, 1)) };
  const items = debtPlanItems({ month: '2026-12', today: d(2026, 12, 9), debts: [momo, sgc], items: [], transactions: [], repaymentItems: new Map(), lineWallet: () => null, display: (n: number) => n, accountCurrency: new Map() } as unknown as DebtPlanInput);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].funding, [{ lineId: 'debt:sgc', amount: 50_000 }]);
  assert.equal(items[0].walletId, 'afl');
});
