// A basket and one of its items (money planning 5.4): B4 and B5 from the sample month.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleMonth } from '../app/src/viewmodels/moneyMonthSample';
import { moneyMonth } from '../app/src/viewmodels/moneyMonth';
import { basketDetail, itemDetail } from '../app/src/viewmodels/basketDetail';

const NAMES: Record<string, string> = { sgc: 'SGC', uba: 'UBA', mtn: 'MTN MoMo', afl: 'Afriland savings' };
const BAL: Record<string, number> = { sgc: 180_000, uba: 12_000, mtn: 128_000, afl: 570_000 };
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const ctx = () => {
  const input = sampleMonth();
  return { input, month: moneyMonth(input), fmt, walletName: (id: string) => NAMES[id] ?? id };
};
const balance = (id: string) => BAL[id] ?? null;

test('B4 Monthly bills: hero and items', () => {
  const d = basketDetail(ctx(), 'bills', balance)!;
  assert.equal(d.hero.label, 'Paid from UBA this month');
  assert.equal(d.hero.figure, 312_000);
  assert.equal(d.hero.line, 'of 520,000. Funded by Salary, Shop sales and Client payment.');
  assert.equal(d.hero.percent, 60);
  assert.deepEqual(d.hero.stats.map((s) => [s.label, s.value]), [['Still to pay', '208,000'], ['In UBA now', '12,000'], ['Needs moving', '146,000']]);
  assert.deepEqual(d.items.map((r) => [r.name, r.detail, r.amount, r.caption]), [
    ['Rent', 'Paid 1 Dec', 250_000, 'paid'],
    ['Water', 'Paid 2 Dec', 8_000, 'paid'],
    ['TV subscription', 'Paid 3 Dec from SGC by card', 54_000, 'paid'],
    ['Internet', 'Due 12 Dec, needs a move', 50_000, 'not ready'],
    ['Electricity', 'Due 14 Dec', 12_000, 'ready'],
    ['Phone plan', 'Due 15 Dec, waits for money', 146_000, 'not ready'],
  ]);
});

test('B5 Internet', () => {
  const d = itemDetail(ctx(), 'bills', 'internet', balance, { amount: 50_000, date: new Date(2026, 10, 12), walletId: 'uba' })!;
  assert.equal(d.hero.label, 'Due 12 Dec, from UBA');
  assert.equal(d.hero.line, 'Monthly bills basket. Repeats every month on the 12th.');
  assert.deepEqual(d.hero.pills, ['Not paid', 'Money not in UBA yet']);
  assert.deepEqual(d.money.map((r) => [r.name, r.detail, r.amount]), [
    ['Funded by', 'Shop sales, comes into MTN MoMo', '50,000'],
    ['Money to move', 'MTN MoMo to UBA, charge 604', '50,000'],
    ['UBA today', 'Has 12,000, kept for Electricity', '12,000'],
  ]);
  assert.deepEqual(d.facts.map((r) => [r.name, r.detail, r.amount]), [
    ['Date', 'Drag it on the calendar to change', '12 Dec'],
    ['Basket', 'Monthly bills, 312,000 of 520,000 paid', null],
    ['Last month', 'Paid 12 Nov from UBA', '50,000'],
  ]);
});
