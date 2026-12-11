'use client';

// Income links, the write side (brief "income links", 7 Dec 2026). Which
// fields change is decided by shared/budget/funding.ts's fundingPatch, so a
// link change never rewrites history: "Just <month>" or "From <month>
// onwards", asked the same way as an amount change.

import { deleteField, getDoc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { bucketLineItemRef, bucketRef } from './refs';
import { basketDefaultFields, fundingPatch, toStoredFunding, type LinkScope } from '@/src/shared/budget/funding';
import type { FundingEntry } from './types';

function toUpdate(patch: { set: Record<string, unknown>; remove: string[] }) {
  return { ...patch.set, ...Object.fromEntries(patch.remove.map((k) => [k, deleteField()])), updatedAt: serverTimestamp() };
}

/** Gives one item `entries` for `month` (and on, or just then). An empty list is "Not linked". */
export async function setItemFunding(uid: string, bucketId: string, itemId: string, month: string, entries: FundingEntry[], scope: LinkScope, recurring: boolean): Promise<void> {
  const ref = bucketLineItemRef(uid, bucketId, itemId);
  const existing = scope === 'future' && recurring ? ((await getDoc(ref)).data()?.changesFrom?.[month] ?? null) : null;
  await updateDoc(ref, toUpdate(fundingPatch(month, entries, scope, recurring, existing)));
}

export interface LinkPick {
  bucketId: string;
  itemId: string;
  recurring: boolean;
  /** The item's entries after the change (shared/budget/funding.ts's withLine). */
  entries: FundingEntry[];
}

/** Links several items in one go (Add uses, the Link items helper, a planned debt). */
export async function linkItems(uid: string, month: string, picks: LinkPick[], scope: LinkScope): Promise<void> {
  if (!picks.length) return;
  const db = getFirebaseFirestore();
  // Dated changes merge into one already starting that month.
  const changes = await Promise.all(
    picks.map(async (p) => (scope === 'future' && p.recurring ? ((await getDoc(bucketLineItemRef(uid, p.bucketId, p.itemId))).data()?.changesFrom?.[month] ?? null) : null))
  );
  for (let i = 0; i < picks.length; i += 400) {
    const batch = writeBatch(db);
    picks.slice(i, i + 400).forEach((p, j) => {
      batch.update(bucketLineItemRef(uid, p.bucketId, p.itemId), toUpdate(fundingPatch(month, p.entries, scope, p.recurring, changes[i + j])));
    });
    await batch.commit();
  }
}

/**
 * A basket's "New items paid from". It never changes items already
 * linked. A 2 Dec 2026 basket link (fundingLineId, which every item
 * without its own link inherited) is first written onto those items, so
 * they stay linked as they were; then it goes. `applyTo` are the items not
 * linked yet that the user chose to link to the new default.
 */
export async function setBasketDefaultLine(
  uid: string,
  bucketId: string,
  lineId: string | null,
  opts: { inheriting: { itemId: string; legacyLineId: string }[]; applyTo: { itemId: string; recurring: boolean }[]; month: string }
): Promise<void> {
  const db = getFirebaseFirestore();
  const batch = writeBatch(db);
  for (const i of opts.inheriting) batch.update(bucketLineItemRef(uid, bucketId, i.itemId), { funding: toStoredFunding([{ lineId: i.legacyLineId, amount: null }]), updatedAt: serverTimestamp() });
  batch.update(bucketRef(uid, bucketId), { ...basketDefaultFields(lineId), fundingLineId: deleteField(), updatedAt: serverTimestamp() });
  await batch.commit();
  if (lineId && opts.applyTo.length) {
    await linkItems(
      uid,
      opts.month,
      opts.applyTo.map((a) => ({ bucketId, itemId: a.itemId, recurring: a.recurring, entries: [{ lineId, amount: null }] })),
      'future'
    );
  }
}

/** The income line's "whatever is left" item (at most one). */
export async function setRemainderItem(uid: string, incomeBucketId: string, lineId: string, itemId: string | null): Promise<void> {
  await updateDoc(bucketLineItemRef(uid, incomeBucketId, lineId), { remainderItemId: itemId, updatedAt: serverTimestamp() });
}
