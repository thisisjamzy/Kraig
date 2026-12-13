'use client';

// Planned debts, live (brief "funding and planned debt", 3.5): each with
// its income line, confidence, expected date and planned repayments, and
// the "At risk" cards: funded items due before a Likely or Uncertain loan
// is expected. For the forecast engine (usePlanModel) and the Plan and
// forecast page.

import { debtLineKey } from '@/src/shared/budget/funding';
import { useMemo } from 'react';
import { query, where } from 'firebase/firestore';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { bucketsRef, debtsRef } from '@/src/shared/firestore/refs';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useBucketLineItemsByBucket } from '@/src/shared/hooks/useBucketLineItemsByBucket';
import { itemOccurrence } from '@/src/shared/budget/monthBudget';
import { fundingFor } from '@/src/shared/budget/funding';
import { atRiskDebts } from '@/src/viewmodels/plannedDebt';
import type { FirestoreBucket, FirestoreDebt } from '@/src/shared/firestore/types';

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function usePlannedDebts() {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const { data: docs } = useFirestoreCollection<FirestoreDebt>(useMemo(() => (uid ? query(debtsRef(uid), where('status', '==', 'planned')) : null), [uid]));
  const { data: buckets } = useFirestoreCollection<FirestoreBucket>(useMemo(() => (uid ? query(bucketsRef(uid), where('archived', '==', false)) : null), [uid]));
  const { itemsByBucket } = useBucketLineItemsByBucket(buckets);

  const debts = useMemo(
    () =>
      docs
        .filter((d) => !d.archivedAt)
        .map((d) => ({
          id: d.id,
          name: d.name,
          status: d.status,
          confidence: d.confidence ?? 'likely',
          expectedDate: d.expectedDate?.toDate() ?? null,
          expectedAmount: d.expectedAmount ?? 0,
          // The loan's funding key (money planning brief 3.3).
          incomeLineId: debtLineKey(d),
          plannedRepayments: (d.plannedRepayments ?? []).map((r) => ({ date: r.date.toDate(), amount: r.amount })),
        })),
    [docs]
  );

  // Funded items with their due date in the current month and in each
  // debt's expected month, for "depends on ... after they are due".
  const atRisk = useMemo(() => {
    const now = monthOf(new Date());
    const bucketById = new Map(buckets.map((b) => [b.id, b]));
    const months = [...new Set([now, ...debts.map((d) => (d.expectedDate ? monthOf(d.expectedDate) : now))])];
    const funded: { name: string; due: Date | null; fundingLineId: string | null }[] = [];
    for (const [bucketId, items] of Object.entries(itemsByBucket)) {
      const bucket = bucketById.get(bucketId);
      for (const item of items) {
        for (const m of months) {
          const occ = itemOccurrence(item, m, bucket);
          if (!occ) continue;
          for (const share of fundingFor(item, m, { planned: occ.planned, basket: bucket })) funded.push({ name: item.name, due: occ.due, fundingLineId: share.lineId });
        }
      }
    }
    return atRiskDebts(debts, funded);
  }, [debts, buckets, itemsByBucket]);

  return {
    debts,
    atRisk,
    /** Confidence by income line id, for the forecast. */
    confidenceOfLine: useMemo(() => new Map(debts.filter((d) => d.incomeLineId).map((d) => [d.incomeLineId!, d.confidence])), [debts]),
  };
}
