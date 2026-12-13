// Savings baskets offered as goals (money planning 4.1).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalOffer, isOffered } from '../app/src/viewmodels/goalOffer';

const basket = { id: 'rainy', name: 'Rainy Day', type: 'Savings', archived: false, targetAmount: 500_000, deadline: new Date(2027, 5, 30), defaultPaidFrom: 'account:afl' };

test('offered only with a target and a deadline, once', () => {
  assert.equal(isOffered(basket), true);
  assert.equal(isOffered({ ...basket, deadline: null }), false);
  assert.equal(isOffered({ ...basket, goalOfferDismissed: true }), false);
  assert.equal(isOffered({ ...basket, type: 'Expense' }), false);
});

test('items become monthly sources: income lines and loans, the rest listed', () => {
  const o = goalOffer(
    basket,
    [
      { id: 'a', name: 'Monthly top up', amount: 30_000, funding: [{ lineId: 'salary', amount: null }] },
      { id: 'b', name: 'From the loan', amount: 20_000, funding: [{ debtId: 'loan1', amount: 20_000 }] },
      { id: 'c', name: 'Split', amount: 10_000, funding: [{ lineId: 'salary', amount: 4_000 }, { lineId: 'shop', amount: null }] },
      { id: 'd', name: 'Loose change', amount: 5_000 },
    ],
    (id) => id === 'afl'
  );
  assert.equal(o.walletId, 'afl');
  assert.deepEqual(o.sources, [
    { type: 'income', incomeLineId: 'salary', amount: 34_000, mode: 'fixed' },
    { type: 'income', incomeLineId: 'shop', amount: 6_000, mode: 'fixed' },
    { type: 'loan', debtId: 'loan1', amount: 20_000, mode: 'fixed' },
  ]);
  assert.deepEqual(o.unfunded, ['Loose change']);
});

test('a basket paid from a wallet that is not a savings wallet asks for one', () => {
  assert.equal(goalOffer(basket, [], () => false).walletId, null);
});
