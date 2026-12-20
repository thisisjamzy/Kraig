'use client';

// The money month, live (money planning brief, revision 4, section 2):
// the month budget plus income lines, savings goals, moves for the month
// and paid another way, through shared/budget/moneyMonthInput.ts and
// viewmodels/moneyMonth.ts. Every Budget page reads this one hook.

import { useMemo } from 'react';
import { query, where } from 'firebase/firestore';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFirestoreCollection, useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { debtsRef, incomeLinesRef, moveResolutionsRef, moveSettingsRef, savingsGoalsRef, transactionsRef, transfersRef } from '@/src/shared/firestore/refs';
import type { FirestoreDebt, FirestoreGoal, FirestoreIncomeLine, FirestoreMoveResolution, FirestoreMoveSettings, FirestoreTransaction, FirestoreTransfer } from '@/src/shared/firestore/types';
import { countsInFigures } from '@/src/shared/firestore/types';
import { toDisplay } from '@/src/shared/firestore/currency';
import { moneyMonthInput } from '@/src/shared/budget/moneyMonthInput';
import { moneyMonth } from '@/src/viewmodels/moneyMonth';
import { debtFundingKey } from '@/src/shared/budget/funding';

export function useMoneyMonth(month: string) {
  const data = useMonthBudget(month);
  const { user } = useFirebaseUser();
  const uid = user?.uid;

  const lines = useFirestoreCollection<FirestoreIncomeLine>(useMemo(() => (uid ? query(incomeLinesRef(uid)) : null), [uid]));
  const goals = useFirestoreCollection<FirestoreGoal>(useMemo(() => (uid ? query(savingsGoalsRef(uid)) : null), [uid]));
  const resolutions = useFirestoreCollection<FirestoreMoveResolution>(useMemo(() => (uid ? query(moveResolutionsRef(uid), where('month', '==', month)) : null), [uid, month]));
  // Income and moves made in another month for this one (forMonth).
  const earlyIncome = useFirestoreCollection<FirestoreTransaction>(useMemo(() => (uid ? query(transactionsRef(uid), where('forMonth', '==', month)) : null), [uid, month]));
  const earlyMoves = useFirestoreCollection<FirestoreTransfer>(useMemo(() => (uid ? query(transfersRef(uid), where('forMonth', '==', month)) : null), [uid, month]));
  const goalTransfers = useFirestoreCollection<FirestoreTransfer>(useMemo(() => (uid ? query(transfersRef(uid), where('goalId', '!=', null)) : null), [uid]));

  const moveSettings = useFirestoreDoc<FirestoreMoveSettings>(useMemo(() => (uid ? moveSettingsRef(uid) : null), [uid]));
  const ways = moveSettings.data?.ways;
  // Loans paying for items (3.3): a source of money to move, never income.
  const debts = useFirestoreCollection<FirestoreDebt>(useMemo(() => (uid ? query(debtsRef(uid), where('archivedAt', '==', null)) : null), [uid]));
  const loans = useMemo(
    () =>
      debts.data
        .filter((d) => (d.direction ?? 'owe') === 'owe' && ['active', 'planned'].includes(d.status ?? 'active'))
        .map((d) => ({ key: debtFundingKey(d.id), name: d.name, walletId: (d.status === 'planned' ? (d.expectedWalletId ?? d.accountId) : d.accountId) ?? null, received: d.status !== 'planned' ? toDisplay(data.ctx, d.principalAmount, d.currency) : 0, expected: d.status === 'planned' ? toDisplay(data.ctx, d.expectedAmount ?? 0, d.currency) : 0, expectedOn: d.expectedDate?.toDate() ?? null })),
    [debts.data, data.ctx]
  );

  const loading = data.loading || lines.loading || goals.loading || resolutions.loading || earlyIncome.loading || earlyMoves.loading || goalTransfers.loading || debts.loading;

  const input = useMemo(() => {
    const basketWallet = new Map(data.buckets.map((b) => [b.id, b.defaultPaidFrom?.startsWith('account:') ? b.defaultPaidFrom.slice(8) : null]));
    const built = moneyMonthInput({
      month,
      today: new Date(),
      ctx: data.ctx,
      items: data.budget.items,
      basketWallet,
      incomeLines: lines.data,
      transactions: [...data.transactionsById.values(), ...earlyIncome.data.filter(countsInFigures)],
      transfers: [...data.transfersById.values(), ...earlyMoves.data],
      goalTransfers: goalTransfers.data,
      goals: goals.data,
      resolutions: resolutions.data,
      accounts: data.accounts,
      debts: debts.data,
      repaymentItems: data.repaymentItems,
    });
    const { spent, saved, withdrawn, unplannedSpent, actualTransferFees } = data.budget.flows;
    const withLoans = { ...built, loans, actuals: { spent, saved, withdrawn, unplannedSpent, fees: actualTransferFees } };
    return ways ? { ...withLoans, preferFor: (from: string, to: string) => ways[`${from}>${to}`] ?? 'cheapest' } : withLoans;
  }, [month, data, lines.data, goals.data, resolutions.data, earlyIncome.data, earlyMoves.data, goalTransfers.data, ways, loans, debts.data]);

  const result = useMemo(() => moneyMonth(input), [input]);

  const walletName = useMemo(() => {
    const names = new Map(data.accounts.map((a) => [a.id, a.name]));
    return (id: string) => names.get(id) ?? 'A wallet';
  }, [data.accounts]);
  const walletType = useMemo(() => {
    const types = new Map(data.accounts.map((a) => [a.id, a.type]));
    return (id: string) => types.get(id) ?? null;
  }, [data.accounts]);

  // The month budget, every basket and every item (brief 19 Dec 2026): a basket page shows them all, whatever the month.
  return { input, month: result, walletName, walletType, accounts: data.accounts, ways: ways ?? {}, currency: data.ctx.display, ctx: data.ctx, loading, budget: data.budget, buckets: data.buckets, itemsByBucket: data.itemsByBucket, incomeLines: lines.data };
}
