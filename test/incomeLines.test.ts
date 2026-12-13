import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expectedIn, incomeLineFromLegacy, incomeProgress, isBorrowing, kindFromLegacy, returnsFor, type IncomeLineView } from '../app/src/viewmodels/incomeLines';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

const shopSales: IncomeLineView = {
  id: 'shop',
  name: 'Shop sales',
  kind: 'business',
  mode: 'trickle',
  amount: 310_000,
  trickleEvery: 'day',
  trickleAmount: 10_000,
  cadence: 'Monthly',
  expectedOn: null,
  walletId: 'mtn',
  currency: 'XAF',
  linkedExpenseId: null,
  legacy: false,
  legacyBucketId: null,
  archived: false,
};

test('test 1: a trickle line on day 9', () => {
  const sales = [40_000, 50_000, 50_000].map((amount, i) => ({ amount, date: d(2026, 12, i + 2), lineId: 'shop', type: 'Income' }));
  const p = incomeProgress(shopSales, '2026-12', sales, d(2026, 12, 9));
  assert.equal(p.plannedByToday, 90_000);
  assert.equal(p.received, 140_000);
  assert.equal(p.aheadBy, 50_000);
  assert.equal(expectedIn(shopSales, '2026-12'), 310_000);
  assert.equal(p.expected, 310_000);
});

test('income received early counts for the month it is for (forMonth)', () => {
  const salary: IncomeLineView = { ...shopSales, id: 'salary', name: 'Salary', kind: 'salary', mode: 'lump_sum', amount: 600_000, trickleEvery: null, trickleAmount: null };
  const tx = [{ amount: 600_000, date: d(2026, 11, 28), forMonth: '2026-12', lineId: 'salary' }];
  assert.equal(incomeProgress(salary, '2026-12', tx, d(2026, 12, 9)).received, 600_000);
  assert.equal(incomeProgress(salary, '2026-11', tx, d(2026, 12, 9)).received, 0);
});

test('loans are never income', () => {
  assert.equal(isBorrowing({ type: 'borrowing' }), true);
  assert.equal(isBorrowing({ type: 'Income', incomeSubtype: 'debt_financing' }), true);
  assert.equal(isBorrowing({ type: 'Income', incomeSubtype: 'earned' }), false);
  const tx = [
    { amount: 140_000, date: d(2026, 12, 5), lineId: 'shop' },
    { amount: 200_000, date: d(2026, 12, 2), lineId: 'shop', type: 'Income', incomeSubtype: 'debt_financing' },
  ];
  assert.equal(incomeProgress(shopSales, '2026-12', tx, d(2026, 12, 9)).received, 140_000);
});

test('test 2: returns against the investment', () => {
  assert.equal(returnsFor(500_000, [25_000]).percent, 5);
  assert.equal(returnsFor(500_000, [25_000, 25_000]).percent, 10);
  assert.equal(returnsFor(500_000, [25_000, 25_000]).returned, 50_000);
});

test('migration kinds: salary by name, debt financing left out', () => {
  assert.equal(kindFromLegacy('Salary', 'earned'), 'salary');
  assert.equal(kindFromLegacy('Monthly pay', 'earned'), 'salary');
  assert.equal(kindFromLegacy('Client payment', 'earned'), 'other');
  assert.equal(kindFromLegacy('Rent from tenant', 'other'), 'other');
  assert.equal(kindFromLegacy('Loan from SGC', 'debt_financing'), null);
  const line = incomeLineFromLegacy('item-1', 'basket-1', { name: 'Salary', amount: 600_000, accountId: 'sgc', incomeSubtype: 'earned' });
  assert.equal(line?.id, 'item-1');
  assert.equal(line?.legacy, true);
  assert.equal(incomeLineFromLegacy('loan', 'b', { name: 'Loan', amount: 1, accountId: null, incomeSubtype: 'debt_financing' }), null);
});
