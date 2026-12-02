// Planned transfers between wallets (brief "funding and planned debt", 2.2):
// app/src/viewmodels/plans/plannedTransfers.ts.
// Run: npx tsx --tsconfig app/tsconfig.json --test test/plannedTransfers.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plannedTransfers, transferPurpose, type TransferItem, type TransferLine } from '../app/src/viewmodels/plans/plannedTransfers';

const salary: TransferLine = { itemId: 'salary', name: 'Salary', walletId: 'bank', due: new Date(2026, 11, 25), received: 600_000, receivedAt: new Date(2026, 11, 25) };
const item = (id: string, amount: number, walletId: string | null, due: Date | null, fundingLineId: string | null = 'salary'): TransferItem => ({ itemId: id, name: id, bucketName: 'Bills', fundingLineId, walletId, amount, due });
const noFee = () => 0;

test('two items in one wallet from one line: one transfer, summed, needed by the earliest due date', () => {
  const r = plannedTransfers({
    lines: [salary],
    items: [item('Rent', 150_000, 'momo', new Date(2026, 11, 28)), item('Electricity', 60_000, 'momo', new Date(2026, 11, 27))],
    recorded: [],
    feeOf: noFee,
  });
  assert.equal(r.transfers.length, 1);
  const t = r.transfers[0];
  assert.equal(t.fromWalletId, 'bank');
  assert.equal(t.toWalletId, 'momo');
  assert.equal(t.amount, 210_000);
  assert.deepEqual(t.needBy, new Date(2026, 11, 27));
  assert.equal(transferPurpose(t), 'For Rent and Electricity, from Salary');
});

test('an item already paid from the line\'s wallet needs no transfer', () => {
  const r = plannedTransfers({ lines: [salary], items: [item('Rent', 150_000, 'bank', null)], recorded: [], feeOf: noFee });
  assert.equal(r.transfers.length, 0);
});

test('a recorded transfer covers part of the need; one linked to the line counts first', () => {
  const r = plannedTransfers({
    lines: [salary],
    items: [item('Rent', 150_000, 'momo', null)],
    recorded: [
      { id: 't1', fromAccountId: 'bank', toAccountId: 'momo', amount: 100_000, date: new Date(2026, 11, 26), fundingLineId: 'salary' },
      // Before the income arrived and not linked: it does not count.
      { id: 't0', fromAccountId: 'bank', toAccountId: 'momo', amount: 50_000, date: new Date(2026, 11, 2) },
    ],
    feeOf: noFee,
  });
  assert.equal(r.transfers[0].amount, 50_000);
  assert.equal(r.transfers[0].recorded, 100_000);
  const done = plannedTransfers({
    lines: [salary],
    items: [item('Rent', 150_000, 'momo', null)],
    recorded: [{ id: 't1', fromAccountId: 'bank', toAccountId: 'momo', amount: 150_000, date: new Date(2026, 11, 26) }],
    feeOf: noFee,
  });
  assert.equal(done.transfers.length, 0, 'fully covered: the row goes');
});

test('the fee comes from the sending wallet\'s schedule, on top of the amount', () => {
  const r = plannedTransfers({ lines: [salary], items: [item('Rent', 150_000, 'momo', null)], recorded: [], feeOf: (from, amount) => (from === 'bank' ? Math.round(amount * 0.01) : 0) });
  assert.equal(r.transfers[0].amount, 150_000);
  assert.equal(r.transfers[0].fee, 1_500);
});

test('a line with no wallet, or an item with none, is skipped and counted', () => {
  const r = plannedTransfers({
    lines: [{ ...salary, walletId: null }, { itemId: 'gift', name: 'Gift', walletId: 'cash', due: null, received: 0, receivedAt: null }],
    items: [item('Rent', 150_000, 'momo', null), item('Party', 20_000, null, null, 'gift')],
    recorded: [],
    feeOf: noFee,
  });
  assert.equal(r.transfers.length, 0);
  assert.equal(r.skipped, 2);
  assert.deepEqual(r.skippedItems, ['Rent', 'Party']);
});

test('before the funding income arrives the transfer is waiting, with its expected date', () => {
  const r = plannedTransfers({ lines: [{ ...salary, received: 0, receivedAt: null }], items: [item('Rent', 150_000, 'momo', null)], recorded: [], feeOf: noFee });
  assert.equal(r.transfers[0].waiting, true);
  assert.deepEqual(r.transfers[0].expectedDate, salary.due);
});
