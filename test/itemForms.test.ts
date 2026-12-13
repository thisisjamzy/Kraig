// B16 and B17 lines (money planning 5.4).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstDue, fundedByLine, paidForLine, weeklyLine } from '../app/src/viewmodels/itemForms';

const NAMES: Record<string, string> = { sgc: 'SGC', uba: 'UBA', mtn: 'MTN MoMo' };
const name = (id: string) => NAMES[id] ?? id;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

test('B16: a move each month when the income lands elsewhere', () => {
  const shop = { lineId: 'shop', name: 'Shop sales', walletId: 'mtn', free: 0, loan: false };
  assert.equal(paidForLine(shop, 'uba', 30_000, true, name, fmt), 'Shop sales lands in MTN MoMo, so Dreda adds 30,000 to Money to move each month.');
  assert.equal(paidForLine(shop, 'mtn', 30_000, true, name, fmt), 'Shop sales lands in MTN MoMo, so nothing needs moving.');
});

test('B17: what is not planned and the move it needs', () => {
  const salary = { lineId: 'salary', name: 'Salary', walletId: 'sgc', free: 80_000, loan: false };
  assert.equal(fundedByLine(salary, 'uba', name, fmt), 'From the 80,000 not planned. Lands in SGC, so Dreda adds a move to UBA.');
  assert.equal(weeklyLine(60_000, fmt), 'Paid out as 15,000 a week');
});

test('the first due date is this month when the day is still to come', () => {
  assert.deepEqual(firstDue(12, new Date(2026, 11, 9)), new Date(2026, 11, 12));
  assert.deepEqual(firstDue(5, new Date(2026, 11, 9)), new Date(2027, 0, 5));
  assert.deepEqual(firstDue(31, new Date(2027, 1, 3)), new Date(2027, 1, 28));
});
