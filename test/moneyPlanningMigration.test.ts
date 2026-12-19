import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrationCounts, planMoneyPlanningMigration } from '../app/src/shared/budget/moneyPlanningMigration';
import { storedFundingIn } from '../app/src/shared/budget/funding';

const input = () => ({
  baskets: [
    { id: 'inc', type: 'Income', name: 'Income' },
    { id: 'bills', type: 'Expense', name: 'Bills' },
    { id: 'loanT', type: 'Transfer', name: 'Loan: transfers', defaultLineId: 'loan-line' },
    { id: 'move', type: 'Transfer', name: 'Moves' },
    { id: 'sav', type: 'Savings', name: 'Holiday', targetAmount: 300_000, deadline: '2027-06-01' },
  ],
  items: {
    inc: [
      { id: 'salary', name: 'Salary', amount: 600_000, accountId: 'sgc', incomeSubtype: 'earned' },
      { id: 'loan-line', name: 'Loan from Afriland', amount: 200_000, accountId: 'afl', incomeSubtype: 'debt_financing' },
    ],
    bills: [
      { id: 'rent', name: 'Rent', funding: [{ lineId: 'salary', amount: null }], fundingOverrides: { '2026-12': [{ lineId: 'loan-line', amount: 100_000 }] } },
      { id: 'tv', name: 'TV', changesFrom: { '2027-01': { amount: 5, funding: [{ lineId: 'loan-line', amount: null }] } } },
    ],
    loanT: [
      { id: 't1', toAccountId: 'afl' },
      { id: 't2', toAccountId: 'uba' },
    ],
    move: [{ id: 'm1' }],
    sav: [],
  },
  debts: [{ id: 'd1', incomeLineId: 'loan-line' }],
  accounts: [
    { id: 'afl', type: 'Savings Account', name: 'Afriland', lockedAmount: 50_000 },
    { id: 'uba', type: 'Bank', name: 'UBA' },
  ],
  existingIncomeLineIds: new Set<string>(),
});

test('the dry run counts what the migration would do', () => {
  const plan = planMoneyPlanningMigration(input());
  assert.deepEqual(migrationCounts(plan), {
    'Income lines to copy': 1,
    'Income lines already copied': 0,
    'Debt financing lines (loans, not copied)': 1,
    'Loans whose funding moves to { debtId }': 1,
    'Items with funding entries rewritten': 2,
    'Funding entries rewritten': 2,
    'Income baskets to archive': 1,
    'Transfer basket items read as moves': 1,
    'Plan a transfer records into savings (goal sources)': 1,
    'Plan a transfer records to other wallets (moves)': 1,
    'Savings baskets to offer as goals': 1,
    'Wallets with a locked amount to offer as goals': 1,
  });
  assert.equal(migrationCounts(planMoneyPlanningMigration({ ...input(), existingIncomeLineIds: new Set(['salary']) }))['Income lines already copied'], 1);
});

test('test 6: migrated lines keep their ids, and loan entries resolve to the debt', () => {
  const plan = planMoneyPlanningMigration(input());
  assert.deepEqual(plan.incomeLines.map((l) => l.id), ['salary']);
  const rent = plan.fundingRewrites.find((r) => r.itemId === 'rent')!;
  assert.deepEqual(rent.set, { 'fundingOverrides.2026-12': [{ debtId: 'd1', amount: 100_000 }] });
  // Read back after the migration: Salary still by its id, the loan by its key.
  const after = { funding: [{ lineId: 'salary', amount: null }], fundingOverrides: { '2026-12': rent.set['fundingOverrides.2026-12'] } } as never;
  assert.deepEqual(storedFundingIn(after, '2026-12'), [{ lineId: 'debt:d1', amount: 100_000 }]);
  assert.deepEqual(storedFundingIn(after, '2026-11'), [{ lineId: 'salary', amount: null }]);
});

// Fix (19 Dec 2026): an income item with no repeat of its own takes its
// basket's schedule, never a blanket Monthly.
import { legacyCadence } from '../app/src/shared/budget/moneyPlanningMigration';

test('a one-off basket gives one-off lines, due on the item date; a recurring one stays monthly', () => {
  const due = new Date(2026, 9, 2);
  const plan = planMoneyPlanningMigration({
    baskets: [
      { id: 'once', type: 'Income', kind: 'Variable', cadence: 'Once', name: 'Outstanding payments from AIMS' },
      { id: 'monthly', type: 'Income', kind: 'Fixed', cadence: 'Monthly', name: 'Income streams' },
    ],
    items: {
      once: [{ id: 'salary', name: 'Unpaid half of July salary', amount: 500_000, dueDate: due, accountId: 'w1', recurrence: null }],
      monthly: [
        { id: 'aims', name: 'AIMS', amount: 1_013_381, dueDate: due, accountId: 'w1', recurrence: { frequency: 'Monthly' } },
        { id: 'plain', name: 'Other salary', amount: 10, dueDate: due, accountId: 'w1', recurrence: null },
      ],
    },
    debts: [],
    accounts: [],
    existingIncomeLineIds: new Set(),
  });
  const cadence = Object.fromEntries(plan.incomeLines.map((l) => [l.id, [l.data.cadence, l.data.expectedOn]]));
  assert.deepEqual(cadence.salary, ['Once', due]);
  assert.equal(cadence.aims[0], 'Monthly');
  assert.equal(cadence.plain[0], 'Monthly');
});

test('legacyCadence: repeats first, else Fixed is monthly and Variable one-off', () => {
  assert.equal(legacyCadence({ repeats: 'once', kind: 'Fixed' }), 'Once');
  assert.equal(legacyCadence({ repeats: 'monthly', kind: 'Variable' }), 'Monthly');
  assert.equal(legacyCadence({ kind: 'Variable' }), 'Once');
  assert.equal(legacyCadence({ kind: 'Fixed' }), 'Monthly');
});
