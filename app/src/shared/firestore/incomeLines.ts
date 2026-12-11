// Income lines in Firestore (money planning brief, revision 4, 3.1). One
// resolver, getIncomeLine: the incomeLines collection first, then the old
// Income basket item with the same id. A migrated line keeps that id, so
// every funding entry and planned debt incomeLineId resolves before and
// after the migration.

import { getDoc, getDocs, query, where } from 'firebase/firestore';
import { bucketLineItemRef, bucketsRef, incomeLineRef } from './refs';
import type { FirestoreIncomeLine } from './types';
import { incomeLineFromLegacy, type IncomeLineView } from '@/src/viewmodels/incomeLines';

/** A stored income line as the app reads it. */
export function incomeLineView(id: string, d: Omit<FirestoreIncomeLine, 'id'>): IncomeLineView {
  return {
    id,
    name: d.name,
    kind: d.kind,
    mode: d.mode,
    amount: d.amount,
    trickleEvery: d.trickleEvery ?? null,
    trickleAmount: d.trickleAmount ?? null,
    cadence: d.cadence ?? null,
    expectedOn: d.expectedOn?.toDate() ?? null,
    walletId: d.walletId ?? null,
    currency: d.currency ?? null,
    linkedExpenseId: d.linkedExpenseId ?? null,
    legacy: false,
    legacyBucketId: d.legacyBucketId ?? null,
    archived: Boolean(d.archived),
  };
}

/**
 * The income line `lineId`, or null (none, or a loan's old debt financing
 * line, which is not income). `bucketId` skips the search for an old line.
 */
export async function getIncomeLine(uid: string, lineId: string, bucketId?: string | null): Promise<IncomeLineView | null> {
  if (!lineId || lineId.startsWith('debt:')) return null;
  const own = await getDoc(incomeLineRef(uid, lineId));
  if (own.exists()) return incomeLineView(own.id, own.data());
  const baskets = bucketId ? [bucketId] : (await getDocs(query(bucketsRef(uid), where('type', '==', 'Income')))).docs.map((d) => d.id);
  for (const b of baskets) {
    const item = await getDoc(bucketLineItemRef(uid, b, lineId));
    if (!item.exists()) continue;
    const d = item.data();
    return incomeLineFromLegacy(item.id, b, { ...d, dueDate: d.dueDate?.toDate() ?? null, incomeMode: d.incomeMode ?? null, incomeSubtype: d.incomeSubtype ?? null });
  }
  return null;
}
