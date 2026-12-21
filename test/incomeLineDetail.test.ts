// An income line's page (money planning brief, revision 4, 3.2: B11, B12,
// B13) from the sample month.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moneyMonth } from '../app/src/viewmodels/moneyMonth';
import { sampleMonth } from '../app/src/viewmodels/moneyMonthSample';
import { incomeLineDetail } from '../app/src/viewmodels/incomeLineDetail';
import type { PageContext } from '../app/src/viewmodels/budgetPages';

const NAMES: Record<string, string> = { sgc: 'SGC', uba: 'UBA', mtn: 'MTN MoMo', afl: 'Afriland savings' };
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
function ctx(): PageContext {
  const input = sampleMonth();
  return { input, month: moneyMonth(input), fmt, walletName: (id) => NAMES[id] ?? id };
}

test('B11 Salary: received, what it pays for, next salary', () => {
  const d = incomeLineDetail(ctx(), 'salary', [], null)!;
  assert.equal(d.hero.label, 'Received 28 Nov into SGC');
  assert.equal(d.hero.figure, 600_000);
  assert.equal(d.hero.line, 'Kind: Salary. Comes every month on the 28th.');
  assert.deepEqual(d.hero.pills, ['Received', '80,000 not planned']);
  assert.deepEqual(d.payFor.map((r) => [r.name, r.detail, r.amount]), [
    ['Monthly bills', 'Basket, moved SGC to UBA', 420_000],
    ['Emergency fund', 'Moved SGC to Afriland savings', 100_000],
    ['Not planned yet', 'Still sitting in SGC with no job', 80_000],
  ]);
  assert.deepEqual(d.next, { name: 'Next salary', detail: '28 Dec into SGC, same plan unless you change it', amount: 600_000 });
  assert.equal(d.actions.primary.label, 'Plan 80,000');
});

test('B13 Shop sales: pace, uses, last days', () => {
  const d = incomeLineDetail(ctx(), 'shop', [], null)!;
  assert.equal(d.hero.label, 'Coming in bit by bit into MTN MoMo');
  assert.equal(d.hero.figure, 140_000);
  assert.equal(d.hero.line, 'of 310,000 planned this month. Kind: Business.');
  assert.deepEqual(d.hero.pills, ['10,000 a day planned', 'Ahead of plan']);
  assert.deepEqual(d.pace && [d.pace.day, d.pace.figures, d.pace.text], ['Day 9 of 31', '140,000 of 310,000', 'Planned by today: 90,000. You are 50,000 ahead.']);
  assert.deepEqual(d.payFor.map((r) => [r.name, r.detail, r.amount]), [
    ['Food and Shop stock', 'Paid straight from MTN MoMo', 250_000],
    ['Internet', 'Monthly bills, moved to UBA by 12 Dec', 50_000],
    ['Not planned yet', 'Left after its three uses', 10_000],
  ]);
  assert.deepEqual(d.lastDays.map((r) => [r.name, r.amount]), [['8 Dec', 50_000], ['6 Dec', 50_000], ['3 Dec', 40_000]]);
  assert.deepEqual([d.actions.secondary.label, d.actions.primary.label], ['Add sale', 'Edit plan']);
});

test('B12 Bond coupon: the investment and what has come back', () => {
  const d = incomeLineDetail(ctx(), 'bond', [{ id: 'c1', amount: 25_000, date: new Date(2026, 5, 20), walletId: 'uba' }], { id: 'bond-buy', name: 'Treasury bond, 3 years', amount: 500_000, date: new Date(2026, 5, 12), walletId: 'sgc' })!;
  assert.equal(d.hero.label, 'Expected 20 Dec into UBA');
  assert.equal(d.hero.figure, 25_000);
  assert.deepEqual(d.hero.pills, ['Expected', 'Linked to an investment']);
  assert.equal(d.investment?.expense?.detail, 'Bought 12 Jun 2026 from SGC, recorded as an expense');
  assert.equal(d.investment?.returned.figures, '25,000 of 500,000');
  assert.equal(d.investment?.returned.text, '1 return received. After this one: 50,000 back, 10% of what you put in.');
  assert.deepEqual(d.investment?.history.map((h) => [h.name, h.detail]), [['First return', 'Received 20 Jun 2026 into UBA']]);
  assert.equal(d.actions.primary.label, 'Mark received');
  assert.equal(d.next, null);
});

test('Paid from it on the transaction: listed, and what is spent without a plan leaves Not planned', () => {
  const c = ctx();
  const planned = c.input.items.find((i) => i.funding.some((f) => f.lineId === 'salary'))!;
  const spends = [
    { id: 't1', name: 'Taxi', amount: 30_000, date: new Date(2026, 11, 5), walletId: 'sgc', itemId: null },
    { id: 't2', name: planned.name, amount: 10_000, date: new Date(2026, 11, 6), walletId: 'uba', itemId: planned.id },
    // Another month: not this page's.
    { id: 't3', name: 'Old', amount: 5_000, date: new Date(2026, 10, 2), walletId: 'sgc', itemId: null },
  ];
  const d = incomeLineDetail(c, 'salary', [], null, spends)!;
  assert.deepEqual(d.spent.map((r) => [r.key, r.detail, r.amount, r.href]), [
    ['t2', '6 Dec from UBA, as planned', 10_000, '/transactions/t2'],
    ['t1', '5 Dec from SGC', 30_000, '/transactions/t1'],
  ]);
  assert.deepEqual(d.payFor.slice(-2).map((r) => [r.name, r.detail, r.amount]), [
    ['Spent without a plan', '1 payment, listed below', 30_000],
    ['Not planned yet', 'Still sitting in SGC with no job', 50_000],
  ]);
  assert.equal(d.notPlanned, 50_000);
  // None given: as before.
  assert.deepEqual(incomeLineDetail(ctx(), 'salary', [], null)!.spent, []);
});
