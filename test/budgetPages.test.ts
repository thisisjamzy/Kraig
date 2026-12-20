// The Budget pages (money planning brief, revision 4, section 2: N1, N3 to
// N6) from the sample month: every figure and line the frames show.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moneyMonth } from '../app/src/viewmodels/moneyMonth';
import { sampleMonth } from '../app/src/viewmodels/moneyMonthSample';
import { expensesPage, incomePage, overviewPage, savingsPage, transfersPage, itemMoveState, type PageContext } from '../app/src/viewmodels/budgetPages';

const NAMES: Record<string, string> = { sgc: 'SGC', uba: 'UBA', mtn: 'MTN MoMo', afl: 'Afriland savings' };
const TYPES: Record<string, string> = { sgc: 'Bank', uba: 'Bank', mtn: 'Mobile Money', afl: 'Savings Account' };
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
function ctx(): PageContext {
  const input = sampleMonth();
  return { input, month: moneyMonth(input), fmt, walletName: (id) => NAMES[id] ?? id };
}
const type = (id: string) => TYPES[id] ?? null;

test('N1 Overview: card, breakdown and the most urgent callout', () => {
  const p = overviewPage(ctx(), type);
  assert.equal(p.card.label, 'Not planned yet in December');
  assert.equal(p.card.pill, '90% planned');
  assert.equal(p.card.figure, 115_000);
  assert.equal(p.card.line, '985,000 income and 200,000 borrowed coming in. 1,070,000 already has a job.');
  assert.deepEqual(p.card.parts.map((x) => [x.name, x.amount, x.tone]), [['Spending', 770_000, 1], ['Savings', 300_000, 2], ['Not planned', 115_000, 3]]);
  assert.deepEqual(p.card.stats.map((s) => s.value), [402_000, 208_000, 186_000]);
  assert.deepEqual(p.list.rows.map((r) => [r.name, r.amount, r.detail, r.caption]), [
    ['Expenses', 770_000, '402,000 paid, 368,000 to go', '52% paid'],
    ['Income', 1_185_000, '200,000 of it borrowed', '79% received'],
    ['Savings', 570_000, 'Emergency fund and New laptop', 'of 1,600,000'],
    ['Transfers', 516_000, '330,000 moved, charges due 612', '186,000 to go'],
  ]);
  assert.equal(p.callout?.title, 'Move 50,000 to UBA by 12 Dec');
  assert.equal(p.callout?.text, 'Cheapest: cash out MTN MoMo at an agent, deposit at UBA, charge 604.');
});

test('N3 Expenses: baskets, tiles and Due next', () => {
  const p = expensesPage(ctx(), type);
  assert.equal(p.card.label, 'Spending planned for December');
  assert.equal(p.card.pill, '52% paid');
  assert.equal(p.card.line, '402,000 paid, 368,000 to go');
  assert.deepEqual(p.card.parts.map((x) => [x.name, x.amount]), [['Monthly bills', 520_000], ['Food', 150_000], ['Shop stock', 100_000]]);
  assert.deepEqual(p.card.stats.map((s) => s.value), [208_000, 0, 146_000]);
  assert.deepEqual(p.list.rows.map((r) => [r.name, r.detail, r.amount, r.caption]), [
    ['Internet', 'UBA, due 12 Dec, waits for a move', 50_000, 'needs a move'],
    ['Electricity', 'UBA, due 14 Dec, Monthly bills', 12_000, 'ready'],
    ['Phone plan', 'UBA, due 15 Dec, Monthly bills', 146_000, '96,000 to move'],
  ]);
  // Phone plan: 96,000 to move and 50,000 not in yet, so nothing is ready.
  assert.equal(p.list.rows[2].ring.share, 0);
  assert.equal(p.list.total, 4);
});

test('per item: moves made cover the soonest due first; unreceived income waits', () => {
  const c = ctx();
  const st = itemMoveState(c.input, c.month);
  // The client payment lands in UBA itself: it waits for money, not for a move.
  assert.deepEqual(st.get('phone'), { toMove: 96_000, waits: 0 });
  assert.equal(st.get('electricity'), undefined);
  assert.deepEqual(st.get('internet'), { toMove: 50_000, waits: 0 });
});

test('N4 Income: lines and the no-job callout', () => {
  const p = incomePage(ctx());
  assert.equal(p.card.pill, '79% received');
  assert.equal(p.card.line, '985,000 income and 200,000 borrowed. 940,000 received.');
  assert.deepEqual(p.card.stats.map((s) => s.value), [870_000, 115_000, 25_000]);
  assert.deepEqual(p.list.rows.map((r) => [r.name, r.amount, r.caption]), [
    ['Afriland loan', 200_000, 'borrowed'],
    ['Salary', 600_000, 'received'],
    ['Shop sales', 140_000, 'of 310,000 so far'],
    ['Client payment', 50_000, 'expected'],
  ]);
  assert.equal(p.list.rows[1].detail, 'Salary, into SGC, came 28 Nov');
  assert.equal(p.list.rows[2].detail, 'Business, MTN MoMo, 10,000 a day');
  assert.equal(p.callout?.title, '115,000 coming in has no job yet');
  assert.equal(p.callout?.text, 'Salary 80,000, Bond coupon 25,000 and Shop sales 10,000.');
});

test('N5 Savings: goals, tiles and the wallet', () => {
  const p = savingsPage(ctx());
  assert.equal(p.card.pill, '36% saved');
  assert.equal(p.card.line, 'of 1,600,000 across 2 goals');
  assert.deepEqual(p.card.parts.map((x) => [x.name, x.amount, x.tone]), [['Emergency fund', 420_000, 1], ['New laptop', 150_000, 2], ['Still to save', 1_030_000, 4]]);
  assert.deepEqual(p.card.stats.map((s) => s.value), [100_000, 60_000, 200_000]);
  assert.deepEqual(p.list.rows.map((r) => [r.name, r.detail, r.caption]), [
    ['Emergency fund', 'By May 2027, on track', 'of 1,000,000'],
    ['New laptop', 'By Mar 2027, nothing planned yet', 'of 600,000'],
  ]);
  assert.deepEqual(p.wallets?.map((w) => [w.name, w.amount]), [['Afriland savings', 570_000]]);
});

test('N6 Transfers: one row per wallet pair', () => {
  const p = transfersPage(ctx(), type);
  assert.equal(p.card.pill, '64% moved');
  assert.equal(p.card.line, '330,000 moved, 186,000 to go');
  assert.deepEqual(p.card.stats.map((s) => s.value), [612, 404, 54_000]);
  assert.equal(p.list.count, '0 of 3 done');
  assert.deepEqual(p.list.rows.map((r) => [r.name, r.amount, r.detail, r.caption]), [
    ['MTN MoMo to UBA', 50_000, 'By 12 Dec, Internet, charge 604', 'not moved'],
    ['SGC to UBA', 366_000, 'Rest by 15 Dec, charge 4', '96,000 to go'],
    ['SGC to Afriland savings', 100_000, 'Rest by 31 Dec, goals, charge 4', '60,000 moved'],
  ]);
});
