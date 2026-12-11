import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basketDefaultFields, basketDefaultKey, debtFundingKey, debtLineKey, fundingPatch, isDebtKey, storedFundingIn, toStoredFunding } from '../app/src/shared/budget/funding';
import { fundingSource, debtSourceInfo } from '../app/src/logic/funding';
import { incomeLedger } from '../app/src/viewmodels/plans/incomeLedger';

test('test 5: a loan funds items as { debtId } and is never an income line', () => {
  const item = { funding: [{ debtId: 'loan1', amount: 200_000 }, { lineId: 'salary', amount: 50_000 }] as never };
  const read = storedFundingIn(item, '2026-12');
  assert.deepEqual(read, [
    { lineId: 'debt:loan1', amount: 200_000 },
    { lineId: 'salary', amount: 50_000 },
  ]);
  assert.equal(isDebtKey(read[0].lineId), true);
  // Saved back, the loan entry is { debtId } again.
  assert.deepEqual(toStoredFunding(read), [
    { debtId: 'loan1', amount: 200_000 },
    { lineId: 'salary', amount: 50_000 },
  ]);
  assert.deepEqual(fundingPatch('2026-12', read, 'month', false).set.funding, [
    { debtId: 'loan1', amount: 200_000 },
    { lineId: 'salary', amount: 50_000 },
  ]);
});

test('fundingSource tells loans from income, with the wallet and arrival', () => {
  const ctx = {
    incomeLine: (id: string) => (id === 'salary' ? { walletId: 'sgc', received: 600_000, receivedAt: new Date(2026, 10, 28) } : null),
    debt: (id: string) => (id === 'loan1' ? debtSourceInfo({ status: 'active', accountId: 'uba', startDate: { toDate: () => new Date(2026, 11, 2) } }) : null),
  };
  assert.deepEqual(fundingSource({ lineId: debtFundingKey('loan1') }, ctx), { kind: 'debt', id: 'loan1', walletId: 'uba', arrived: true, arrivedOn: new Date(2026, 11, 2) });
  assert.equal(fundingSource({ lineId: 'salary' }, ctx)?.kind, 'income');
  assert.equal(fundingSource({ lineId: 'gone' }, ctx), null);
  assert.equal(debtSourceInfo({ status: 'planned', expectedWalletId: 'mtn' }).arrivedOn, null);
});

test('a debt keeps its old line until its funding moves', () => {
  assert.equal(debtLineKey({ id: 'd1', incomeLineId: 'old-line' }), 'old-line');
  assert.equal(debtLineKey({ id: 'd1', incomeLineId: 'old-line', fundingMovedAt: {} }), 'debt:d1');
  assert.equal(debtLineKey({ id: 'd1' }), 'debt:d1');
});

test('the income ledger skips a loan share', () => {
  const ledger = incomeLedger(
    '2026-12',
    [{ lineId: 'salary', name: 'Salary', expected: 600_000, expectedDate: null, expectedWallet: 'sgc' }],
    [{ itemId: 'rent', bucketId: 'home', name: 'Rent', planned: 250_000, funding: [{ lineId: 'debt:loan1', amount: 200_000 }, { lineId: 'salary', amount: 50_000 }], due: null }],
    [],
    [{ id: 'sgc', name: 'SGC' }] as never,
    { today: new Date(2026, 11, 9) }
  );
  const json = JSON.stringify(ledger);
  assert.equal(json.includes('debt:loan1'), false);
});

test('nothing saved to Firestore carries a debt: key', () => {
  assert.deepEqual(basketDefaultFields('debt:loan1'), { defaultLineId: null, defaultDebtId: 'loan1' });
  assert.deepEqual(basketDefaultFields('salary'), { defaultLineId: 'salary', defaultDebtId: null });
  assert.equal(basketDefaultKey({ defaultDebtId: 'loan1', defaultLineId: null }), 'debt:loan1');
  assert.equal(basketDefaultKey({ defaultLineId: null, fundingLineId: 'old' }), 'old');
  for (const scope of ['month', 'future'] as const) {
    const json = JSON.stringify(fundingPatch('2026-12', [{ lineId: 'debt:loan1', amount: null }], scope, true, { amount: 5 }));
    assert.equal(json.includes('debt:'), false, scope);
    assert.equal(json.includes('"debtId":"loan1"'), true, scope);
  }
});
