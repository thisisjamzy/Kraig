// Brief 19 Dec 2026, basket edit, Task 1: one source of truth for a
// basket's month figures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basketMonthSummary } from '../app/src/viewmodels/basketMonthSummary';
import { basketOverview } from '../app/src/viewmodels/basketDetail';
import { basketMonthNote } from '../app/src/viewmodels/basketMonthNote';
import { expectedIn, type IncomeLineView } from '../app/src/viewmodels/incomeLines';
import { isItemActiveIn } from '../app/src/shared/budget/itemLife';
import { itemOccurrenceDetail } from '../app/src/shared/budget/monthBudget';

const fmt = (n: number) => n.toLocaleString('en-GB');
const line = (over: Partial<IncomeLineView>): IncomeLineView => ({
  id: 'x', name: 'x', kind: 'other', mode: 'lump_sum', amount: 0, trickleEvery: null, trickleAmount: null, cadence: 'Monthly', expectedOn: new Date(2026, 7, 31),
  walletId: 'w', currency: 'XAF', linkedExpenseId: null, legacy: false, legacyBucketId: 'streams', archived: false, ...over,
});
const aims = line({ id: 'aims', name: 'AIMS', amount: 1_013_381 });
const blvrd = line({ id: 'blvrd', name: 'Blvrd', mode: 'trickle', amount: 101_000, trickleEvery: 'day', trickleAmount: 5_050 });

function streams(lines: IncomeLineView[], month: string) {
  const receipts: Record<string, number[]> = { aims: [1_013_381], blvrd: [5_050, 5_050, 15_150] };
  return basketMonthSummary({
    lines: lines.map((l) => ({ itemId: l.id, name: l.name, planned: expectedIn(l, month), actual: (receipts[l.id] ?? []).reduce((s, n) => s + n, 0), transactionIds: (receipts[l.id] ?? []).map((_, i) => `${l.id}${i}`), transferIds: [] })),
    items: lines.map((l) => ({ id: l.id, name: l.name, retired: false, lastPlan: expectedIn(l, month) })),
    offPlan: { amount: 0, count: 0 },
  });
}

test('Income streams, December: the note is the sum of its active items', () => {
  const s = streams([aims, blvrd], '2026-12');
  assert.equal(s.planned, 1_169_931);
  assert.equal(s.actual, 1_038_631);
  assert.equal(s.count, 4);
  assert.ok(s.items.every((i) => i.active));
  assert.equal(s.planned, s.items.filter((i) => i.active).reduce((t, i) => t + i.planned, 0));
  const o = basketOverview({ basket: { id: 'streams', name: 'Income streams', type: 'Income', kind: 'Fixed' }, month: '2026-12', summary: s, fundingName: null, fmt });
  assert.equal(o.note.text, 'December: 4 incomes received, 1,038,631 of 1,169,931 expected.');
  assert.deepEqual(o.items.map((i) => i.detail), ['Received 1,013,381 of 1,013,381', 'Received 25,250 of 156,550']);
  assert.ok(!o.facts.some((f) => f.label === 'Funded by'), 'no Funded by on an income basket');
});

test('an override on one income line: still the sum of the active items', () => {
  const s = streams([aims, { ...blvrd, monthOverrides: { '2026-12': { amount: 101_000 } } }], '2026-12');
  assert.equal(s.planned, 1_114_381);
  assert.equal(s.planned, s.items.filter((i) => i.active).reduce((t, i) => t + i.planned, 0));
  // Just December: November keeps the daily plan.
  assert.equal(expectedIn({ ...blvrd, monthOverrides: { '2026-12': { amount: 101_000 } } }, '2026-11'), 5_050 * 30);
});

test('From a month onwards on an income line leaves earlier months alone', () => {
  const changed = { ...aims, changesFrom: { '2027-01': { amount: 1_100_000 } } };
  assert.equal(expectedIn(changed, '2026-12'), 1_013_381);
  assert.equal(expectedIn(changed, '2027-03'), 1_100_000);
});

test('items with no line are listed, muted, and never counted', () => {
  const s = basketMonthSummary({
    lines: [{ itemId: 'rent', name: 'Rent', planned: 250_000, actual: 250_000, transactionIds: ['t'], transferIds: [] }],
    items: [
      { id: 'rent', name: 'Rent', retired: false, lastPlan: 250_000 },
      { id: 'gym', name: 'Gym', retired: true, lastPlan: 15_000 },
      { id: 'fuel', name: 'Fuel', retired: false, lastPlan: 40_000 },
    ],
    offPlan: { amount: 12_000, count: 2 },
  });
  assert.deepEqual(s.items.map((i) => [i.itemId, i.active]), [['rent', true], ['fuel', false], ['gym', false]]);
  assert.equal(s.planned, 250_000);
  const o = basketOverview({ basket: { id: 'b', name: 'Bills', type: 'Expense' }, month: '2026-12', summary: s, fundingName: 'Salary', fmt });
  assert.deepEqual(o.items.map((i) => i.detail), ['', 'Not planned for December', 'Retired']);
  assert.equal(o.items[0].caption, 'of 250,000');
});

test('a "just this month" plan makes the item active, even outside its range or off its schedule', () => {
  const ts = (d: Date) => ({ toDate: () => d }) as never;
  const retired = { activeFrom: '2026-01', retiredAfter: '2026-10', monthOverrides: { '2026-12': { amount: 30_000 } } };
  assert.equal(isItemActiveIn(retired, '2026-12'), true);
  assert.equal(isItemActiveIn(retired, '2026-11'), false);
  // A yearly item due in March, planned just for December.
  const yearly = { id: 'i', name: 'Insurance', amount: 120_000, frequency: 'Yearly', dueDate: ts(new Date(2026, 2, 10)), monthOverrides: { '2026-12': { amount: 60_000, dueDate: ts(new Date(2026, 11, 5)) } } };
  const occ = itemOccurrenceDetail(yearly as never, '2026-12');
  assert.equal(occ?.planned, 60_000);
  assert.equal(occ?.due?.getDate(), 5);
  assert.equal(itemOccurrenceDetail(yearly as never, '2026-11'), null);
});

test('income wording when nothing is expected', () => {
  const n = basketMonthNote({ basketId: 'b', month: '2026-12', type: 'Income', planned: 0, actual: 0, plannedCount: 0, offPlan: { amount: 5_000, count: 1 }, fmt });
  assert.equal(n.text, 'December: not expected, 1 income received (5,000 not expected).');
  assert.equal(n.tone, 'warning');
});

// Plan for <Month> and Change amount (basket edit, Task 3).
import { planPatch } from '../app/src/shared/budget/planPatch';
const stamp = (d: Date) => ({ toDate: () => d }) as never;
const monthly = { id: 'net', goalId: 'b', name: 'Internet', amount: 50_000, dueDate: stamp(new Date(2026, 0, 12)), recurrence: { frequency: 'Monthly', interval: 1 } } as never;

test('Just December: only that month, nothing else touched', () => {
  const p = planPatch(monthly, '2026-12', { amount: 60_000, dueDay: null }, 'month');
  assert.deepEqual(Object.keys(p.set), ['monthOverrides.2026-12']);
  assert.equal((p.set['monthOverrides.2026-12'] as { amount: number }).amount, 60_000);
  assert.deepEqual(p.clear, []);
});

test('From December onwards restores a retired item and changes the plan from then', () => {
  const retired = { ...(monthly as object), retiredAfter: '2026-10' } as never;
  const p = planPatch(retired, '2026-12', { amount: 55_000, dueDay: 5 }, 'future');
  assert.ok(p.clear.includes('retiredAfter'));
  assert.deepEqual(p.set['changesFrom.2026-12'], { amount: 55_000, dueDay: 5 });
  assert.equal(p.set['monthOverrides.2026-12'], undefined, 'the schedule covers December, no override needed');
});

test('From December onwards on a yearly item off its month still plans December', () => {
  const yearly = { ...(monthly as object), recurrence: { frequency: 'Yearly', interval: 1 }, dueDate: stamp(new Date(2026, 2, 10)) } as never;
  const p = planPatch(yearly, '2026-12', { amount: 90_000, dueDay: null }, 'future');
  assert.equal((p.set['monthOverrides.2026-12'] as { amount: number }).amount, 90_000);
  assert.ok(!p.clear.includes('monthOverrides.2026-12'));
});
