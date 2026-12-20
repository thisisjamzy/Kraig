// Repayments by month on Debts (20 Dec 2026): paid and still to pay for one
// month, with steps to the months around it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthParam, repaymentMonth } from '../app/src/viewmodels/debtRepaymentMonths';

const day = (m: number, d: number, y = 2026) => new Date(y, m - 1, d);
const today = day(12, 20);
const debt = (over: Record<string, unknown> = {}) =>
  ({ id: 'momo', name: 'Momokash', direction: 'owe', status: 'active', upcoming: [{ date: day(12, 28), amount: 50_000, from: 'MTN', last: false }, { date: day(1, 28, 2027), amount: 50_000, from: 'MTN', last: true }], ...over }) as never;
const paid = (id: string, date: Date, amount: number, fromWallet = true) => ({ id, debtId: 'momo', date, amount, fromWallet });

test('this month: paid and still to pay, with the plan as their sum', () => {
  const v = repaymentMonth([debt()], [paid('r1', day(12, 3), 50_000), paid('r0', day(11, 3), 50_000)], '2026-12', today);
  assert.equal(v.label, 'December 2026');
  assert.deepEqual([v.planned, v.paid, v.toPay], [100_000, 50_000, 50_000]);
  assert.equal(v.paidRows[0].line, 'Paid 3 Dec');
  assert.equal(v.toPayRows[0].line, 'Due 28 Dec · from MTN');
  assert.deepEqual([v.prev, v.next], ['2026-11', '2027-01']);
});

test('a past month shows only what was paid; the first and last months stop the steps', () => {
  const past = repaymentMonth([debt()], [paid('r0', day(11, 3), 40_000, false)], '2026-11', today);
  assert.deepEqual([past.paid, past.toPay, past.prev], [40_000, 0, null]);
  assert.equal(past.paidRows[0].line, 'Paid 3 Nov · not from a wallet');
  const last = repaymentMonth([debt()], [], '2027-01', today);
  assert.equal(last.next, null);
  assert.equal(last.toPayRows[0].line, 'Due 28 Jan · last payment');
});

test('overdue payments count in this month only, and debts owed to you are left out', () => {
  const late = debt({ upcoming: [{ date: day(11, 28), amount: 30_000, from: null, last: false }] });
  assert.equal(repaymentMonth([late], [], '2026-12', today).toPayRows[0].line, 'Overdue since 28 Nov');
  assert.equal(repaymentMonth([late], [], '2026-11', today).toPayRows.length, 0);
  const owed = debt({ direction: 'owed' });
  assert.equal(repaymentMonth([owed], [paid('r1', day(12, 3), 10_000)], '2026-12', today).planned, 0);
});

test('a bad ?month= falls back to this month', () => {
  assert.equal(monthParam('2026-13', today), '2026-12');
  assert.equal(monthParam('2027-02', today), '2027-02');
  assert.equal(monthParam(null, today), '2026-12');
});
