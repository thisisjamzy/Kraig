// Funding (brief "funding and planned debt", Part 1): app/src/shared/budget/funding.ts
// with the month budget, and planned debt's pure rules (viewmodels/plannedDebt.ts).
// Run: npx tsx --tsconfig app/tsconfig.json --test test/funding.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthBudget, type MonthBudgetInput } from '../app/src/shared/budget/monthBudget';
import { fundingFor, fundingOrigin, fundingSentence, fundingView } from '../app/src/shared/budget/funding';
import { atRiskDebts, countsInScenario, coveredByPartial, isRealDebt } from '../app/src/viewmodels/plannedDebt';

const ts = (iso: string) => ({ toDate: () => new Date(`${iso}T00:00:00`) }) as never;
const item = (id: string, goalId: string, amount: number, extra: Record<string, unknown> = {}) => ({
  id,
  goalId,
  name: id,
  amount,
  categoryId: goalId === 'pay' ? 'salary' : 'bills',
  dueDate: ts('2026-01-05'),
  recurrence: { frequency: 'Monthly' as const, interval: 1 },
  completed: false,
  charges: null,
  ...extra,
});

function setup(rentLine: string | null = null) {
  const buckets = [
    { id: 'pay', name: 'Income', currency: 'XAF', type: 'Income' as const, kind: 'Fixed' as const },
    { id: 'home', name: 'Home', currency: 'XAF', type: 'Expense' as const, kind: 'Fixed' as const, fundingLineId: 'Salary' },
  ];
  const itemsByBucket = {
    pay: [item('Salary', 'pay', 600_000), item('Side', 'pay', 100_000)],
    home: [item('Rent', 'home', 450_000, rentLine ? { fundingLineId: rentLine } : {}), item('Power', 'home', 70_000)],
  };
  const input: MonthBudgetInput = {
    month: '2026-12',
    buckets,
    itemsByBucket,
    transactions: [],
    transfers: [],
    allocations: [],
    accountCurrency: new Map(),
    categories: new Map([
      ['salary', { name: 'Salary', transactionType: 'Income' }],
      ['bills', { name: 'Bills', transactionType: 'Expense' }],
    ]),
    baseCurrency: 'XAF',
    toDisplay: (n) => n,
  };
  const budget = buildMonthBudget(input);
  const itemsById = new Map(Object.values(itemsByBucket).flat().map((i) => [i.id, i]));
  const bucketsById = new Map(buckets.map((b) => [b.id, b]));
  return { budget, view: fundingView(budget, itemsById, bucketsById) };
}

test('a basket funded by Salary: its items say "from the basket" and count as assigned', () => {
  const { budget, view } = setup();
  assert.equal(budget.itemsByKey.get('Rent@2026-12')!.fundingLineId, 'Salary');
  assert.equal(fundingOrigin({}, { fundingLineId: 'Salary' }), 'basket');
  const salary = view.rows.find((r) => r.lineId === 'Salary')!;
  assert.equal(salary.expected, 600_000);
  assert.equal(salary.assigned, 520_000);
  assert.equal(fundingSentence(salary, (n) => n.toLocaleString('en-US')).text, 'Salary: 600,000 expected. 520,000 assigned. 80,000 not yet assigned.');
  assert.equal(view.unfunded, 0);
});

test('moving one item to another line moves it in the totals; the basket keeps the rest', () => {
  const { view } = setup('Side');
  assert.equal(view.rows.find((r) => r.lineId === 'Salary')!.assigned, 70_000);
  const side = view.rows.find((r) => r.lineId === 'Side')!;
  assert.equal(side.assigned, 450_000);
  assert.equal(side.over, true);
  assert.equal(fundingSentence(side, (n) => n.toLocaleString('en-US')).warning, 'Assigned 350,000 more than this line brings in.');
  assert.deepEqual(side.uses.map((u) => [u.itemId, u.name]), [['Rent', 'Rent']]);
});

test('older data still counts: an item waiting for one income line, a basket paid from one', () => {
  assert.equal(fundingFor({ automation: { trigger: 'income', incomeItemId: 'Salary' } }, null), 'Salary');
  assert.equal(fundingFor({}, { defaultPaidFrom: 'income:Side' }), 'Side');
  assert.equal(fundingFor({ fundingLineId: 'Side' }, { fundingLineId: 'Salary' }), 'Side');
  assert.equal(fundingFor({ fundingLineId: 'Side' }, { type: 'Income' }), null, 'an Income basket is never funded');
});

test('a planned debt counts in the scenarios its confidence allows', () => {
  assert.equal(countsInScenario('likely', 'expected'), true);
  assert.equal(countsInScenario('likely', 'cautious'), false);
  assert.equal(countsInScenario('uncertain', 'expected'), false);
  assert.equal(countsInScenario('uncertain', 'optimistic'), true);
  assert.equal(countsInScenario('confirmed', 'cautious'), true);
  assert.equal(isRealDebt({ status: 'planned' }), false);
  assert.equal(isRealDebt({ status: 'not_happened' }), false);
  assert.equal(isRealDebt({ status: 'cancelled' }), true);
});

test('"It came in partly" ticks items in priority order while the money covers them', () => {
  const { covered } = coveredByPartial(
    [
      { id: 'rent', amount: 200_000 },
      { id: 'school', amount: 150_000 },
      { id: 'car', amount: 120_000 },
    ],
    300_000
  );
  assert.deepEqual([...covered], ['rent']);
  const two = coveredByPartial([{ id: 'rent', amount: 200_000 }, { id: 'school', amount: 150_000 }, { id: 'phone', amount: 90_000 }], 300_000);
  assert.deepEqual([...two.covered], ['rent', 'phone'], 'a later, smaller item can still fit');
});

test('At risk: items due before a Likely loan is expected', () => {
  const cards = atRiskDebts(
    [{ id: 'd1', name: 'Loan from SGC', status: 'planned', confidence: 'likely', expectedDate: new Date(2027, 0, 10), incomeLineId: 'loan' }],
    [
      { name: 'Rent', due: new Date(2027, 0, 5), fundingLineId: 'loan' },
      { name: 'School fees', due: new Date(2027, 0, 8), fundingLineId: 'loan' },
      { name: 'Car', due: new Date(2027, 0, 20), fundingLineId: 'loan' },
    ]
  );
  assert.equal(cards.length, 1);
  assert.equal(cards[0].text, 'Rent and School fees depend on Loan from SGC, expected 10 Jan, after they are due.');
  assert.equal(atRiskDebts([{ id: 'd1', name: 'X', status: 'planned', confidence: 'confirmed', expectedDate: new Date(2027, 0, 10), incomeLineId: 'loan' }], [{ name: 'Rent', due: new Date(2027, 0, 5), fundingLineId: 'loan' }]).length, 0);
});

test('the forecast counts a Likely planned loan in Expected, not Cautious, with its repayments', async () => {
  const { runEngine } = await import('../app/src/viewmodels/plans/engine');
  const base = {
    today: new Date(2026, 11, 2),
    months: ['2026-12', '2027-01'],
    startBalance: 100_000,
    income: [{ key: 'loan@2027-01', name: 'Loan from SGC', month: '2027-01', date: new Date(2027, 0, 10), amount: 500_000, received: false, confidence: 'likely' as const }],
    lines: [],
    fees: [],
    plannedOut: [{ date: new Date(2027, 0, 30), amount: 50_000, name: 'Loan from SGC repayment', confidence: 'likely' as const }],
    cushion: 0,
  };
  const expected = runEngine({ ...base, scenario: 'expected' });
  const cautious = runEngine({ ...base, scenario: 'cautious' });
  assert.equal(expected.months[1].income, 500_000);
  assert.equal(expected.months[1].endBalance, 550_000);
  assert.equal(cautious.months[1].income, 0);
  assert.equal(cautious.months[1].endBalance, 100_000, 'neither the money in nor the repayment out');
});
