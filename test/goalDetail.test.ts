// A savings goal's page (money planning brief, revision 4, 4.3: B7, B7b,
// B14, B8) from the sample month.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleMonth, SAMPLE_TODAY } from '../app/src/viewmodels/moneyMonthSample';
import { addMoneyHint, addMoneyOptions, goalDetail, newGoalLine, type GoalContext } from '../app/src/viewmodels/goalDetail';
import { cameroonRates } from '../app/src/shared/fees/cameroonRates';

const NAMES: Record<string, string> = { sgc: 'SGC', uba: 'UBA', mtn: 'MTN MoMo', afl: 'Afriland savings' };
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

function ctx(goalId = 'ef'): GoalContext {
  const s = sampleMonth();
  const goal = s.goals.find((g) => g.id === goalId)!;
  const moves = s.contributions.filter((c) => c.goalId === goalId).map((c, i) => ({ id: `m${i}`, amount: c.amount, date: c.date, fromWalletId: c.debtId ? 'afl' : 'sgc', debtId: c.debtId ?? null }));
  return { goal, moves, incomeLines: s.incomeLines, today: SAMPLE_TODAY, currency: 'XAF', fmt, walletName: (id) => NAMES[id] ?? id, debtName: () => 'Afriland loan' };
}

test('B7 Plan: hero, sources, this month, callout', () => {
  const d = goalDetail(ctx());
  assert.equal(d.hero.label, 'Saved in Afriland savings');
  assert.equal(d.hero.figure, 420_000);
  assert.equal(d.hero.line, 'of 1,000,000 by May 2027');
  assert.equal(d.hero.percent, 42);
  assert.deepEqual(d.hero.stats.map((x) => x.value), ['580,000', '6', '97,000']);
  assert.deepEqual(d.planRows.map((r) => [r.name, r.detail, r.amount]), [
    ['Monthly saving', 'From SGC on the 28th, moved to Afriland savings', 100_000],
    ['This month', '60,000 moved, 40,000 still to move', 60_000],
    ['Wallet', 'Afriland savings, savings wallet', null],
  ]);
  assert.equal(d.callout.title, 'On track for May 2027');
  assert.equal(d.callout.text, 'Keep 100,000 a month and you reach 1,000,000 with 20,000 to spare.');
  assert.equal(d.stillThisMonth, 40_000);
});

test('B7b History: newest first, read against the plan', () => {
  const d = goalDetail(ctx());
  assert.deepEqual(d.history.map((r) => [r.name, r.detail, r.amount, r.caption]), [
    ['Part of Afriland loan', '2 Dec, linked to the loan in Debts', 200_000, 'from a loan'],
    ['Monthly saving', '1 Dec, from SGC', 60_000, '40,000 to come'],
    ['Monthly saving', '1 Nov, from SGC', 100_000, 'in full'],
    ['Monthly saving', '1 Oct, from SGC', 60_000, '40,000 short'],
  ]);
});

test('New laptop: nothing planned', () => {
  const d = goalDetail(ctx('laptop'));
  assert.equal(d.callout.title, 'Nothing planned yet');
  assert.equal(d.callout.text, 'It needs 113,000 a month to reach 600,000 by Mar 2027.');
});

test('B14 Add money: cheapest way marked, the hint', () => {
  const wallets = [
    { id: 'sgc', name: 'SGC', type: 'Bank', balance: 180_000, feeRates: cameroonRates('bank', 'SGC') },
    { id: 'mtn', name: 'MTN MoMo', type: 'Mobile Money', balance: 128_000, feeRates: cameroonRates('mtn_momo') },
    { id: 'afl', name: 'Afriland savings', type: 'Savings Account', balance: 570_000, feeRates: cameroonRates('bank', 'Afriland') },
  ];
  const opts = addMoneyOptions({ amount: 40_000, goalWalletId: 'afl', wallets, fmt, walletName: (id) => NAMES[id] ?? id });
  assert.deepEqual(opts.map((o) => o.name), ['SGC', 'MTN MoMo', 'Part of a loan']);
  assert.equal(opts[0].cheapest, true);
  assert.equal(opts[0].detail, 'Has 180,000. Moved to Afriland savings');
  assert.equal(addMoneyHint(40_000, 40_000, 100_000, fmt), "Finishes this month's 100,000");
});

test('B8: what the sources reach', () => {
  const line = newGoalLine({ target: 450_000, targetDate: new Date(2027, 8, 30), sources: [{ type: 'income', incomeLineId: 'salary', amount: 50_000, mode: 'fixed' }, { type: 'income', incomeLineId: 'shop', mode: 'left_over' }], lineName: (id) => (id === 'salary' ? 'Salary' : 'Shop sales'), today: SAMPLE_TODAY, currency: 'XAF', alreadySaved: 0, fmt });
  assert.deepEqual(line, { tone: 'success', text: 'Salary alone reaches 450,000 by Sep 2027. Shop sales gets you there sooner.' });
});
