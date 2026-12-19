// Brief 19 Dec 2026, Task 2.4: the month note at the top of a basket's page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basketMonthNote } from '../app/src/viewmodels/basketMonthNote';

const fmt = (n: number) => n.toLocaleString('fr-FR').replace(/ /g, ' ');
const base = { basketId: 'b1', month: '2026-12', type: 'Expense' as const, fmt };

test('planned and has spending', () => {
  const n = basketMonthNote({ ...base, planned: 60000, actual: 45000, plannedCount: 3, offPlan: { amount: 0, count: 0 } });
  assert.equal(n.text, 'December: 3 expenses recorded, 45 000 of 60 000 planned.');
  assert.equal(n.tone, 'neutral');
  assert.equal(n.href, '/transactions?month=2026-12&bucket=b1');
});

test('planned, nothing recorded', () => {
  const n = basketMonthNote({ ...base, planned: 60000, actual: 0, plannedCount: 0, offPlan: { amount: 0, count: 0 } });
  assert.equal(n.text, 'December: 60 000 planned, nothing recorded yet.');
});

test('not planned, but has spending: a warning', () => {
  const n = basketMonthNote({ ...base, planned: 0, actual: 0, plannedCount: 0, offPlan: { amount: 12000, count: 2 } });
  assert.equal(n.text, 'December: not planned, 2 expenses recorded (12 000 unplanned).');
  assert.equal(n.tone, 'warning');
});

test('nothing planned or recorded', () => {
  const n = basketMonthNote({ ...base, planned: 0, actual: 0, plannedCount: 0, offPlan: { amount: 0, count: 0 } });
  assert.equal(n.text, 'December: nothing planned or recorded for this basket.');
  assert.ok(!/—/.test(n.text));
});
