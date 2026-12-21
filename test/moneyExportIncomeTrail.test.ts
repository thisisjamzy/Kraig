// The Money file shows where the money came from and how it was spent
// (owner, 21 Dec 2026): Income use and Income trail, loans as sources,
// Linked by on Transactions, every debt on Debts with Shown under.
// Run: npx tsx --tsconfig app/tsconfig.json --test test/moneyExportIncomeTrail.test.ts

process.env.TZ = 'Africa/Douala';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase/firestore';
import type { FirestoreAccount, FirestoreBucket, FirestoreBucketLineItem, FirestoreCategory, FirestoreDebt, FirestoreTransaction, FirestoreTransfer } from '../app/src/shared/firestore/types';
import { buildMoneyExport } from '../app/src/shared/exchange/moneyExport';
import { localInstant } from '../app/src/shared/exchange/dateTime';

const TZ = 'Africa/Douala';
const at = (date: string, time = '09:00') => Timestamp.fromDate(localInstant(date, time, TZ));

function sample() {
  const accounts = [
    { id: 'momo', ref: 'WL-MOMO', name: 'MoMo', type: 'Mobile Money', currency: 'XAF', currentBalance: 0, archived: false },
    { id: 'cash', ref: 'WL-CASH', name: 'Cash', type: 'Cash', currency: 'XAF', currentBalance: 0, archived: false },
    { id: 'save', ref: 'WL-SAVE', name: 'Savings', type: 'Savings Account', currency: 'XAF', currentBalance: 0, archived: false },
  ] as unknown as FirestoreAccount[];
  const categories = [] as FirestoreCategory[];
  const buckets = [
    { id: 'inc', ref: 'BK-INC', name: 'Salary', type: 'Income', kind: 'Fixed', archived: false },
    { id: 'bills', ref: 'BK-BILLS', name: 'Bills', type: 'Expense', kind: 'Fixed', archived: false },
  ] as unknown as FirestoreBucket[];
  const monthly = { frequency: 'Monthly', interval: 1 };
  const items = [
    { id: 'salary', ref: 'BI-SAL', goalId: 'inc', name: 'Salary', amount: 300000, recurrence: monthly, activeFrom: '2026-01', rank: 0 },
    { id: 'rent', ref: 'BI-RENT', goalId: 'bills', name: 'Rent', amount: 150000, recurrence: monthly, activeFrom: '2026-01', rank: 0, funding: [{ lineId: 'salary', amount: null }] },
    { id: 'school', ref: 'BI-SCH', goalId: 'bills', name: 'School fees', amount: 80000, recurrence: monthly, activeFrom: '2026-01', rank: 1, funding: [{ debtId: 'loan', amount: null }] },
  ] as unknown as FirestoreBucketLineItem[];
  const tx = (id: string, date: string, type: string, amount: number, extra: Record<string, unknown>) => ({ id, ref: `TX-${id.toUpperCase()}`, date: at(date), occurredAt: at(date), type, amount, accountId: 'momo', description: '', ...extra });
  const transactions = [
    tx('pay', '2026-11-01', 'Income', 300000, { bucketItem: { bucketId: 'inc', itemId: 'salary' }, description: 'November salary' }),
    tx('lent', '2026-11-02', 'Income', 100000, { linkedDebtId: 'loan', description: 'Bank loan' }),
    // Recorded before income tracking: follows Rent's link.
    tx('rentpay', '2026-11-03', 'Expense', 150000, { bucketItem: { bucketId: 'bills', itemId: 'rent' } }),
    tx('fees', '2026-11-05', 'Expense', 80000, { bucketItem: { bucketId: 'bills', itemId: 'school' }, fundingLineId: 'debt:loan', fundingSource: 'item' }),
    tx('market', '2026-11-10', 'Expense', 4500, { accountId: 'cash', description: 'Market', fundingLineId: 'salary', fundingSource: 'user' }),
    tx('taxi', '2026-11-11', 'Expense', 2000, { accountId: 'cash', description: 'Taxi', fundingLineId: null, fundingSource: 'user' }),
  ] as unknown as FirestoreTransaction[];
  const transfers = [
    { id: 'tr', ref: 'TX-TR', date: at('2026-11-15'), occurredAt: at('2026-11-15'), amount: 20000, fromAccountId: 'momo', toAccountId: 'save', description: '', fundingLineId: 'salary', fundingSource: 'user' },
  ] as unknown as FirestoreTransfer[];
  const debts = [
    { id: 'loan', ref: 'DB-LOAN', name: 'Bank loan', direction: 'owe', principalAmount: 100000, totalRepaid: 0, currentBalance: 100000, status: 'active', accountId: 'momo', startDate: at('2026-11-02'), fundingMovedAt: at('2026-11-02'), notes: '', archivedAt: null },
    { id: 'old', ref: 'DB-OLD', name: 'Aunt', direction: 'owe', principalAmount: 50000, totalRepaid: 50000, currentBalance: 0, status: 'active', accountId: 'cash', startDate: at('2026-06-01'), paidOffAt: at('2026-10-20'), notes: '', archivedAt: null },
    { id: 'gone', ref: 'DB-GONE', name: 'Abel', direction: 'owed', principalAmount: 10000, totalRepaid: 0, currentBalance: 10000, status: 'active', accountId: null, startDate: at('2026-03-01'), notes: '', archivedAt: at('2026-09-01') },
  ] as unknown as FirestoreDebt[];
  return { accounts, categories, buckets, items, transactions, transfers, debts };
}

const months = {
  '2026-11': [
    { itemId: 'salary', type: 'Income', available: 300000, funding: [] },
    { itemId: 'rent', type: 'Expense', available: 150000, funding: [{ lineId: 'salary', amount: 150000 }] },
    { itemId: 'school', type: 'Expense', available: 80000, funding: [{ lineId: 'debt:loan', amount: 80000 }] },
  ],
};

function exportNov() {
  return buildMoneyExport({
    from: '2026-11', to: '2026-11', timeZone: TZ, currency: 'XAF', exportId: 'x', now: localInstant('2026-12-21', '12:00', TZ), appliesFrom: '2026-12',
    ...sample(), figures: new Map(), months,
  });
}
const sheet = (name: string) => exportNov().workbook.sheets.find((s) => s.def.name === name)!;

test('Income use: each income and loan, what came, what was planned, how it was spent, what is left', () => {
  const rows = sheet('Income use').rows;
  assert.equal(sheet('Income use').def.readOnly, true);
  const salary = rows.find((r) => r.source === 'Salary')!;
  assert.deepEqual(
    { id: salary.sourceId, type: salary.sourceType, expected: salary.expected, received: salary.received, planned: salary.planned, notPlanned: salary.notPlanned, spentPlanned: salary.spentPlanned, spentUnplanned: salary.spentUnplanned, movedOut: salary.movedOut, left: salary.left, paysFor: salary.paysFor },
    { id: 'BI-SAL', type: 'Income', expected: 300000, received: 300000, planned: 150000, notPlanned: 150000, spentPlanned: 150000, spentUnplanned: 4500, movedOut: 20000, left: 125500, paysFor: 'Rent 150,000' }
  );
  const loan = rows.find((r) => r.source === 'Bank loan (loan)')!;
  assert.deepEqual(
    { id: loan.sourceId, type: loan.sourceType, received: loan.received, planned: loan.planned, spentPlanned: loan.spentPlanned, left: loan.left, paysFor: loan.paysFor },
    { id: 'DB-LOAN', type: 'Loan', received: 100000, planned: 80000, spentPlanned: 80000, left: 20000, paysFor: 'School fees 80,000' }
  );
  assert.equal(rows.length, 2);
});

test('Income trail: every payment in and out in date order with what is left after each', () => {
  const rows = sheet('Income trail').rows;
  const salary = rows.filter((r) => r.source === 'Salary').map((r) => [r.date, r.moneyIn, r.moneyOut, r.leftAfter, r.what, r.plan, r.link, r.transactionId]);
  assert.deepEqual(salary, [
    ['01/11/2026', 300000, '', 300000, 'November salary', '', 'Received', 'TX-PAY'],
    ['03/11/2026', '', 150000, 150000, 'Rent', 'As planned', 'From the item plan', 'TX-RENTPAY'],
    ['10/11/2026', '', 4500, 145500, 'Market', 'Without a plan', 'Chosen', 'TX-MARKET'],
    ['15/11/2026', '', 20000, 125500, 'Moved to Savings', 'Without a plan', 'Chosen', 'TX-TR'],
  ]);
  const loan = rows.filter((r) => r.source === 'Bank loan (loan)').map((r) => [r.moneyIn, r.moneyOut, r.leftAfter, r.what, r.plan, r.link]);
  assert.deepEqual(loan, [
    [100000, '', 100000, 'Bank loan', '', 'Received'],
    ['', 80000, 20000, 'School fees', 'As planned', 'Planned payment'],
  ]);
  // Spending marked "not from a planned income" is in no income's trail.
  assert.ok(!rows.some((r) => r.transactionId === 'TX-TAXI'));
});

test('Transactions say which income or loan paid and how it was linked', () => {
  const rows = sheet('Transactions').rows;
  const by = (id: string) => rows.find((r) => r.id === id)!;
  assert.deepEqual([by('TX-FEES').paidFromLineId, by('TX-FEES').paidFromLine, by('TX-FEES').paidFromLink], ['DB-LOAN', 'Bank loan (loan)', 'Planned payment']);
  assert.deepEqual([by('TX-RENTPAY').paidFromLine, by('TX-RENTPAY').paidFromLink], ['Salary', 'From the item plan']);
  assert.deepEqual([by('TX-MARKET').paidFromLine, by('TX-MARKET').paidFromLink], ['Salary', 'Chosen']);
  assert.deepEqual([by('TX-TAXI').paidFromLine, by('TX-TAXI').paidFromLink], ['', 'Not from income']);
  assert.equal(by('TX-PAY').paidFromLink, '');
});

test('Basket items name a loan that pays for them', () => {
  const school = sheet('Basket items').rows.find((r) => r.id === 'BI-SCH')!;
  assert.deepEqual([school.paidFromLineId, school.paidFromLine, school.split], ['DB-LOAN', 'Bank loan (loan)', '']);
});

test('Debts lists paid off and archived debts, with where Dreda shows them', () => {
  const rows = sheet('Debts').rows;
  assert.deepEqual(rows.map((r) => [r.id, r.shownUnder, r.paidOff, r.wallet, r.started]), [
    ['DB-OLD', 'Paid off', '20/10/2026', 'Cash', '01/06/2026'],
    ['DB-LOAN', 'I owe', '', 'MoMo', '02/11/2026'],
    ['DB-GONE', 'Archived', '', '', '01/03/2026'],
  ]);
});
