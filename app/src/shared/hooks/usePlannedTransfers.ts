'use client';

// The month's planned transfers, live (brief "funding and planned debt",
// Part 2): the month budget's lines (which already carry each item's
// funding line), the wallets' fee schedules and the transfers recorded
// this month, through viewmodels/plans/plannedTransfers.ts. Shared by
// Payments ("Transfers to make") and the basket page.

import { useMemo } from 'react';
import { query, where } from 'firebase/firestore';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { moveResolutionsRef, transfersRef } from '@/src/shared/firestore/refs';
import type { FirestoreMoveResolution, FirestoreTransfer } from '@/src/shared/firestore/types';
import { moveMonth, movesForMonth, plannedTransfers, type PlannedTransfer } from '@/src/viewmodels/plans/plannedTransfers';
import { feeFor } from '@/src/viewmodels/walletFees';
import { walletSolid } from '@/src/viewmodels/wallets';

export function usePlannedTransfers(month: string) {
  const data = useMonthBudget(month);
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  // Moves made in another month for this one (forMonth), and this month's
  // paid another way (money planning brief, section 2 and 5.3).
  const { data: forThisMonth } = useFirestoreCollection<FirestoreTransfer>(useMemo(() => (uid ? query(transfersRef(uid), where('forMonth', '==', month)) : null), [uid, month]));
  const { data: resolutions } = useFirestoreCollection<FirestoreMoveResolution>(useMemo(() => (uid ? query(moveResolutionsRef(uid), where('month', '==', month)) : null), [uid, month]));
  const result = useMemo(() => {
    const { budget, buckets, accounts, transactionsById, transfersById } = data;
    const basketWallet = new Map(buckets.map((b) => [b.id, b.defaultPaidFrom?.startsWith('account:') ? b.defaultPaidFrom.slice(8) : null]));
    const lines = budget.items
      .filter((i) => i.type === 'Income')
      .map((i) => {
        let receivedAt: Date | null = null;
        for (const id of i.transactionIds) {
          const d = transactionsById.get(id)?.date?.toDate();
          if (d && (!receivedAt || d > receivedAt)) receivedAt = d;
        }
        return { itemId: i.itemId, name: i.name, walletId: i.accountId, due: i.due, received: i.actual, receivedAt };
      });
    // Transfer items move money themselves: they need no transfer first.
    const items = budget.items
      .filter((i) => (i.type === 'Expense' || i.type === 'Savings') && !i.closed)
      // A split item needs a move per income, each for its share of what is still to pay.
      .flatMap((i) => {
        const left = Math.max(0, Math.round((i.available - i.actual) * 100) / 100);
        const walletId = i.automation.accountId ?? i.accountId ?? basketWallet.get(i.bucketId) ?? null;
        const shares = i.funding.length ? i.funding : [{ lineId: null as string | null, amount: i.planned }];
        const total = shares.reduce((sum, sh) => sum + sh.amount, 0) || 1;
        return shares.map((sh) => ({
          itemId: i.itemId,
          name: i.name,
          bucketName: i.bucketName,
          fundingLineId: sh.lineId,
          walletId,
          amount: shares.length === 1 ? left : Math.round(((left * sh.amount) / total) * 100) / 100,
          due: i.due,
        }));
      });
    const merged = new Map([...transfersById.values(), ...forThisMonth].map((t) => [t.id, t]));
    const recorded = [...merged.values()]
      .map((t) => ({
        id: t.id,
        fromAccountId: t.fromAccountId,
        toAccountId: t.toAccountId,
        amount: t.amount,
        date: t.date.toDate(),
        forMonth: t.forMonth ?? null,
        charges: t.charges ?? null,
        fundingLineId: t.fundingLineId ?? null,
      }))
      .filter((t) => moveMonth(t) === month);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const planned = plannedTransfers({ lines, items, recorded, feeOf: (from, amount) => feeFor(byId.get(from), amount, 'transfer') });
    // Per pair: every item's planned share, not just what is left to pay.
    const shares = budget.items
      .filter((i) => (i.type === 'Expense' || i.type === 'Savings') && !i.closed)
      .flatMap((i) => {
        const walletId = i.automation.accountId ?? i.accountId ?? basketWallet.get(i.bucketId) ?? null;
        return i.funding.map((sh) => ({ itemId: i.itemId, name: i.name, bucketName: i.bucketName, fundingLineId: sh.lineId, walletId, amount: sh.amount, planned: sh.amount, due: i.due, savings: i.type === 'Savings' }));
      });
    const moves = movesForMonth({ month, lines, items: shares, recorded, resolutions, wallet: (id) => byId.get(id) });
    return { ...planned, moves };
  }, [data, forThisMonth, resolutions, month]);

  const accountName = useMemo(() => {
    const names = new Map(data.accounts.map((a) => [a.id, a.name]));
    return (id: string) => names.get(id) ?? 'A wallet';
  }, [data.accounts]);
  // Each wallet's colour (its label hue's solid), for the from and to dots.
  const accountColour = useMemo(() => {
    const colours = new Map(data.accounts.map((a) => [a.id, walletSolid(a)]));
    return (id: string) => colours.get(id) ?? null;
  }, [data.accounts]);

  /** Add transaction as a Transfer, prefilled: both wallets, amount, fee and the funding line. */
  function recordHref(t: PlannedTransfer, purpose: string) {
    const params = new URLSearchParams({
      type: 'transfer',
      from: t.fromWalletId,
      to: t.toWalletId,
      amount: String(t.amount),
      fee: String(t.fee),
      fundingLine: t.fundingLineId,
      note: purpose,
    });
    return `/add-transaction?${params.toString()}`;
  }

  return {
    toMake: result.transfers.filter((t) => !t.waiting),
    waiting: result.transfers.filter((t) => t.waiting),
    all: result.transfers,
    /** One move per wallet pair for the month (Budget's Transfers page, Phase 2). */
    moves: result.moves,
    skipped: result.skipped,
    skippedItems: result.skippedItems,
    accountName,
    accountColour,
    recordHref,
    loading: data.loading,
  };
}
