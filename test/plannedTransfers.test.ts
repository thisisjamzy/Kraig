// Money to move between wallets: one move per pair of wallets per month
// (money planning brief, revision 4, 5.1). The sample month's figures are
// in test/moneyMonth; these cover the rules one at a time.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movesForMonth, type TransferItem, type TransferLine } from '../app/src/viewmodels/plans/plannedTransfers';

const salary: TransferLine = { itemId: 'salary', name: 'Salary', walletId: 'bank', received: 500_000 };
const shop: TransferLine = { itemId: 'shop', name: 'Shop', walletId: 'bank', received: 0 };
const item = (name: string, amount: number, walletId: string | null, due: Date | null, line = 'salary'): TransferItem => ({ itemId: name.toLowerCase(), name, fundingLineId: line, walletId, amount, due });
const free = () => ({ type: 'Cash' });
const run = (over: Partial<Parameters<typeof movesForMonth>[0]>) => movesForMonth({ month: '2026-12', lines: [salary, shop], items: [], recorded: [], wallet: free, ...over });

test('two items in one wallet: one move for the pair, summed, needed by the earliest due date', () => {
  const [m, ...rest] = run({ items: [item('Rent', 150_000, 'momo', new Date(2026, 11, 5)), item('Electricity', 20_000, 'momo', new Date(2026, 11, 3), 'shop')] });
  assert.equal(rest.length, 0);
  assert.equal(m.key, 'bank>momo');
  assert.equal(m.total, 170_000);
  assert.equal(m.toGo, 170_000);
  assert.deepEqual(m.needBy, new Date(2026, 11, 3));
  assert.equal(m.waiting, false);
});

test("an item paid from the line's own wallet needs no move; one with no wallet is left out", () => {
  assert.equal(run({ items: [item('Rent', 150_000, 'bank', null), item('Gift', 5_000, null, null)] }).length, 0);
});

test('a move recorded for the month covers it, soonest share first; forMonth wins over the date', () => {
  const items = [item('Rent', 150_000, 'momo', new Date(2026, 11, 5)), item('Water', 10_000, 'momo', new Date(2026, 11, 20))];
  const [m] = run({ items, recorded: [{ id: 't', fromAccountId: 'bank', toAccountId: 'momo', amount: 150_000, date: new Date(2026, 10, 30), forMonth: '2026-12', charges: 300 }] });
  assert.equal(m.moved, 150_000);
  assert.equal(m.toGo, 10_000);
  assert.deepEqual(m.needBy, new Date(2026, 11, 20));
  assert.equal(m.chargesPaid, 300);
  const [none] = run({ items, recorded: [{ id: 't', fromAccountId: 'bank', toAccountId: 'momo', amount: 150_000, date: new Date(2026, 10, 30) }] });
  assert.equal(none.moved, 0);
});

test('paid another way leaves the total and adds no charge', () => {
  const [m] = run({ items: [item('Rent', 150_000, 'momo', null), item('TV', 54_000, 'momo', null)], resolutions: [{ fromWalletId: 'bank', toWalletId: 'momo', month: '2026-12', how: 'from_wallet', amount: 54_000, itemIds: ['tv'] }] });
  assert.equal(m.total, 150_000);
  assert.equal(m.resolved, 54_000);
  assert.equal(m.toGo, 150_000);
});

test('a move waits while none of the income paying for it has arrived', () => {
  const [m] = run({ items: [item('Stock', 80_000, 'momo', null, 'shop')] });
  assert.equal(m.waiting, true);
});
