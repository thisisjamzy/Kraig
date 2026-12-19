// Income lines in Firestore (money planning brief, revision 4, 3.1). One
// resolver, getIncomeLine: the incomeLines collection first, then the old
// Income basket item with the same id. A migrated line keeps that id, so
// every funding entry and planned debt incomeLineId resolves before and
// after the migration.

import { doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, deleteField } from 'firebase/firestore';
import { bucketLineItemRef, bucketRef, bucketsRef, incomeLineRef, incomeLinesRef } from './refs';
import { legacyCadence } from '@/src/shared/budget/moneyPlanningMigration';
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
    changesFrom: d.changesFrom ?? undefined,
    monthOverrides: d.monthOverrides ?? undefined,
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
    const basket = (await getDoc(bucketRef(uid, b))).data();
    return incomeLineFromLegacy(item.id, b, { ...d, dueDate: d.dueDate?.toDate() ?? null, incomeMode: d.incomeMode ?? null, incomeSubtype: d.incomeSubtype ?? null }, basket ? legacyCadence(basket) : 'Monthly');
  }
  return null;
}

/** What B6 (New income) and Edit save. */
export interface IncomeLineFields {
  name: string;
  kind: FirestoreIncomeLine['kind'];
  mode: 'lump_sum' | 'trickle';
  /** Per occurrence, or per month for a trickle. */
  amount: number;
  trickleEvery: 'day' | 'week' | null;
  trickleAmount: number | null;
  cadence: string;
  expectedOn: Date | null;
  walletId: string;
  currency: string | null;
  linkedExpenseId: string | null;
}

function stored(f: IncomeLineFields) {
  return {
    name: f.name.trim(),
    kind: f.kind,
    mode: f.mode,
    amount: f.amount,
    trickleEvery: f.mode === 'trickle' ? f.trickleEvery : null,
    trickleAmount: f.mode === 'trickle' ? f.trickleAmount : null,
    cadence: f.cadence,
    expectedOn: f.expectedOn ? Timestamp.fromDate(f.expectedOn) : null,
    walletId: f.walletId,
    currency: f.currency,
    linkedExpenseId: f.kind === 'investment_return' ? f.linkedExpenseId : null,
  };
}

/** A new income line; returns its id. */
export async function createIncomeLine(uid: string, fields: IncomeLineFields): Promise<string> {
  const id = doc(incomeLinesRef(uid)).id;
  const ref = incomeLineRef(uid, id);
  await setDoc(ref, { ...stored(fields), archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return id;
}

/** Saves an edit. A line still read from its old basket item is copied over, keeping its id. */
export async function saveIncomeLine(uid: string, id: string, fields: IncomeLineFields, legacyBucketId?: string | null): Promise<void> {
  const ref = incomeLineRef(uid, id);
  const own = await getDoc(ref);
  if (own.exists()) await updateDoc(ref, { ...stored(fields), updatedAt: serverTimestamp() });
  else await setDoc(ref, { ...stored(fields), legacyBucketId: legacyBucketId ?? null, archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
}

/** Archive (incomeLines has no delete): hidden from Budget, its history kept. */
export async function archiveIncomeLine(uid: string, id: string): Promise<void> {
  await updateDoc(incomeLineRef(uid, id), { archived: true, updatedAt: serverTimestamp() });
}

/** Back from the archive (Restore on a basket's item panel). */
export async function restoreIncomeLine(uid: string, id: string): Promise<void> {
  await updateDoc(incomeLineRef(uid, id), { archived: false, updatedAt: serverTimestamp() });
}

/**
 * A line's plan from a month, never rewriting history (brief 19 Dec 2026,
 * basket edit, Task 3.3). "Just <month>" sets that month's whole expected
 * figure; "From <month> onwards" sets the amount (the trickle amount for a
 * trickle line) from that month on, keeping later months' own plans.
 */
export async function setIncomeLinePlan(uid: string, id: string, month: string, amount: number, scope: 'month' | 'future'): Promise<void> {
  const value = { amount: Math.round(amount * 100) / 100 };
  await updateDoc(incomeLineRef(uid, id), {
    [scope === 'month' ? `monthOverrides.${month}` : `changesFrom.${month}`]: value,
    ...(scope === 'future' ? { [`monthOverrides.${month}`]: deleteField() } : {}),
    archived: false,
    updatedAt: serverTimestamp(),
  });
}
