// Income lines in the month budget (money planning 3.1): a line with no
// live basket item becomes an Income item with the same id; receipts on
// the line move from unplanned income onto it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { incomeLineItem, withIncomeLines } from '../app/src/shared/budget/incomeLineItems';
import type { MonthBudget } from '../app/src/shared/budget/monthBudget';
import type { IncomeLineView } from '../app/src/viewmodels/incomeLines';

const line = (id: string, extra: Partial<IncomeLineView> = {}): IncomeLineView => ({ id, name: id, kind: 'salary', mode: 'lump_sum', amount: 600_000, trickleEvery: null, trickleAmount: null, cadence: 'Monthly', expectedOn: new Date(2026, 10, 28), walletId: 'sgc', currency: 'XAF', linkedExpenseId: null, legacy: false, legacyBucketId: null, archived: false, ...extra });

function budget(items: MonthBudget['items'] = []): MonthBudget {
  return { month: '2026-12', items, itemsByKey: new Map(items.map((i) => [i.key, i])), categories: [], buckets: [], plannedIncome: items.reduce((s, i) => s + (i.type === 'Income' ? i.planned : 0), 0), actualIncome: 50_000, plannedOutflow: 0, actualOutflow: 0, flows: { receivedBorrowed: 0, unplannedIncome: 50_000, spent: 0, unplannedSpent: 0, plannedTransferFees: 0, actualTransferFees: 0, saved: 0, withdrawn: 0, transferred: 0 } } as unknown as MonthBudget;
}

test('a new line is added as an Income item, its receipts no longer unplanned', () => {
  const b = withIncomeLines(budget(), [line('rice', { cadence: 'Once', expectedOn: new Date(2026, 11, 20), amount: 520_000 })], [{ lineId: 'rice', transactionId: 't1', amount: 50_000 }]);
  const item = b.items.find((i) => i.itemId === 'rice')!;
  assert.equal(item.type, 'Income');
  assert.equal(item.planned, 520_000);
  assert.equal(item.actual, 50_000);
  assert.equal(item.due?.getDate(), 20);
  assert.equal(b.plannedIncome, 520_000);
  assert.equal(b.flows.unplannedIncome, 0);
  assert.equal(b.actualIncome, 50_000);
});

test('a line still read from its live basket item is not added twice', () => {
  const old = { ...incomeLineItem(line('salary'), '2026-12', []), bucketId: 'b1' };
  const b = withIncomeLines(budget([old]), [line('salary')], []);
  assert.equal(b.items.filter((i) => i.itemId === 'salary').length, 1);
});

test('an archived basket item takes its line plan again, keeping its receipts', () => {
  const old = { ...incomeLineItem(line('salary'), '2026-12', [{ lineId: 'salary', transactionId: 'old', amount: 600_000 }]), planned: 0, available: 0, archived: true };
  const b = withIncomeLines(budget([old]), [line('salary')], []);
  const item = b.items.find((i) => i.itemId === 'salary')!;
  assert.equal(item.archived, false);
  assert.equal(item.planned, 600_000);
  assert.equal(item.actual, 600_000);
  assert.equal(b.plannedIncome, 600_000);
});

test('archived lines and lines with nothing this month are left out', () => {
  const b = withIncomeLines(budget(), [line('gone', { archived: true }), line('bonus', { cadence: 'Once', expectedOn: new Date(2027, 2, 1) })], []);
  assert.equal(b.items.length, 0);
});
