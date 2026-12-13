// W1 web Budget (money planning 2) from the sample month.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleMonth } from '../app/src/viewmodels/moneyMonthSample';
import { moneyMonth } from '../app/src/viewmodels/moneyMonth';
import { webBudget } from '../app/src/viewmodels/webBudget';

const NAMES: Record<string, string> = { sgc: 'SGC', uba: 'UBA', mtn: 'MTN MoMo', afl: 'Afriland savings' };
const TYPES: Record<string, string> = { sgc: 'Bank', uba: 'Bank', mtn: 'Mobile Money', afl: 'Savings Account' };
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

test('W1 Expenses tab: cards, Due next, Baskets, Needs you', () => {
  const input = sampleMonth();
  const w = webBudget({ input, month: moneyMonth(input), fmt, walletName: (id) => NAMES[id] ?? id }, 'expenses', (id) => TYPES[id] ?? null);
  assert.deepEqual(w.cards.map((c) => [c.label, c.figure, c.line]), [
    ['Expenses', 770_000, '402,000 paid, 368,000 to go'],
    ['Income', 985_000, '740,000 received, 115,000 not planned'],
    ['Savings', 570_000, 'of 1,600,000 across 2 goals'],
    ['Transfers', 516_000, '330,000 moved, charges due 612'],
  ]);
  assert.deepEqual(w.lists.map((l) => [l.title, l.count]), [['Due next', '3'], ['Baskets', '3']]);
  assert.deepEqual(w.lists[1].rows.map((r) => [r.name, r.detail, r.amount, r.caption]), [
    ['Monthly bills', 'UBA, funded by Salary', 312_000, 'of 520,000 paid'],
    ['Food', 'Allowance, MTN MoMo, 37,500 a week', 80_000, 'of 150,000 spent'],
    ['Shop stock', 'MTN MoMo, funded by Shop sales', 10_000, 'of 100,000 paid'],
  ]);
  assert.deepEqual(w.needsYou.map((c) => c.title), ['Move 50,000 to UBA by 12 Dec', '80,000 of Salary not planned', 'New laptop has nothing planned']);
  assert.equal(w.needsYou[2].text, 'It needs 113,000 a month to reach 600,000 by Mar 2027.');
  assert.deepEqual(w.charges, { due: 612, paid: 404 });
});
