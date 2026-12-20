// The Budget report (owner, 20 Dec 2026): loans beside income, debt
// repayments as expenses, and where the month's money went.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debtPlanItems, type DebtPlanInput } from '../app/src/shared/budget/debtPlanItems';
import { moneyMonth, type MoneyMonthInput } from '../app/src/viewmodels/moneyMonth';
import { sampleMonth } from '../app/src/viewmodels/moneyMonthSample';
import { expensesPage, planCard, reportCard } from '../app/src/viewmodels/budgetPages';
import { webBudget } from '../app/src/viewmodels/webBudget';

const ts = (d: Date) => ({ toDate: () => d, toMillis: () => d.getTime() });
const day = (m: number, d: number) => new Date(2026, m - 1, d);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const ctxOf = (input: MoneyMonthInput, unaccounted = 0) => ({ input, month: moneyMonth(input), fmt, walletName: (id: string) => id, unaccounted });

const debt = (over: Record<string, unknown> = {}) => ({
  id: 'momo', name: 'Momokash', debtType: 'cash', accountId: 'mtn', principalAmount: 500_000, currentBalance: 300_000, totalRepaid: 200_000, currency: 'XAF', startDate: ts(day(6, 1)),
  paymentPlan: { type: 'recurring', recurring: { amount: 50_000, interval: 'monthly', nextPaymentDate: ts(day(12, 28)), isActive: true } },
  ...over,
});
const repayment = (id: string, d: Date, over = {}) => ({ id, type: 'Expense', isDebtRepayment: true, linkedDebtId: 'momo', amount: 50_000, accountId: 'mtn', date: ts(d), description: 'Repayment: Momokash', ...over });
const run = (over: Record<string, unknown> = {}) =>
  debtPlanItems({ month: '2026-12', today: day(12, 9), debts: [debt()], items: [], transactions: [], repaymentItems: new Map(), lineWallet: () => null, display: (n: number) => n, accountCurrency: new Map(), ...over } as unknown as DebtPlanInput);
const brief = (xs: ReturnType<typeof run>) => xs.map((i) => [i.name, i.planned, i.paid, i.due?.getDate()]);
const item = (id: string, bucketId: string, transactionIds: string[] = []) => ({ itemId: id, bucketId, type: 'Expense', planned: 50_000, transactionIds });

test('a repeating plan is an expense of each month it falls in', () => {
  assert.deepEqual(brief(run()), [['Momokash', 50_000, 0, 28]]);
  assert.deepEqual(brief(run({ month: '2027-01' })), [['Momokash', 50_000, 0, 28]]);
  assert.deepEqual(run({ month: '2026-11' }), []);
  // A debt written before `status` existed is active; planned, settled and lent ones add nothing.
  for (const over of [{ status: 'planned' }, { status: 'forgiven' }, { direction: 'owed' }, { currentBalance: 0 }]) assert.deepEqual(run({ debts: [debt(over)] }), []);
});

test('an overdue payment counts in this month, not in a later one', () => {
  const late = [debt({ paymentPlan: { type: 'recurring', recurring: { amount: 50_000, interval: 'monthly', nextPaymentDate: ts(day(11, 20)), isActive: true } } })];
  assert.deepEqual(brief(run({ debts: late })), [['Momokash', 50_000, 0, 20], ['Momokash', 50_000, 0, 20]]);
  assert.equal(run({ debts: late, month: '2027-01' }).length, 1);
});

test('repayments are never counted twice', () => {
  const paid = repayment('t1', day(12, 2));
  assert.deepEqual(brief(run({ transactions: [paid] })), [['Momokash', 50_000, 50_000, 2], ['Momokash', 50_000, 0, 28]]);
  // Counted by a basket item already.
  assert.deepEqual(brief(run({ transactions: [paid], items: [item('x', 'debt-repayments', ['t1'])] })), [['Momokash', 50_000, 0, 28]]);
  // Budgeted by an ordinary basket item its repayments are recorded against.
  assert.deepEqual(run({ items: [item('loanpay', 'bills')], repaymentItems: new Map([['momo', new Set(['loanpay'])]]) }), []);
  // A dated repayment with a budget line is that line; without one it comes from the debt.
  const dated = (itemId: string | null) => [debt({ paymentPlan: { type: 'none', scheduled: [{ id: 's1', date: ts(day(12, 20)), amountMode: 'set', amount: 70_000, paidFrom: null, itemId, repaymentId: null }] } })];
  assert.deepEqual(run({ debts: dated('line1'), items: [item('line1', 'debt-repayments')] }), []);
  assert.deepEqual(brief(run({ debts: dated(null) })), [['Momokash', 70_000, 0, 20]]);
});

test('spending paid for by a loan is not a deficit', () => {
  const input = sampleMonth();
  input.goals = [];
  input.contributions = [];
  input.income = input.income.filter((t) => t.incomeSubtype !== 'debt_financing');
  input.items.push({ id: 'roof', name: 'Roof', basketId: 'home', basketName: 'Home', planned: 400_000, paid: 0, walletId: 'afl', due: day(12, 20), funding: [{ lineId: 'debt:roof-loan', amount: 400_000 }] });
  // 985,000 coming in against 1,170,000: short without the loan.
  input.loans = [];
  assert.equal(planCard(ctxOf(input)).label, 'Short in December');
  assert.equal(planCard(ctxOf(input)).figure, 185_000);
  // Arrived in an earlier month, and still paying for this one.
  const loan = { key: 'debt:roof-loan', name: 'Roof loan', walletId: 'afl', received: 500_000 };
  input.loans = [loan];
  const card = planCard(ctxOf(input));
  assert.deepEqual([card.label, card.figure], ['Not planned yet in December', 215_000]);
  assert.equal(card.line, '985,000 income and 400,000 borrowed coming in. 1,170,000 already has a job.');
  assert.equal(moneyMonth(input).soFar.borrowed, 0);
  // Arriving this month: all of it, once.
  input.income.push({ amount: 500_000, date: day(12, 4), type: 'Income', incomeSubtype: 'debt_financing', debtId: 'roof-loan' });
  assert.deepEqual(moneyMonth(input).borrowed, { total: 500_000, arrived: 500_000, earlier: 0, expected: 0, perLoan: [{ key: 'debt:roof-loan', debtId: 'roof-loan', name: 'Roof loan', walletId: 'afl', amount: 500_000, state: 'arrived', on: day(12, 4) }] });
  // Planned: counts only in the month it is expected.
  input.income.pop();
  input.loans = [{ ...loan, received: 0, expected: 450_000, expectedOn: day(12, 18) }];
  assert.equal(moneyMonth(input).borrowed.total, 450_000);
  input.loans = [{ ...loan, received: 0, expected: 450_000, expectedOn: new Date(2027, 0, 18) }];
  assert.equal(moneyMonth(input).borrowed.total, 0);
});

test('where the money went: everything in, spent, saved, unaccounted and left', () => {
  const input = sampleMonth();
  input.income.push({ amount: 30_000, date: day(12, 5), type: 'Income', lineId: null });
  input.actuals = { spent: 450_000, saved: 260_000, withdrawn: 0, unplannedSpent: 47_596, fees: 404 };
  const c = reportCard(ctxOf(input, 20_000));
  assert.equal(c.figure, 970_000);
  assert.equal(c.line, '770,000 income and 200,000 borrowed. 240,000 is left.');
  assert.deepEqual(c.parts.map((p) => [p.name, p.amount]), [['Spent', 450_000], ['Savings', 260_000], ['Unaccounted', 20_000], ['Left', 240_000]]);
  assert.deepEqual(c.stats.map((s) => s.value), [450_000, 260_000, 20_000]);
  input.actuals = { spent: 1_000_000, saved: 0, withdrawn: 10_000, unplannedSpent: 0, fees: 0 };
  assert.equal(reportCard(ctxOf(input)).line, '770,000 income and 200,000 borrowed. 20,000 more went out than came in. 10,000 was taken from savings.');
});

test('a debt payment shows on the Expenses page and opens its debt', () => {
  const input = sampleMonth();
  input.items.push(...run({ debts: [debt({ paymentPlan: { type: 'recurring', recurring: { amount: 50_000, interval: 'monthly', nextPaymentDate: ts(day(12, 10)), isActive: true } } })] }));
  const p = expensesPage(ctxOf(input), true);
  assert.equal(p.card.figure, 820_000);
  assert.deepEqual(p.more![1].rows.find((r) => r.name === 'Debt repayments')?.caption, 'of 50,000 paid');
  assert.deepEqual([p.list.rows[0].name, p.list.rows[0].href], ['Momokash', '/debts/momo']);
  const web = webBudget(ctxOf(input), 'expenses', () => null);
  assert.equal(web.lists[2].rows.find((r) => r.name === 'Debt repayments')?.href, '/debts');
});
