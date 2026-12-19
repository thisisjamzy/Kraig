'use client';

// PRD-BUDGETS-V2.md sections 4.2 and 4.4 — the write side of the bucket
// budget: per-month skips/overrides on an item, scheduling a Planned item
// into a month, and the allocation ledger (reallocated leftovers, covered
// overspends). Every figure these affect is derived afterward by
// src/shared/budget/monthBudget.ts; nothing here denormalizes a total.
//
// "Is there enough left in the source to move this much" is checked by the
// caller against that same derived MonthBudget (the only place those
// figures exist) — see src/logic/bucketItemMonth/useLogic.ts.

import {
  arrayRemove,
  arrayUnion,
  deleteDoc,
  deleteField,
  getDoc,
  getDocs,
  query,
  where,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { accountRef, allocationRef, bucketLineItemRef, bucketRef, paymentQueueRef } from './refs';
import { keysAfter } from '@/src/shared/budget/itemLife';
import { convert, round2, type CurrencyContext } from './currency';
import { writeTransferContribution } from './aggregation';
import type { PlanPatch } from '@/src/shared/budget/planPatch';
import type { AllocationEndpoint, AllocationReason, ItemKind, JustificationReason } from './types';
import { guardWrite } from './writeGuard';

export async function skipItemMonth(uid: string, bucketId: string, itemId: string, month: string) {
  await updateDoc(bucketLineItemRef(uid, bucketId, itemId), {
    excludedMonths: arrayUnion(month),
    updatedAt: serverTimestamp(),
  });
}

export async function unskipItemMonth(uid: string, bucketId: string, itemId: string, month: string) {
  await updateDoc(bucketLineItemRef(uid, bucketId, itemId), {
    excludedMonths: arrayRemove(month),
    updatedAt: serverTimestamp(),
  });
}

/** `amount: null` clears the override, back to the item's usual amount. */
export async function setItemMonthOverride(
  uid: string,
  bucketId: string,
  itemId: string,
  month: string,
  amount: number | null
) {
  await updateDoc(bucketLineItemRef(uid, bucketId, itemId), {
    [`monthOverrides.${month}`]: amount === null ? deleteField() : { amount: round2(amount) },
    updatedAt: serverTimestamp(),
  });
}

/**
 * Puts a Planned item into a month's budget (replaces the old "Add to
 * budget", which bumped a category rule). An unscheduled item (no dueDate)
 * is in no month; this gives it one. Keeps an existing day-of-month when
 * rescheduling so a real due date survives the move.
 */
export async function scheduleItem(uid: string, bucketId: string, itemId: string, month: string) {
  const ref = bucketLineItemRef(uid, bucketId, itemId);
  const snap = await getDoc(ref);
  const [year, monthNum] = month.split('-').map(Number);
  const currentDay = snap.data()?.dueDate?.toDate().getDate() ?? 1;
  const lastDay = new Date(year, monthNum, 0).getDate();
  await updateDoc(ref, {
    dueDate: Timestamp.fromDate(new Date(year, monthNum - 1, Math.min(currentDay, lastDay))),
    updatedAt: serverTimestamp(),
  });
}

export interface CreateAllocationInput {
  month: string;
  from: AllocationEndpoint;
  to: AllocationEndpoint;
  amount: number; // in `currency`
  currency: string; // the display currency it was entered in
  reason: AllocationReason;
  note: string;
  // `from.kind === 'savings'` only — the spending wallet that actually paid
  // the overspend, which the real savings withdrawal lands in.
  savingsToAccountId?: string;
  // `to.kind === 'savings'` only — the wallet a leftover is moved out of
  // into savings (a real "Wallet to savings" transfer).
  savingsFromAccountId?: string;
  date?: Date; // the savings withdrawal's own date, defaults to now
  // The overspend settlement this move belongs to (Cover or justify).
  justificationId?: string | null;
}

function monthsTouched(input: CreateAllocationInput): string[] {
  const months = new Set([input.month]);
  if (input.from.kind === 'item') months.add(input.from.month);
  if (input.to.kind === 'item') months.add(input.to.month);
  return [...months];
}

async function createAllocationWrite(uid: string, input: CreateAllocationInput, ctx: CurrencyContext): Promise<string> {
  if (!(input.amount > 0)) throw new Error('Enter an amount greater than zero.');
  const id = crypto.randomUUID();
  const doc = {
    month: input.month,
    months: monthsTouched(input),
    from: input.from,
    to: input.to,
    amount: round2(input.amount),
    currency: input.currency,
    reason: input.reason,
    note: input.note,
    justificationId: input.justificationId ?? null,
    revertedAt: null,
    createdBy: uid,
    createdAt: serverTimestamp(),
  };

  if (input.to.kind === 'savings') {
    // A leftover moved to savings really moves: wallet → savings account.
    const savingsAccountId = input.to.accountId;
    const fromAccountId = input.savingsFromAccountId;
    if (!fromAccountId) throw new Error('Choose which wallet the money leaves from.');
    if (fromAccountId === savingsAccountId) throw new Error('Pick a different wallet than the savings account.');
    const transferId = crypto.randomUUID();
    const db = getFirebaseFirestore();
    await runTransaction(db, async (tx) => {
      const [fromSnap, toSnap] = await Promise.all([
        tx.get(accountRef(uid, fromAccountId)),
        tx.get(accountRef(uid, savingsAccountId)),
      ]);
      const walletCurrency = fromSnap.data()?.currency ?? ctx.base;
      writeTransferContribution(
        tx,
        uid,
        {
          id: transferId,
          date: input.date ?? new Date(),
          description: input.note || 'Leftover moved to savings',
          fromAccountId,
          toAccountId: savingsAccountId,
          amount: round2(convert(input.amount, input.currency, walletCurrency, ctx.rates)),
          charges: 0,
          kind: 'Wallet to savings',
          createdBy: uid,
        },
        fromSnap.data(),
        toSnap.data()
      );
      tx.set(allocationRef(uid, id), { ...doc, transferId });
    });
    return id;
  }

  if (input.from.kind !== 'savings') {
    await setDoc(allocationRef(uid, id), { ...doc, transferId: null });
    return id;
  }

  // A savings withdrawal really moves money: savings account → the wallet
  // that paid the overspend, as an ordinary "Savings to wallet" transfer
  // written in the same runTransaction() as the allocation that explains it.
  const savingsAccountId = input.from.accountId;
  const toAccountId = input.savingsToAccountId;
  if (!toAccountId) throw new Error('Choose which wallet the savings go into.');
  if (toAccountId === savingsAccountId) throw new Error('Pick a different wallet than the savings account.');
  const transferId = crypto.randomUUID();
  const db = getFirebaseFirestore();
  await runTransaction(db, async (tx) => {
    const [fromSnap, toSnap] = await Promise.all([
      tx.get(accountRef(uid, savingsAccountId)),
      tx.get(accountRef(uid, toAccountId)),
    ]);
    const savingsCurrency = fromSnap.data()?.currency ?? ctx.base;
    writeTransferContribution(
      tx,
      uid,
      {
        id: transferId,
        date: input.date ?? new Date(),
        description: input.note || 'Covering an overspend from savings',
        fromAccountId: savingsAccountId,
        toAccountId,
        amount: round2(convert(input.amount, input.currency, savingsCurrency, ctx.rates)),
        charges: 0,
        kind: 'Savings to wallet',
        createdBy: uid,
      },
      fromSnap.data(),
      toSnap.data()
    );
    tx.set(allocationRef(uid, id), { ...doc, transferId });
  });
  return id;
}

/**
 * Explains (part of) an item's overspend in one month instead of covering
 * it — FirestoreBucketLineItem.monthJustifications. `amount` is in the
 * display currency it was entered in. `null` removes the justification.
 */
export async function justifyItemMonth(
  uid: string,
  bucketId: string,
  itemId: string,
  month: string,
  justification: { reason: JustificationReason; note: string; amount: number; currency: string } | null
) {
  await updateDoc(bucketLineItemRef(uid, bucketId, itemId), {
    [`monthJustifications.${month}`]:
      justification === null
        ? deleteField()
        : { ...justification, amount: round2(justification.amount), at: Timestamp.now() },
    updatedAt: serverTimestamp(),
  });
}

/**
 * Closes a bucket for a month — the household is done with it then: its
 * items count as closed (the leftover can be moved on right away, and no
 * more payments are expected), with an optional note on how it went.
 */
export async function closeBucketMonth(uid: string, bucketId: string, month: string, note: string) {
  await updateDoc(bucketRef(uid, bucketId), {
    [`closedMonths.${month}`]: { at: Timestamp.now(), note: note.trim() },
    updatedAt: serverTimestamp(),
  });
}

export async function reopenBucketMonth(uid: string, bucketId: string, month: string) {
  await updateDoc(bucketRef(uid, bucketId), {
    [`closedMonths.${month}`]: deleteField(),
    updatedAt: serverTimestamp(),
  });
}

export type EditScope = 'month' | 'future';

/**
 * Edits one month's line of an item. A recurring item (a template) asks
 * which months it means:
 *   - 'month': this month only — an exception (monthOverrides), the other
 *     months keep the template's amount and date;
 *   - 'future': this and future months — an effective-dated change
 *     (changesFrom), earlier months keep what they had.
 * A one-off item has only the one month, so its own fields change.
 * Amounts are in the item's bucket currency.
 */
export async function editMonthLine(
  uid: string,
  bucketId: string,
  itemId: string,
  month: string,
  change: { amount?: number; dueDate?: Date | null },
  scope: EditScope,
  current: { amount: number; due: Date | null; recurring: boolean }
) {
  const ref = bucketLineItemRef(uid, bucketId, itemId);
  if (!current.recurring) {
    await updateDoc(ref, {
      ...(change.amount !== undefined ? { amount: round2(change.amount) } : {}),
      ...(change.dueDate !== undefined ? { dueDate: change.dueDate ? Timestamp.fromDate(change.dueDate) : null } : {}),
      updatedAt: serverTimestamp(),
    });
    return;
  }
  if (scope === 'month') {
    const due = change.dueDate !== undefined ? change.dueDate : current.due;
    await updateDoc(ref, {
      [`monthOverrides.${month}`]: {
        amount: round2(change.amount ?? current.amount),
        ...(due ? { dueDate: Timestamp.fromDate(due) } : {}),
      },
      updatedAt: serverTimestamp(),
    });
    return;
  }
  // This and future months: merged into any change already starting this
  // month. Later months' own exceptions stay, they were set on purpose.
  const snap = await getDoc(ref);
  const existing = snap.data()?.changesFrom?.[month] ?? {};
  await updateDoc(ref, {
    [`changesFrom.${month}`]: {
      ...existing,
      ...(change.amount !== undefined ? { amount: round2(change.amount) } : {}),
      ...(change.dueDate ? { dueDay: change.dueDate.getDate() } : {}),
    },
    // This month's own exception would hide the change it was just given.
    [`monthOverrides.${month}`]: deleteField(),
    updatedAt: serverTimestamp(),
  });
}

/** The plan figures an item edit can change (brief 2 Dec 2026, Task 1). */
export interface PlanChange {
  amount?: number;
  dueDay?: number | null;
  itemKind?: ItemKind;
}

function addMonth(month: string, delta: number) {
  const [year, num] = month.split('-').map(Number);
  const d = new Date(year, num - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Changes an item's plan figures (amount, due day, kind) without
 * rewriting history:
 *   - 'month' ("Just <month>"): an override for that month only
 *     (monthOverrides; the kind as a change in that month that ends the
 *     next month);
 *   - 'future' ("From <month> onwards"): a dated change (changesFrom);
 *     months before it keep the figures they had.
 * An item that never repeats has only the one month: its own fields change.
 * `current` is the item's plan in `month` (itemLife.ts's planFor). Amounts
 * are in the item's currency.
 */
export async function editItemPlan(
  uid: string,
  bucketId: string,
  itemId: string,
  month: string,
  change: PlanChange,
  scope: EditScope,
  current: { amount: number; dueDay: number | null; kind: ItemKind | null; recurring: boolean; due: Date | null }
) {
  const ref = bucketLineItemRef(uid, bucketId, itemId);
  const [year, num] = month.split('-').map(Number);
  const dayIn = (day: number) => new Date(year, num - 1, Math.min(day, new Date(year, num, 0).getDate()));
  if (!current.recurring) {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (change.amount !== undefined) patch.amount = round2(change.amount);
    if (change.itemKind !== undefined) patch.itemKind = change.itemKind;
    if (change.dueDay !== undefined) patch.dueDate = change.dueDay ? Timestamp.fromDate(dayIn(change.dueDay)) : null;
    await updateDoc(ref, patch);
    return;
  }
  const snap = await getDoc(ref);
  const data = snap.data();
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (scope === 'month') {
    if (change.amount !== undefined || change.dueDay !== undefined) {
      const day = change.dueDay !== undefined ? change.dueDay : current.dueDay;
      const due = day ? dayIn(day) : current.due;
      patch[`monthOverrides.${month}`] = { amount: round2(change.amount ?? current.amount), ...(due ? { dueDate: Timestamp.fromDate(due) } : {}) };
    }
    if (change.itemKind !== undefined && change.itemKind !== current.kind) {
      // Just this month: the kind changes in `month` and goes back after,
      // unless a later change already sets it then.
      const next = addMonth(month, 1);
      patch[`changesFrom.${month}`] = { ...(data?.changesFrom?.[month] ?? {}), itemKind: change.itemKind };
      if (current.kind && !data?.changesFrom?.[next]?.itemKind) patch[`changesFrom.${next}`] = { ...(data?.changesFrom?.[next] ?? {}), itemKind: current.kind };
    }
    await updateDoc(ref, patch);
    return;
  }
  // From this month onwards: merged into any change already starting this
  // month. Later months' own exceptions stay, they were set on purpose.
  const existing = data?.changesFrom?.[month] ?? {};
  patch[`changesFrom.${month}`] = {
    ...existing,
    ...(change.amount !== undefined ? { amount: round2(change.amount) } : {}),
    ...(change.dueDay ? { dueDay: change.dueDay } : {}),
    ...(change.itemKind !== undefined ? { itemKind: change.itemKind } : {}),
  };
  // This month's own exception would hide the change it was just given.
  patch[`monthOverrides.${month}`] = deleteField();
  await updateDoc(ref, patch);
}

/**
 * Retires an item (brief 2 Dec 2026): `lastMonth` is the last month it
 * applies in. Later months no longer show it anywhere (Budget, Basket,
 * Payments, reminders, forecasts: they all derive lines through
 * itemLife.ts's isItemActiveIn); earlier months keep it with its payments.
 * Its overrides for later months go, and so do its waiting payment-queue
 * entries for them (confirmed or skipped ones are a record and stay).
 * Reminders are derived from the lines, so later months' resolve on their
 * own. Mirrors archiving a basket. Restore with restoreItem.
 */
export async function retireItem(uid: string, bucketId: string, itemId: string, lastMonth: string) {
  const ref = bucketLineItemRef(uid, bucketId, itemId);
  const data = (await getDoc(ref)).data();
  const patch: Record<string, unknown> = { retiredAfter: lastMonth, updatedAt: serverTimestamp() };
  for (const field of ['scheduleOverrides', 'monthOverrides', 'closedFor'] as const) {
    for (const key of keysAfter(data?.[field] as Record<string, unknown> | undefined, lastMonth)) patch[`${field}.${key}`] = deleteField();
  }
  await updateDoc(ref, patch);
  const queued = await getDocs(query(paymentQueueRef(uid), where('itemId', '==', itemId)));
  await Promise.all(queued.docs.filter((d) => d.data().status === 'ready' && d.data().month > lastMonth).map((d) => deleteDoc(d.ref)));
}

/** Brings a retired item back: it applies again from the month it started. */
export async function restoreItem(uid: string, bucketId: string, itemId: string) {
  await updateDoc(bucketLineItemRef(uid, bucketId, itemId), { retiredAfter: deleteField(), updatedAt: serverTimestamp() });
}

/** Inline property edits on an item (kind, need, priority, automation, notes, ...). */
export async function updateItemFields(uid: string, bucketId: string, itemId: string, patch: Record<string, unknown>) {
  await updateDoc(bucketLineItemRef(uid, bucketId, itemId), { ...patch, updatedAt: serverTimestamp() });
}

/** Inline property edits on a bucket (name, notes, ...). */
export async function updateBucketFields(uid: string, bucketId: string, patch: Record<string, unknown>) {
  await updateDoc(bucketRef(uid, bucketId), { ...patch, updatedAt: serverTimestamp() });
}

// Guarded against double submits (writeGuard.ts).
export const createAllocation = guardWrite('createAllocation', createAllocationWrite);

/**
 * Closes one item for a month (owner, 23 Nov 2026), as closeBucketMonth does
 * for a whole basket: no more reminders for it that month, it reads Closed
 * with what was spent against plan, and its leftover goes back to the
 * month's money left to plan (a closed line's leftover is reallocatable,
 * monthBudget.ts). An item over plan is covered or justified first, by the
 * caller. Reopen in the same month with reopenItemMonth.
 */
export async function closeItemMonth(uid: string, bucketId: string, itemId: string, month: string, leftover: number) {
  await updateDoc(bucketLineItemRef(uid, bucketId, itemId), {
    [`closedFor.${month}`]: { closedAt: Timestamp.now(), leftover: round2(Math.max(0, leftover)) },
    updatedAt: serverTimestamp(),
  });
}

export async function reopenItemMonth(uid: string, bucketId: string, itemId: string, month: string) {
  await updateDoc(bucketLineItemRef(uid, bucketId, itemId), {
    [`closedFor.${month}`]: deleteField(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Moves a planned payment (Payments, "Change date"). "Just this month"
 * stores the date for that month only (scheduleOverrides), leaving the
 * amount alone; "This and future months" changes the item's planned day
 * from that month on (editMonthLine's future scope) and drops the month's
 * own move. An item that never repeats just takes the new date.
 */
export async function reschedulePayment(
  uid: string,
  bucketId: string,
  itemId: string,
  month: string,
  to: Date,
  scope: EditScope,
  current: { amount: number; due: Date | null; recurring: boolean }
) {
  const ref = bucketLineItemRef(uid, bucketId, itemId);
  if (!current.recurring) {
    await updateDoc(ref, { dueDate: Timestamp.fromDate(to), [`scheduleOverrides.${month}`]: deleteField(), updatedAt: serverTimestamp() });
    return;
  }
  if (scope === 'month') {
    await updateDoc(ref, { [`scheduleOverrides.${month}`]: Timestamp.fromDate(to), updatedAt: serverTimestamp() });
    return;
  }
  await editMonthLine(uid, bucketId, itemId, month, { dueDate: to }, 'future', current);
  await updateDoc(ref, { [`scheduleOverrides.${month}`]: deleteField(), updatedAt: serverTimestamp() });
}

/**
 * "Plan for <month>" and "Change amount" on a basket item, as planPatch
 * describes them (brief 19 Dec 2026, basket edit): one update, history
 * never rewritten.
 */
export async function planItem(uid: string, bucketId: string, itemId: string, patch: PlanPatch) {
  const stored = (v: unknown): unknown =>
    v instanceof Date ? Timestamp.fromDate(v) : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, stored(x)])) : v;
  const update: Record<string, unknown> = { updatedAt: serverTimestamp() };
  for (const [path, value] of Object.entries(patch.set)) update[path] = stored(value);
  for (const path of patch.clear) update[path] = deleteField();
  if (patch.unskip) update.excludedMonths = arrayRemove(patch.month);
  await updateDoc(bucketLineItemRef(uid, bucketId, itemId), update);
}
