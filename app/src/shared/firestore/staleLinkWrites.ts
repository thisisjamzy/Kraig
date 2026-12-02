'use client';

// Settings > Tools, advanced (brief 2 Dec 2026, Task 2): find the basket
// links whose stored month disagrees with the month of their date, and
// remove that stale month. Totals already ignore it (the month always
// comes from the date, monthBudget.ts's resolveLink); this only tidies the
// stored record. Reading changes nothing.

import { deleteField, getDocs, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { transactionRef, transactionsRef, transferRef, transfersRef } from './refs';
import { staleLinks, type LinkedRecord, type StaleLink } from '@/src/shared/budget/staleLinks';
import { monthKeyOf } from '@/src/shared/budget/monthBudget';

export async function findStaleLinks(uid: string): Promise<{ linked: number; stale: StaleLink[] }> {
  const [txSnap, trSnap] = await Promise.all([
    getDocs(query(transactionsRef(uid), where('bucketItem', '!=', null))),
    getDocs(query(transfersRef(uid), where('bucketItem', '!=', null))),
  ]);
  const records: LinkedRecord[] = [
    ...txSnap.docs.map((d) => ({ id: d.id, kind: 'transaction' as const, date: d.data().date.toDate(), description: d.data().description, amount: d.data().amount, bucketItem: d.data().bucketItem })),
    ...trSnap.docs.map((d) => ({ id: d.id, kind: 'transfer' as const, date: d.data().date.toDate(), description: d.data().description, amount: d.data().amount, bucketItem: d.data().bucketItem })),
  ];
  return { linked: records.length, stale: staleLinks(records, monthKeyOf) };
}

/** Removes the stale month from each link: the basket and item stay. */
export async function fixStaleLinks(uid: string, stale: StaleLink[]): Promise<number> {
  const db = getFirebaseFirestore();
  for (let i = 0; i < stale.length; i += 400) {
    const batch = writeBatch(db);
    for (const s of stale.slice(i, i + 400)) {
      const patch = { 'bucketItem.month': deleteField(), updatedAt: serverTimestamp() };
      if (s.kind === 'transaction') batch.update(transactionRef(uid, s.id), patch);
      else batch.update(transferRef(uid, s.id), patch);
    }
    await batch.commit();
  }
  return stale.length;
}
