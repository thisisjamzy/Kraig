// Test 8 (money planning 6): moving a payment on the calendar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movePlan, moveSheet } from '../app/src/shared/budget/movePayment';

const phone = { name: 'Phone plan', month: '2026-12', due: new Date(2026, 11, 15), recurring: true, amount: 146_000 };

test('Just this one writes monthOverrides for that month only', () => {
  assert.deepEqual(movePlan(phone, new Date(2026, 11, 18), 'month'), { kind: 'month', month: '2026-12', override: { amount: 146_000, dueDate: new Date(2026, 11, 18) } });
});

test('This and later ones changes the due day from that month on, keeping other changes', () => {
  assert.deepEqual(movePlan(phone, new Date(2026, 11, 18), 'future', { amount: 150_000 }), { kind: 'future', month: '2026-12', changesFrom: { amount: 150_000, dueDay: 18 }, clearOverride: '2026-12' });
});

test('a one-off payment just changes its date', () => {
  assert.deepEqual(movePlan({ ...phone, recurring: false }, new Date(2026, 11, 18), 'future'), { kind: 'item', dueDate: new Date(2026, 11, 18) });
});

test('into another month: skipped here, a copy there, and the sheet says so first', () => {
  const to = new Date(2027, 0, 3);
  assert.deepEqual(movePlan(phone, to, 'month'), { kind: 'other_month', skip: '2026-12', copyTo: '2027-01', dueDate: to, amount: 146_000, twoPayments: true });
  const s = moveSheet(phone, to);
  assert.equal(s.choices, false);
  assert.equal(s.note, "It moves from December's budget to January's. January will then have two Phone plan payments.");
});

test("B10's words", () => {
  const s = moveSheet(phone, new Date(2026, 11, 18));
  assert.equal(s.title, 'Move Phone plan to 18 Dec?');
  assert.equal(s.lead, 'Phone plan repeats every month on the 15th.');
  assert.equal(s.one.text, 'Only December moves to Fri 18 Dec.');
  assert.equal(s.later.text, 'From December on, it is due on the 18th.');
  assert.equal(s.note, "It stays in December's budget. Dragging into another month moves it to that month's budget, and Dreda says so here first.");
});
