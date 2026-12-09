import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closedCounts, closedWeb, comingUp, webRows, webSummary } from '../app/src/viewmodels/debtsWeb';
import type { DebtFigures } from '../app/src/viewmodels/debtsPage';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const today = d(2026, 12, 9);

const base = (over: Partial<DebtFigures>): DebtFigures => ({
  id: 'x',
  name: 'X',
  lender: '',
  direction: 'owe',
  status: 'active',
  principal: 0,
  left: 0,
  totalRepaid: 0,
  principalRepaid: 0,
  next: null,
  upcoming: [],
  paidOffAt: null,
  settledAt: null,
  expectedAmount: 0,
  expectedDate: null,
  paysForBaskets: 0,
  ...over,
});

const debts: DebtFigures[] = [
  base({
    id: 'bank',
    name: 'Bank loan, Afriland',
    lender: 'Afriland',
    principal: 1_000_000,
    left: 640_000,
    totalRepaid: 405_000,
    principalRepaid: 360_000,
    interestAccrued: 45_000,
    startDate: d(2026, 5, 28),
    terms: { rate: 12, ratePeriod: 'year', method: 'compound', compounding: 'monthly', startDate: d(2026, 5, 28) },
    next: { amount: 75_000, date: d(2026, 12, 28) },
    upcoming: [{ date: d(2026, 12, 28), amount: 75_000, from: 'Afriland current account', last: false, toInterest: 6_420 }],
  }),
  base({
    id: 'phone',
    name: 'Phone on credit',
    lender: 'Tech Hub Limbe',
    principal: 100_000,
    left: 65_000,
    totalRepaid: 35_000,
    principalRepaid: 35_000,
    startDate: d(2026, 9, 1),
    next: { amount: 20_000, date: d(2026, 12, 1) },
    upcoming: [{ date: d(2026, 12, 1), amount: 20_000, from: null, last: false }],
  }),
  base({ id: 'family', name: 'Family loan, Uncle Peter', lender: 'Family', principal: 100_000, left: 80_000, totalRepaid: 20_000, principalRepaid: 20_000, startDate: d(2026, 3, 15) }),
  base({ id: 'marie', name: 'Marie pays you back', lender: 'Marie', direction: 'owed', principal: 100_000, left: 75_000, totalRepaid: 25_000, principalRepaid: 25_000, next: { amount: 25_000, date: d(2026, 12, 15) }, upcoming: [{ date: d(2026, 12, 15), amount: 25_000, from: null, last: false }] }),
  base({ id: 'sgc', name: 'Loan from SGC', status: 'planned', expectedAmount: 500_000, expectedDate: d(2027, 1, 10), paysForBaskets: 2, confidence: 'likely', createdAt: d(2026, 12, 2) }),
  base({ id: 'laptop', name: 'Laptop loan, Ecobank', lender: 'Ecobank', principal: 450_000, left: 0, totalRepaid: 450_000, startDate: d(2026, 1, 10), paidOffAt: d(2026, 9, 14) }),
];

test('the summary cards', () => {
  const s = webSummary(debts, fmt);
  assert.equal(s.owe.amount, 785_000);
  assert.equal(s.owe.line, 'Paid 460,000 of 1,245,000 across 3 debts');
  assert.equal(s.owed.line, 'Back 25,000 of 100,000 from 1 person');
  assert.equal(s.planned.line, '1 loan expected, pays for 2 baskets');
});

test('the You owe table reads as W1', () => {
  const rows = webRows('owe', debts, today, fmt);
  assert.deepEqual(
    rows.map((r) => r.name),
    ['Phone on credit', 'Bank loan, Afriland', 'Family loan, Uncle Peter']
  );
  const bank = rows[1];
  assert.equal(bank.sub, 'Afriland · taken 28 May 2026');
  assert.deepEqual(bank.cells[0], { value: '12% a year', sub: 'Compound, monthly' });
  assert.deepEqual(bank.cells[1], { value: '75,000', sub: '28 Dec' });
  assert.deepEqual(bank.cells[2], { value: '640,000', sub: 'of 1,045,000' });
  assert.equal(rows[0].cells[1].sub, 'Due since 1 Dec');
  assert.equal(rows[0].ring.state, 'overdue');
  assert.deepEqual(rows[2].cells[1], { value: 'No plan yet', sub: 'Set a plan', tone: 'muted', subTone: 'link' });
});

test('the Planned tab reads as W1b', () => {
  const [sgc] = webRows('planned', debts, today, fmt);
  assert.equal(sgc.sub, 'Planned on 2 Dec 2026 · pays for 2 baskets');
  assert.deepEqual(sgc.cells[0], { value: 'Likely', sub: 'Counted in forecasts' });
  assert.equal(sgc.cells[1].sub, 'in 32 days');
});

test('Coming up and closed debts', () => {
  const c = comingUp(debts, today, fmt);
  assert.deepEqual(
    c.rows.map((r) => [r.name, r.sub, r.amount]),
    [
      ['Phone on credit', 'Overdue by 8 days', '20,000'],
      ['Marie pays you back', 'Owed to you', '+25,000'],
      ['Bank loan, Afriland', '6,400 interest, 68,600 off the loan', '75,000'],
    ]
  );
  assert.equal(c.total, 95_000);
  const closed = closedWeb(debts, 'all', fmt);
  assert.deepEqual(closed[0].how, { value: 'Paid off', sub: 'All 450,000 repaid', tone: 'green' });
  assert.equal(closed[0].closedOn, '14 Sep 2026');
  assert.equal(closedCounts({ paidOff: 2, settled: 1, notHappened: 1 }), '2 paid off, 1 forgiven or cancelled, 1 did not happen');
});
