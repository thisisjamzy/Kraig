// Income links (brief "income links", 7 Dec 2026): items linked to income
// lines (app/src/shared/budget/funding.ts), the month budget's remainder
// items, suggestFunding and incomeLedger (app/src/viewmodels/plans).
// Run: npx tsx --tsconfig app/tsconfig.json --test test/incomeLinks.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthBudget, type MonthBudgetInput } from '../app/src/shared/budget/monthBudget';
import { fundingFor, fundingPatch, fundingView, percentToAmount, remainderAmount, storedFundingIn, typeSplit, unlinkedPart, withLine } from '../app/src/shared/budget/funding';
import { suggestFunding, lineForPayment, takesFromText } from '../app/src/viewmodels/plans/suggestFunding';
import { incomeLedger, ledgerShares, type LedgerTransaction } from '../app/src/viewmodels/plans/incomeLedger';
import { planDebtPurpose, linkedItemsOf } from '../app/src/viewmodels/plannedDebt';

const ts = (iso: string) => ({ toDate: () => new Date(`${iso}T00:00:00`) }) as never;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

// fundingFor --------------------------------------------------------------

test('fundingFor: a whole-item link takes the month plan', () => {
  const rent = { amount: 150_000, dueDate: null, funding: [{ lineId: 'salary', amount: null }] };
  assert.deepEqual(fundingFor(rent, '2026-12'), [{ lineId: 'salary', amount: 150_000 }]);
});

test('fundingFor: a split with amounts', () => {
  const rent = { amount: 150_000, dueDate: null, funding: [{ lineId: 'salary', amount: 100_000 }, { lineId: 'loan', amount: 50_000 }] };
  assert.deepEqual(fundingFor(rent, '2026-12'), [
    { lineId: 'salary', amount: 100_000 },
    { lineId: 'loan', amount: 50_000 },
  ]);
  // A null entry takes what the others leave.
  const mixed = { amount: 150_000, dueDate: null, funding: [{ lineId: 'salary', amount: null }, { lineId: 'loan', amount: 50_000 }] };
  assert.deepEqual(fundingFor(mixed, '2026-12'), [
    { lineId: 'salary', amount: 100_000 },
    { lineId: 'loan', amount: 50_000 },
  ]);
});

test('fundingFor: a split that falls short leaves the gap not linked', () => {
  const rent = { amount: 150_000, dueDate: null, funding: [{ lineId: 'salary', amount: 100_000 }, { lineId: 'loan', amount: 20_000 }] };
  const shares = fundingFor(rent, '2026-12');
  assert.equal(unlinkedPart(shares, 150_000), 30_000);
});

test('fundingFor: a link changed from next month onwards leaves this month alone', () => {
  const rent: Record<string, unknown> = { amount: 150_000, dueDate: null, funding: [{ lineId: 'salary', amount: null }] };
  const patch = fundingPatch('2027-01', [{ lineId: 'loan', amount: null }], 'future', true);
  assert.deepEqual(patch.remove, ['fundingOverrides.2027-01']);
  rent.changesFrom = { '2027-01': patch.set['changesFrom.2027-01'] };
  assert.equal(fundingFor(rent as never, '2026-12')[0].lineId, 'salary');
  assert.equal(fundingFor(rent as never, '2027-01')[0].lineId, 'loan');
  assert.equal(fundingFor(rent as never, '2027-05')[0].lineId, 'loan');
  // Just one month: an override, the months around it keep their link.
  const just = fundingPatch('2027-02', [], 'month', true);
  rent.fundingOverrides = { '2027-02': just.set['fundingOverrides.2027-02'] };
  assert.deepEqual(fundingFor(rent as never, '2027-02'), [], 'not linked, that month only');
  assert.equal(fundingFor(rent as never, '2027-03')[0].lineId, 'loan');
});

test('older links still count, and an Income item is never linked', () => {
  assert.deepEqual(storedFundingIn({ fundingLineId: 'side' }, '2026-12', { fundingLineId: 'salary' }), [{ lineId: 'side', amount: null }]);
  assert.deepEqual(storedFundingIn({}, '2026-12', { fundingLineId: 'salary' }), [{ lineId: 'salary', amount: null }]);
  assert.deepEqual(storedFundingIn({}, '2026-12', { defaultLineId: 'salary' }), [], 'a basket default only starts new items linked');
  assert.deepEqual(storedFundingIn({ funding: [] }, '2026-12', { fundingLineId: 'salary' }), [], 'not linked on purpose beats the old basket link');
  assert.deepEqual(storedFundingIn({ funding: [{ lineId: 'x', amount: null }] }, '2026-12', { type: 'Income' }), []);
});

test('Add uses: Move here replaces the link, Split adds this line with an amount', () => {
  const now = [{ lineId: 'salary', amount: null }];
  assert.deepEqual(withLine(now, 'loan', 'move'), [{ lineId: 'loan', amount: null }]);
  assert.deepEqual(withLine(now, 'loan', 'split', 50_000), [{ lineId: 'salary', amount: null }, { lineId: 'loan', amount: 50_000 }]);
  assert.deepEqual(withLine([], 'loan', 'link'), [{ lineId: 'loan', amount: null }]);
});

// Remainder ---------------------------------------------------------------

const item = (id: string, goalId: string, amount: number, extra: Record<string, unknown> = {}) => ({
  id,
  goalId,
  name: id,
  amount,
  categoryId: goalId === 'pay' ? 'salary' : goalId === 'save' ? 'saving' : 'bills',
  dueDate: ts('2026-01-05'),
  recurrence: { frequency: 'Monthly' as const, interval: 1 },
  completed: false,
  charges: null,
  ...extra,
});

function month(salary: number, linked: number) {
  const link = [{ lineId: 'Salary', amount: null }];
  const input: MonthBudgetInput = {
    month: '2026-12',
    buckets: [
      { id: 'pay', name: 'Income', currency: 'XAF', type: 'Income', kind: 'Fixed' },
      { id: 'home', name: 'Home', currency: 'XAF', type: 'Expense', kind: 'Fixed' },
      { id: 'save', name: 'Savings', currency: 'XAF', type: 'Savings', kind: 'Fixed' },
    ],
    itemsByBucket: {
      pay: [item('Salary', 'pay', salary, { remainderItemId: 'Rainy day' })],
      home: [item('Rent', 'home', linked, { funding: link }), item('Power', 'home', 20_000)],
      save: [item('Rainy day', 'save', 5_000, { funding: link })],
    },
    transactions: [],
    transfers: [],
    allocations: [],
    accountCurrency: new Map(),
    categories: new Map([
      ['salary', { name: 'Salary', transactionType: 'Income' }],
      ['bills', { name: 'Bills', transactionType: 'Expense' }],
      ['saving', { name: 'Savings', transactionType: 'Savings' }],
    ]),
    baseCurrency: 'XAF',
    toDisplay: (n) => n,
  };
  return buildMonthBudget(input);
}

test('remainder: a line of 200,000 with 150,000 linked gives its remainder item 50,000', () => {
  const budget = month(200_000, 150_000);
  const rainy = budget.itemsByKey.get('Rainy day@2026-12')!;
  assert.equal(rainy.planned, 50_000);
  assert.equal(rainy.remainderOf, 'Salary');
  const view = fundingView(budget);
  const salary = view.rows.find((r) => r.lineId === 'Salary')!;
  assert.equal(salary.assigned, 200_000);
  assert.equal(salary.uses.at(-1)!.remainder, true, 'the remainder item comes last');
  assert.equal(view.unfunded, 20_000, 'Power is not linked');
  assert.deepEqual(view.unfundedItems.map((i) => i.itemId), ['Power']);
  assert.deepEqual(
    typeSplit(salary).map((t) => [t.label, t.amount, t.percent]),
    [
      ['Expenses', 150_000, 75],
      ['Savings', 50_000, 25],
      ['Transfers', 0, 0],
      ['Not yet planned', 0, 0],
    ]
  );
  assert.equal(remainderAmount(200_000, 150_000), 50_000);
});

test('remainder: over-planned gives 0', () => {
  const budget = month(200_000, 240_000);
  assert.equal(budget.itemsByKey.get('Rainy day@2026-12')!.planned, 0);
  const salary = fundingView(budget).rows.find((r) => r.lineId === 'Salary')!;
  assert.equal(salary.over, true);
});

// Percentage entry --------------------------------------------------------

test('percentage entry: 5% of a 200,000 line saves 10,000 and stays 10,000 after the line changes', () => {
  const typed = percentToAmount('5%', 200_000)!;
  assert.equal(typed.amount, 10_000);
  assert.equal(typed.note, '5% of 200,000 = 10,000');
  assert.equal(percentToAmount('10000', 200_000), null, 'a plain amount is not a percentage');
  // Only the amount is stored: the line going to 220,000 does not move it.
  const school = { amount: 30_000, dueDate: null, funding: [{ lineId: 'salary', amount: typed.amount }, { lineId: 'loan', amount: null }] };
  assert.equal(fundingFor(school, '2026-12').find((s) => s.lineId === 'salary')!.amount, 10_000);
});

// suggestFunding ----------------------------------------------------------

const d = (day: number, m = 12) => new Date(2026, m - 1, day);

test('suggestFunding: a wallet with one income that still has money not yet planned', () => {
  const s = suggestFunding('bank', d(20), [{ lineId: 'salary', name: 'Salary', receipts: [{ walletId: 'bank', amount: 200_000, date: d(5) }], planned: 150_000 }]);
  assert.deepEqual(s, { lineId: 'salary', why: 'unplanned_money' });
});

test('suggestFunding: two incomes, one fully planned, suggests the other', () => {
  const lines = [
    { lineId: 'salary', name: 'Salary', receipts: [{ walletId: 'bank', amount: 200_000, date: d(10) }], planned: 200_000 },
    { lineId: 'bonus', name: 'Bonus', receipts: [{ walletId: 'bank', amount: 50_000, date: d(3) }], planned: 10_000 },
  ];
  assert.equal(suggestFunding('bank', d(20), lines)!.lineId, 'bonus');
  // Once the bonus's spare money has been used, the most recent wins.
  assert.deepEqual(suggestFunding('bank', d(20), lines, { bonus: 40_000 }), { lineId: 'salary', why: 'most_recent' });
});

test('suggestFunding: no income this month falls back to the most recent', () => {
  const lines = [
    { lineId: 'salary', name: 'Salary', receipts: [{ walletId: 'bank', amount: 200_000, date: d(25, 11) }], planned: 0 },
    { lineId: 'old', name: 'Old', receipts: [{ walletId: 'bank', amount: 10_000, date: d(2, 10) }], planned: 0 },
  ];
  assert.deepEqual(suggestFunding('bank', d(3), lines), { lineId: 'salary', why: 'most_recent' });
});

test('suggestFunding: no income at all suggests none', () => {
  assert.equal(suggestFunding('bank', d(3), []), null);
  assert.equal(suggestFunding('cash', d(3), [{ lineId: 'salary', name: 'Salary', receipts: [{ walletId: 'bank', amount: 1, date: d(1) }], planned: 0 }]), null);
  assert.equal(suggestFunding(null, d(3), []), null);
});

test('a split item\'s payment goes to the line with the most still unspent; the explanation names the use', () => {
  assert.equal(lineForPayment([{ lineId: 'salary', amount: 100_000 }, { lineId: 'loan', amount: 50_000 }], { salary: 80_000 }), 'loan');
  assert.equal(takesFromText(30_000, 'Salary', 0, [{ name: 'Rent', unspent: 150_000 }, { name: 'Power', unspent: 10_000 }], fmt), "Takes 30,000 from Salary's money for Rent.");
  assert.equal(takesFromText(30_000, 'Salary', 50_000, [], fmt), "Takes 30,000 from Salary's money not yet planned.");
});

// incomeLedger ------------------------------------------------------------

const wallets = [
  { id: 'bank', name: 'Bank' },
  { id: 'momo', name: 'MTN MoMo' },
];

test('incomeLedger: Salary short, an unplanned spend suggested to it, and Rent short because of it', () => {
  const lines = [{ lineId: 'salary', name: 'Salary', expected: 200_000, expectedDate: d(1), expectedWallet: 'bank' }];
  const items = [
    { itemId: 'power', bucketId: 'home', name: 'Electricity', planned: 20_000, funding: [{ lineId: 'salary', amount: 20_000 }], due: d(5) },
    { itemId: 'rent', bucketId: 'home', name: 'Rent', planned: 150_000, funding: [{ lineId: 'salary', amount: 150_000 }], due: d(28) },
  ];
  const tx: LedgerTransaction[] = [
    { id: 'pay', date: d(1), amount: 180_000, kind: 'income', accountId: 'bank', itemId: 'salary' },
    { id: 'phone', date: d(10), amount: 30_000, kind: 'spend', accountId: 'bank', fundingLineId: 'salary', fundingSource: 'suggested', description: 'Phone repair' },
  ];
  const ledger = incomeLedger('2026-12', lines, items, tx, wallets, { today: d(12), fmt });
  const salary = ledger.lines[0];
  assert.equal(salary.received, 180_000);
  assert.equal(salary.left, 150_000);
  assert.deepEqual(salary.unplannedUses, [{ transactionId: 'phone', amount: 30_000, source: 'suggested', description: 'Phone repair' }]);
  const kinds = salary.deviations.map((v) => v.kind).sort();
  assert.deepEqual(kinds, ['income_amount', 'short', 'unplanned_spend']);
  const by = (k: string) => salary.deviations.find((v) => v.kind === k)!;
  assert.equal(by('income_amount').text, 'Salary came in at 180,000, 20,000 less than planned.');
  assert.equal(by('unplanned_spend').text, "30,000 on phone repair took Salary's money for Rent.");
  assert.deepEqual(by('unplanned_spend').transactionIds, ['phone']);
  assert.equal(by('short').text, "Rent is short by 20,000 because Salary's money went elsewhere.");
  assert.deepEqual(by('short').itemIds, ['rent']);
  assert.deepEqual(by('short').transactionIds, ['phone']);
  assert.deepEqual(ledgerShares(salary).percent, { planned: 0, unplanned: 17, movedOut: 0, left: 83 });
});

test('incomeLedger: wallet, date, missing, another income, over the linked amount, transfers, left over', () => {
  const lines = [
    { lineId: 'salary', name: 'Salary', expected: 200_000, expectedDate: d(1), expectedWallet: 'momo' },
    { lineId: 'client', name: 'Client payment', expected: 80_000, expectedDate: d(15), expectedWallet: 'bank' },
    { lineId: 'loan', name: 'Loan', expected: 100_000, expectedDate: d(2), expectedWallet: 'bank' },
  ];
  const items = [
    { itemId: 'power', bucketId: 'home', name: 'Electricity', planned: 10_000, funding: [{ lineId: 'salary', amount: 10_000 }], due: d(5) },
    { itemId: 'rent', bucketId: 'home', name: 'Rent', planned: 150_000, funding: [{ lineId: 'salary', amount: 150_000 }], due: d(6) },
    { itemId: 'tools', bucketId: 'work', name: 'Tools', planned: 50_000, funding: [{ lineId: 'client', amount: 50_000 }], due: d(20) },
    { itemId: 'car', bucketId: 'car', name: 'Car', planned: 90_000, funding: [{ lineId: 'loan', amount: 90_000 }], due: d(3) },
  ];
  const tx: LedgerTransaction[] = [
    { id: 'pay', date: d(5), amount: 200_000, kind: 'income', accountId: 'bank', itemId: 'salary' },
    { id: 'lent', date: d(2), amount: 100_000, kind: 'income', accountId: 'bank', itemId: 'loan' },
    { id: 'e1', date: d(6), amount: 12_000, kind: 'spend', accountId: 'bank', itemId: 'power', fundingLineId: 'salary', fundingSource: 'item' },
    { id: 'r1', date: d(6), amount: 150_000, kind: 'spend', accountId: 'bank', itemId: 'rent', fundingLineId: 'loan', fundingSource: 'user' },
    { id: 'mv', date: d(8), amount: 50_000, kind: 'transfer_out', accountId: 'bank', toAccountId: 'savings', fundingLineId: 'salary', fundingSource: 'user' },
  ];
  const ledger = incomeLedger('2026-12', lines, items, tx, [...wallets, { id: 'savings', name: 'Savings' }], { today: d(3, 1 + 12), fmt });
  const texts = ledger.deviations.map((v) => v.text);
  assert.ok(texts.includes('Salary came into Bank, not MTN MoMo as planned.'));
  assert.ok(texts.includes('Salary came in 4 days late.'));
  assert.ok(texts.includes('Client payment expected 15 Dec has not come in.'));
  assert.ok(texts.includes('Rent was paid from Loan, not Salary.'));
  assert.ok(texts.includes('Electricity took 12,000 of Salary, 2,000 more than planned.'));
  assert.ok(texts.includes("50,000 moved from Bank to Savings, not in any income's plan."));
  assert.ok(!texts.some((t) => t.startsWith('Rent is short')), 'Rent was paid, from the loan');
  assert.ok(texts.includes("Car is short by 90,000 because Loan's money went elsewhere."));
  assert.equal(ledger.lines.find((l) => l.lineId === 'salary')!.movedOut, 50_000);
});

test('incomeLedger: a month before the feature raises no deviations', () => {
  // Nothing linked, and transactions recorded before income tracking (no field at all).
  const lines = [{ lineId: 'salary', name: 'Salary', expected: 200_000, expectedDate: d(1, 10), expectedWallet: 'momo' }];
  const items = [{ itemId: 'rent', bucketId: 'home', name: 'Rent', planned: 150_000, funding: [], due: d(5, 10) }];
  const tx: LedgerTransaction[] = [
    { id: 'pay', date: d(4, 10), amount: 180_000, kind: 'income', accountId: 'bank', itemId: 'salary' },
    { id: 'r', date: d(5, 10), amount: 150_000, kind: 'spend', accountId: 'bank', itemId: 'rent' },
    { id: 'x', date: d(9, 10), amount: 30_000, kind: 'spend', accountId: 'bank' },
  ];
  const ledger = incomeLedger('2026-10', lines, items, tx, wallets, { today: d(7), fmt });
  assert.deepEqual(ledger.deviations, []);
  assert.equal(ledger.notFromIncome[0].beforeTracking, 180_000);
  assert.equal(ledger.notFromIncome[0].amount, 0);
});

// Planned debt ------------------------------------------------------------

test('a planned debt linked to two items in two existing baskets: no basket created, and "It came in partly" lists both', () => {
  const plan = planDebtPurpose({ kind: 'link', items: [{ bucketId: 'home', itemId: 'rent' }, { bucketId: 'school', itemId: 'fees' }] });
  assert.equal(plan.createBasket, false);
  assert.deepEqual(plan.links, [{ bucketId: 'home', itemId: 'rent' }, { bucketId: 'school', itemId: 'fees' }]);
  assert.equal(planDebtPurpose({ kind: 'later' }).createBasket, false);
  assert.equal(planDebtPurpose({ kind: 'create' }).createBasket, true);
  const budgetItems = [
    { itemId: 'rent', bucketId: 'home', bucketName: 'Home', name: 'Rent', type: 'Expense', planned: 200_000, funding: [{ lineId: 'loan', amount: 200_000 }], due: d(5), recurring: true, necessity: 'MustHave', priority: 'High' },
    { itemId: 'fees', bucketId: 'school', bucketName: 'School', name: 'School fees', type: 'Expense', planned: 150_000, funding: [{ lineId: 'loan', amount: 150_000 }], due: d(8), recurring: false, necessity: 'MustHave', priority: 'High' },
    { itemId: 'food', bucketId: 'home', bucketName: 'Home', name: 'Food', type: 'Expense', planned: 60_000, funding: [{ lineId: 'salary', amount: 60_000 }], due: null, recurring: true, necessity: 'MustHave', priority: 'High' },
  ];
  const linked = linkedItemsOf('loan', budgetItems as never);
  assert.deepEqual(linked.map((i) => [i.bucketName, i.name, i.amount]), [
    ['Home', 'Rent', 200_000],
    ['School', 'School fees', 150_000],
  ]);
});

// Link items helper ------------------------------------------------------

test('Link items helper: one recurring income per wallet is proposed; several let the user choose; nothing linked twice', async () => {
  const { linkHelperGroups } = await import('../app/src/viewmodels/plans/linkHelper');
  const it = (itemId: string, accountId: string | null, linked = false) => ({ bucketId: 'b', bucketName: 'Home', itemId, name: itemId, planned: 1, accountId, linked, recurring: true });
  const { groups, noWallet, noIncome } = linkHelperGroups(
    [it('rent', 'bank'), it('power', 'bank', true), it('food', 'momo'), it('car', 'cash'), it('gift', null)],
    [
      { lineId: 'salary', name: 'Salary', accountId: 'bank', recurring: true },
      { lineId: 'side', name: 'Side', accountId: 'momo', recurring: true },
      { lineId: 'fees', name: 'Fees', accountId: 'momo', recurring: true },
      { lineId: 'bonus', name: 'Bonus', accountId: 'cash', recurring: false },
    ]
  );
  assert.deepEqual(groups.map((g) => [g.walletId, g.proposed, g.items.map((i) => i.itemId)]), [
    ['bank', 'salary', ['rent']],
    ['momo', null, ['food']],
  ]);
  assert.equal(noWallet, 1);
  assert.equal(noIncome, 1, 'a one-off bonus is not proposed');
});

test('an item can never take more from an income than it has left unplanned', async () => {
  const { fundingOverLine, lineRoom } = await import('../app/src/shared/budget/funding');
  const lines = [
    { lineId: 'salary', name: 'Salary', free: 20_000, active: true },
    { lineId: 'bonus', name: 'Bonus', free: 50_000, active: false },
  ];
  assert.equal(fundingOverLine([{ lineId: 'salary', amount: null }], 20_000, lines), null);
  assert.deepEqual(fundingOverLine([{ lineId: 'salary', amount: null }], 30_000, lines), { lineId: 'salary', name: 'Salary', room: 20_000, asked: 30_000 });
  // Already linked: its own share is part of what is planned, so it counts as room.
  assert.equal(fundingOverLine([{ lineId: 'salary', amount: null }], 30_000, lines, [{ lineId: 'salary', amount: 25_000 }]), null);
  assert.equal(fundingOverLine([{ lineId: 'bonus', amount: null }], 1, lines)?.room, 0, 'a line with nothing this month has no room');
  assert.equal(lineRoom(-5_000, 0), 0, 'an over-planned line has none left');
});
