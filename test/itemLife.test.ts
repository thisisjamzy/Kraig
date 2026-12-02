// A basket item's life over months (brief 2 Dec 2026, Task 1):
// app/src/shared/budget/itemLife.ts, through monthBudget.ts, and the stale
// link check (staleLinks.ts, Task 2).
// Run: npx tsx --tsconfig app/tsconfig.json --test test/itemLife.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isItemActiveIn, planFor, keysAfter } from '../app/src/shared/budget/itemLife';
import { itemOccurrence } from '../app/src/shared/budget/monthBudget';
import { staleLinks } from '../app/src/shared/budget/staleLinks';

const ts = (iso: string) => ({ toDate: () => new Date(`${iso}T00:00:00`) }) as never;
const rent = (extra: Record<string, unknown> = {}) => ({
  id: 'rent',
  goalId: 'b',
  name: 'Rent',
  amount: 100,
  categoryId: 'housing',
  dueDate: ts('2026-01-05'),
  recurrence: { frequency: 'Monthly' as const, interval: 1 },
  excludedMonths: [],
  monthOverrides: {},
  completed: false,
  charges: null,
  ...extra,
});

test('an item added to start next month does not show this month, and does next month', () => {
  const item = rent({ activeFrom: '2027-01' });
  assert.equal(isItemActiveIn(item, '2026-12'), false);
  assert.equal(itemOccurrence(item, '2026-12'), null);
  assert.ok(itemOccurrence(item, '2027-01'));
});

test('a retired item shows up to its last month and is gone after; without the fields it is always active', () => {
  const item = rent({ retiredAfter: '2026-12' });
  assert.ok(itemOccurrence(item, '2026-12'));
  assert.equal(itemOccurrence(item, '2027-01'), null);
  assert.equal(isItemActiveIn(rent(), '2020-01'), true);
  assert.equal(isItemActiveIn(rent(), '2099-12'), true);
});

test('"From next month onwards" keeps this month; "Just this month" changes only that month', () => {
  const item = rent({ changesFrom: { '2027-01': { amount: 120, dueDay: 10, itemKind: 'allowance' } }, monthOverrides: { '2027-03': { amount: 90 } } });
  assert.deepEqual(planFor(item, '2026-12'), { amount: 100, dueDay: 5, kind: null, isOverride: false });
  assert.deepEqual(planFor(item, '2027-01'), { amount: 120, dueDay: 10, kind: 'allowance', isOverride: false });
  assert.equal(planFor(item, '2027-03').amount, 90);
  assert.equal(planFor(item, '2027-04').amount, 120);
  assert.equal(itemOccurrence(item, '2026-12')!.planned, 100);
  assert.equal(itemOccurrence(item, '2027-02')!.planned, 120);
});

test('retiring clears overrides only for months after the last one', () => {
  assert.deepEqual(keysAfter({ '2026-11': 1, '2026-12': 1, '2027-01': 1, '2027-02': 1 }, '2026-12'), ['2027-01', '2027-02']);
});

test('the stale link check finds links naming another month than their date', () => {
  const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const stale = staleLinks(
    [
      { id: 'a', kind: 'transaction', date: new Date(2026, 7, 30), bucketItem: { bucketId: 'b', itemId: 'rent', month: '2026-09' } },
      { id: 'b', kind: 'transaction', date: new Date(2026, 8, 3), bucketItem: { bucketId: 'b', itemId: 'rent', month: '2026-09' } },
      { id: 'c', kind: 'transfer', date: new Date(2026, 8, 3), bucketItem: { bucketId: 'b', itemId: 'rent' } },
    ],
    monthOf
  );
  assert.deepEqual(stale.map((s) => [s.id, s.storedMonth, s.dateMonth]), [['a', '2026-09', '2026-08']]);
});
