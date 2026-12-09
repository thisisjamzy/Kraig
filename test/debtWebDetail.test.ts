import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCard, repaymentsTable, scheduleTable } from '../app/src/viewmodels/debtWebDetail';
import { repaymentSchedule } from '../app/src/viewmodels/debtSchedule';
import { advance, dayNumber, startState } from '../app/src/viewmodels/debtInterest';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

// The design's example (brief, Phase 1 and the Phase 8 done-check):
// 1,000,000 at 12% a year compound monthly, 640,000 left on 8 Dec 2026,
// 75,000 a month on the 28th.
const terms = { rate: 12, ratePeriod: 'year' as const, method: 'compound' as const, compounding: 'monthly' as const, startDate: d(2026, 5, 28) };
const state = advance({ ...startState(640_000, d(2026, 11, 28), terms), day: dayNumber(d(2026, 11, 28)), period: 6 }, d(2026, 12, 8));
const plan = { amount: 75_000, interval: 'monthly' as const, nextPaymentDate: d(2026, 12, 28), isActive: true };

test('the schedule table reads as W2b', () => {
  const schedule = repaymentSchedule(0, plan, [], 600, state);
  const t = scheduleTable(schedule, d(2026, 12, 8));
  assert.equal(t.rows[0].due, '28 Dec 2026');
  assert.equal(t.rows[0].tag, 'Next payment');
  assert.equal(t.rows[0].toInterest, 6_400);
  assert.equal(t.rows[0].offLoan, 68_600);
  const last = t.rows[t.rows.length - 1];
  assert.equal(last.due, '28 Aug 2027');
  assert.equal(last.tag, 'Last payment, paid off');
  assert.equal(t.total?.label, 'Still to pay, 9 payments');
  const card = planCard(plan, schedule, 'Afriland current account', false, fmt)!;
  assert.deepEqual(card.slice(0, 4).map((r) => r.value), ['75,000 a month', 'The 28th of each month', 'Afriland current account', 'Aug 2027']);
});

test('the repayments table and where the money went', () => {
  const t = repaymentsTable(
    [
      { id: 'a', date: d(2026, 6, 28), amount: 30_000, toInterest: 8_000, toPrincipal: 22_000, wallet: 'MTN MoMo', transactionId: 't1', note: '' },
      { id: 'b', date: d(2026, 7, 28), amount: 75_000, toInterest: 7_800, toPrincipal: 67_200, wallet: 'Afriland current account', transactionId: 't2', note: '' },
    ],
    false
  );
  assert.deepEqual(t.rows.map((r) => r.sub), ['From Afriland current account', 'First payment, from MTN MoMo']);
  assert.deepEqual(t.where, { total: 105_000, loan: 89_200, interest: 15_800 });
  assert.equal(t.total?.sub, '2 payments');
});
