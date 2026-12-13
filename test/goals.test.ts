import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wholePercent } from '../app/src/viewmodels/budgetCard';
import { goalPlan, goalWalletError, monthsLeft, savedFor, GOAL_WALLET_MESSAGE } from '../app/src/viewmodels/goals';

const today = new Date(2026, 11, 9);

test('test 3: Emergency fund is on track with 20,000 to spare', () => {
  const p = goalPlan({ target: 1_000_000, targetDate: new Date(2027, 4, 31), sources: [{ type: 'income', incomeLineId: 'salary', amount: 100_000, mode: 'fixed' }] }, 420_000, today, 'XAF');
  assert.equal(p.months, 6);
  assert.equal(p.neededMonthly, 97_000);
  assert.equal(p.status, 'on_track');
  assert.equal(p.spare, 20_000);
});

test('test 3: New laptop needs 113,000 and has nothing planned', () => {
  const p = goalPlan({ target: 600_000, targetDate: new Date(2027, 2, 31), sources: [] }, 150_000, today, 'XAF');
  assert.equal(p.months, 4);
  assert.equal(p.neededMonthly, 113_000);
  assert.equal(p.status, 'nothing_planned');
});

test('test 3: a 15,000 goal over 4 months needs 4,000; behind when less is planned', () => {
  const p = goalPlan({ target: 15_000, targetDate: new Date(2027, 2, 1), sources: [{ type: 'income', amount: 3_000 }] }, 0, today, 'XAF');
  assert.equal(p.neededMonthly, 4_000);
  assert.equal(p.status, 'behind');
  assert.equal(p.behindBy, 1_000);
  assert.equal(goalPlan({ target: 15, targetDate: new Date(2027, 2, 1), sources: [] }, 0, today, 'EUR').neededMonthly, 4);
});

test('savings totals: 570,000 of 1,600,000 is 36%', () => {
  const transfers = [60_000, 200_000, 100_000, 60_000].map((amount) => ({ goalId: 'ef', amount })).concat([{ goalId: 'laptop', amount: 150_000 }]);
  const saved = savedFor('ef', transfers) + savedFor('laptop', transfers);
  assert.equal(saved, 570_000);
  assert.equal(wholePercent(saved, 1_600_000), 36);
  assert.equal(monthsLeft(today, today), 1);
});

test('test 4: a goal refuses a non-savings wallet', () => {
  assert.equal(goalWalletError({ type: 'Savings Account' }), null);
  assert.equal(goalWalletError({ type: 'Mobile Money' }), GOAL_WALLET_MESSAGE);
  assert.equal(goalWalletError(null), GOAL_WALLET_MESSAGE);
});
