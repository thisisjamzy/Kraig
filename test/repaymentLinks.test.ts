// A dated repayment recorded from the debt's Repay form pays its budget
// line, so Budget no longer counts it paid and still to pay (20 Dec 2026).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scheduledLineLinks, withScheduledLineLinks } from '../app/src/shared/budget/repaymentLinks';

const tx = (id: string, amount: number, over: Record<string, unknown> = {}) => ({ id, type: 'Expense', amount, isDebtRepayment: true, linkedDebtId: 'momo', bucketItem: null, ...over }) as never;
const debt = (scheduled: Record<string, unknown>[]) => ({ id: 'momo', paymentPlan: { type: 'none', scheduled } }) as never;
const sched = (id: string, amount: number, over: Record<string, unknown> = {}) => ({ id, amount, amountMode: 'set', itemId: `debt_momo_${id}`, repaymentId: `r_${id}`, ...over });

test('a recorded scheduled repayment links its unlinked expense to the line', () => {
  const links = scheduledLineLinks([tx('t1', 50_000)], [debt([sched('s1', 50_000)])]);
  assert.deepEqual(links.get('t1'), { bucketId: 'debt-repayments', itemId: 'debt_momo_s1' });
});

test('nothing is linked when the amount, debt or recording does not match', () => {
  assert.equal(scheduledLineLinks([tx('t1', 40_000)], [debt([sched('s1', 50_000)])]).size, 0);
  assert.equal(scheduledLineLinks([tx('t1', 50_000, { linkedDebtId: 'other' })], [debt([sched('s1', 50_000)])]).size, 0);
  assert.equal(scheduledLineLinks([tx('t1', 50_000)], [debt([sched('s1', 50_000, { repaymentId: null })])]).size, 0);
  assert.equal(scheduledLineLinks([tx('t1', 50_000, { isDebtRepayment: false })], [debt([sched('s1', 50_000)])]).size, 0);
});

test('a line already paid, or an expense already linked, is left alone', () => {
  const linked = tx('t0', 50_000, { bucketItem: { bucketId: 'debt-repayments', itemId: 'debt_momo_s1' } });
  assert.equal(scheduledLineLinks([linked, tx('t1', 50_000)], [debt([sched('s1', 50_000)])]).size, 0);
  assert.equal(scheduledLineLinks([tx('t1', 50_000)], [debt([sched('s1', 50_000)])], new Set(['debt_momo_s1'])).size, 0);
});

test('two recorded lines of the same amount take one expense each', () => {
  const out = withScheduledLineLinks([tx('t1', 50_000), tx('t2', 50_000)], [debt([sched('s1', 50_000), sched('s2', 50_000)])]) as { id: string; bucketItem: { itemId: string } }[];
  assert.deepEqual(out.map((t) => t.bucketItem.itemId), ['debt_momo_s1', 'debt_momo_s2']);
});

// A repaid debt showed upcoming payments (20 Dec 2026): its unpaid Debt
// repayments lines are no payment to make.
import { debtIsClosed, withoutClosedDebtLines } from '../app/src/shared/budget/repaymentLinks';

const open = { id: 'momo', status: 'active', currentBalance: 100_000, paidOffAt: null } as never;
const repaid = { id: 'momo', status: 'active', currentBalance: 0, paidOffAt: { toDate: () => new Date() } } as never;
const line = (id: string, over: Record<string, unknown> = {}) => ({ id, debtId: 'momo', completed: false, payments: [], ...over });
const basket = (lines: ReturnType<typeof line>[]) => ({ 'debt-repayments': lines, bills: [{ id: 'rent', debtId: null, completed: false, payments: [] }] });

test('a debt paid off, forgiven or cancelled is closed; one with money left is not', () => {
  assert.equal(debtIsClosed(repaid), true);
  assert.equal(debtIsClosed({ status: 'cancelled', currentBalance: 50_000, paidOffAt: null } as never), true);
  assert.equal(debtIsClosed({ status: 'active', currentBalance: 0, paidOffAt: null } as never), true);
  assert.equal(debtIsClosed(open), false);
});

test("a repaid debt's unpaid lines go; its paid lines and other baskets stay", () => {
  const items = basket([line('due'), line('paid', { payments: [{ id: 't' }] }), line('linked'), line('done', { completed: true })]);
  const out = withoutClosedDebtLines(items, [repaid], new Set(['linked']), true);
  assert.deepEqual(out['debt-repayments'].map((i) => i.id), ['paid', 'linked', 'done']);
  assert.equal(out.bills.length, 1);
});

test('lines of an open debt stay; a debt gone from the list drops them, but not while loading', () => {
  const items = basket([line('due')]);
  assert.equal(withoutClosedDebtLines(items, [open], new Set(), true), items);
  assert.equal(withoutClosedDebtLines(items, [], new Set(), true)['debt-repayments'].length, 0);
  assert.equal(withoutClosedDebtLines(items, [], new Set(), false), items);
});
