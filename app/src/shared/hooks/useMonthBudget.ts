'use client';

// Everything src/shared/budget/monthBudget.ts's buildMonthBudget needs for
// one month, fetched live — shared by the Budget screen, the bucket item
// month sheet, and Add Transaction's item picker so all three read the
// exact same figures (PRD-BUDGETS-V2.md section 5).
//
// The month's transactions are the ones dated in it (`month == M`), linked
// or not: a payment always counts in the month of its date (brief 2 Dec
// 2026), so nothing dated in another month can count here. Transfers have
// no stored `month`, hence the date range.

import { useMemo } from 'react';
import { query, where, limit, Timestamp } from 'firebase/firestore';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { allocationsRef, bucketsRef, debtsRef, incomeLinesRef, overspendJustificationsRef, transactionsRef, transfersRef } from '@/src/shared/firestore/refs';
import { incomeLineView } from '@/src/shared/firestore/incomeLines';
import { plansIn } from '@/src/viewmodels/incomeLines';
import { withIncomeLines } from '@/src/shared/budget/incomeLineItems';
import { useAccounts, useCategories, useCurrencyContext } from '@/src/shared/firestore/queries';
import { toDisplay } from '@/src/shared/firestore/currency';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useBucketLineItemsByBucket } from '@/src/shared/hooks/useBucketLineItemsByBucket';
import { buildMonthBudget, monthKeyOf, setAsideHistory } from '@/src/shared/budget/monthBudget';
import { monthTotals } from '@/src/shared/budget/monthTotals';
import { withoutClosedDebtLines, withScheduledLineLinks } from '@/src/shared/budget/repaymentLinks';
import type {
  FirestoreIncomeLine,
  FirestoreAllocation,
  FirestoreBucket,
  FirestoreDebt,
  FirestoreOverspendJustification,
  FirestoreTransaction,
  FirestoreTransfer,
} from '@/src/shared/firestore/types';
import { countsInFigures } from '@/src/shared/firestore/types';

// Generous for a household's real monthly volume — same order of magnitude
// the old Budget screen's month query used.
const MONTH_TRANSACTIONS_CAP = 1000;

// `month: null` switches every query off (hooks can't be called
// conditionally) — for a screen that only sometimes needs a month's budget.
export function useMonthBudget(monthOrNull: string | null) {
  const { user, loading: authLoading } = useFirebaseUser();
  const uid = monthOrNull ? user?.uid : undefined;
  const month = monthOrNull ?? '';

  const { data: buckets, loading: bucketsLoading } = useFirestoreCollection<FirestoreBucket>(
    // Archived ones too: buildMonthBudget keeps their items only where
    // something was recorded that month, so archiving hides no real money.
    useMemo(() => (uid ? query(bucketsRef(uid)) : null), [uid])
  );
  const { itemsByBucket: storedItems, loading: itemsLoading } = useBucketLineItemsByBucket(buckets);

  const { data: datedAll, loading: datedLoading } = useFirestoreCollection<FirestoreTransaction>(
    useMemo(
      () => (uid ? query(transactionsRef(uid), where('month', '==', month), limit(MONTH_TRANSACTIONS_CAP)) : null),
      [uid, month]
    )
  );
  // Debts not archived (the same query useMoneyMonth reads): a dated
  // repayment recorded from the debt but never linked to its budget line
  // pays that line (shared/budget/repaymentLinks.ts).
  const { data: debts, loading: debtsLoading } = useFirestoreCollection<FirestoreDebt>(
    useMemo(() => (uid ? query(debtsRef(uid), where('archivedAt', '==', null)) : null), [uid])
  );
  // Excluded transactions (a debt changed to record only) count nowhere;
  // the Transactions page lists them under "Show excluded".
  const excludedTransactions = useMemo(() => datedAll.filter((t) => !countsInFigures(t)), [datedAll]);

  const { data: datedTransfers, loading: datedTransfersLoading } = useFirestoreCollection<FirestoreTransfer>(
    useMemo(() => {
      if (!uid) return null;
      const [year, monthNum] = month.split('-').map(Number);
      const start = new Date(year, monthNum - 1, 1);
      const end = new Date(year, monthNum, 0, 23, 59, 59, 999);
      return query(transfersRef(uid), where('date', '>=', Timestamp.fromDate(start)), where('date', '<=', Timestamp.fromDate(end)));
    }, [uid, month])
  );

  // Set asides add up across months: every linked transaction (the same
  // query useBucketProgress reads, so the listener is shared), for what
  // was put away and used before this month.
  const { data: linkedEver, loading: linkedEverLoading } = useFirestoreCollection<FirestoreTransaction>(
    useMemo(() => (uid ? query(transactionsRef(uid), where('bucketItem', '!=', null)) : null), [uid])
  );

  const datedTransactions = useMemo(() => {
    const linkedItemIds = new Set(linkedEver.flatMap((t) => (t.bucketItem ? [t.bucketItem.itemId] : [])));
    return withScheduledLineLinks(datedAll.filter(countsInFigures), debts, linkedItemIds);
  }, [datedAll, debts, linkedEver]);

  // A repaid, settled or archived debt's unpaid Debt repayments lines are
  // no payment to make: left out of every page (repaymentLinks.ts).
  const itemsByBucket = useMemo(() => {
    const paid = new Set([...linkedEver, ...datedTransactions].flatMap((t) => (t.bucketItem ? [t.bucketItem.itemId] : [])));
    return withoutClosedDebtLines(storedItems, debts, paid, !debtsLoading);
  }, [storedItems, debts, linkedEver, datedTransactions, debtsLoading]);

  const { data: allocations, loading: allocationsLoading } = useFirestoreCollection<FirestoreAllocation>(
    useMemo(() => (uid ? query(allocationsRef(uid), where('months', 'array-contains', month)) : null), [uid, month])
  );

  const { data: justifications, loading: justificationsLoading } = useFirestoreCollection<FirestoreOverspendJustification>(
    useMemo(() => (uid ? query(overspendJustificationsRef(uid), where('month', '==', month)) : null), [uid, month])
  );

  // Income lines (money planning 3.1): the month budget's Income items for
  // lines with no live basket item (shared/budget/incomeLineItems.ts).
  const { data: incomeLineDocs, loading: incomeLinesLoading } = useFirestoreCollection<FirestoreIncomeLine>(
    useMemo(() => (uid ? query(incomeLinesRef(uid)) : null), [uid])
  );

  const { data: accounts, loading: accountsLoading } = useAccounts();
  const { data: categoryDocs, loading: categoriesLoading } = useCategories();
  const { ctx, loading: ctxLoading } = useCurrencyContext();

  const budget = useMemo(() => {
    const accountCurrency = new Map(accounts.map((account) => [account.id, account.currency]));
    const categories = new Map(
      categoryDocs.map((category) => [category.id, { name: category.name, transactionType: category.transactionType }])
    );
    const toMonthed = (t: FirestoreTransfer) => ({ ...t, month: monthKeyOf(t.date.toDate()) });
    const accountType = new Map(accounts.map((account) => [account.id, account.type]));
    const display = (amount: number, currency: string) => toDisplay(ctx, amount, currency);
    const built = buildMonthBudget({
      setAsideHistory: setAsideHistory({
        month,
        transactions: linkedEver.filter(countsInFigures),
        accountType,
        accountCurrency,
        baseCurrency: ctx.base,
        toDisplay: display,
      }),
      month,
      buckets,
      itemsByBucket: itemsByBucket,
      transactions: datedTransactions.map((t) => ({
        ...t,
        month: t.month ?? monthKeyOf(t.date.toDate()),
      })),
      transfers: datedTransfers.map(toMonthed),
      allocations,
      justifications,
      accountCurrency,
      accountType,
      categories,
      baseCurrency: ctx.base,
      toDisplay: display,
    });
    const lines = incomeLineDocs.map((d) => {
      const v = incomeLineView(d.id, d);
      const cur = d.currency ?? accountCurrency.get(d.walletId) ?? ctx.display;
      return { ...v, amount: display(v.amount, cur), trickleAmount: v.trickleAmount == null ? null : display(v.trickleAmount, cur), changesFrom: plansIn(v.changesFrom, (n) => display(n, cur)), monthOverrides: plansIn(v.monthOverrides, (n) => display(n, cur)) };
    });
    const receipts = datedTransactions
      .filter((t) => t.type === 'Income' && t.incomeLineId && t.incomeSubtype !== 'debt_financing' && !t.bucketItem)
      .map((t) => ({ lineId: t.incomeLineId!, transactionId: t.id, amount: display(t.amount, accountCurrency.get(t.accountId) ?? ctx.base) }));
    return withIncomeLines(built, lines, receipts);
  }, [month, buckets, itemsByBucket, datedTransactions, datedTransfers, linkedEver, allocations, justifications, accounts, categoryDocs, ctx, incomeLineDocs]);

  // The basket items each debt's repayments were ever recorded against: a
  // debt with one is already budgeted there (shared/budget/debtPlanItems.ts).
  const repaymentItems = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const t of linkedEver) {
      if (!t.isDebtRepayment || !t.linkedDebtId || !t.bucketItem) continue;
      out.set(t.linkedDebtId, (out.get(t.linkedDebtId) ?? new Set()).add(t.bucketItem.itemId));
    }
    return out;
  }, [linkedEver]);

  // Per flow type: expected, received, spent, saved, moved, available.
  const totals = useMemo(() => monthTotals(budget, new Date()), [budget]);

  // For the item sheet's own payment list — ItemMonth only carries ids.
  const transactionsById = useMemo(
    () => new Map(datedTransactions.map((t) => [t.id, t])),
    [datedTransactions]
  );
  const transfersById = useMemo(
    () => new Map(datedTransfers.map((t) => [t.id, t])),
    [datedTransfers]
  );

  return {
    budget,
    totals,
    transactionsById,
    excludedTransactions,
    transfersById,
    repaymentItems,
    buckets,
    itemsByBucket: itemsByBucket,
    /** Every income line, for pickers that offer lines with nothing this month. */
    incomeLines: incomeLineDocs,
    allocations,
    justifications,
    accounts,
    ctx,
    loading:
      authLoading ||
      bucketsLoading ||
      itemsLoading ||
      datedLoading ||
      datedTransfersLoading ||
      linkedEverLoading ||
      debtsLoading ||
      allocationsLoading ||
      justificationsLoading ||
      accountsLoading ||
      incomeLinesLoading ||
      categoriesLoading ||
      ctxLoading,
  };
}
