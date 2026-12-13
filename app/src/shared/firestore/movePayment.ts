// Writes a payment move (shared/budget/movePayment.ts): B9 drag, B10, B5
// Change date. A copy into another month goes through createBucketLineItem
// so the basket's counts stay right.

import { arrayUnion, deleteField, getDoc, serverTimestamp, Timestamp, updateDoc } from 'firebase/firestore';
import { bucketLineItemRef } from './refs';
import { createBucketLineItem } from './aggregation';
import type { BudgetLineType } from './types';
import { movePlan, type MoveScope, type PaymentToMove } from '@/src/shared/budget/movePayment';

export async function movePayment(uid: string, bucketId: string, itemId: string, p: PaymentToMove, to: Date, scope: MoveScope, categoryType: BudgetLineType = 'Expense'): Promise<void> {
  const ref = bucketLineItemRef(uid, bucketId, itemId);
  const snap = await getDoc(ref);
  const item = snap.data();
  if (!item) throw new Error('This item is not there any more.');
  // The month's amount in the item's own currency: its override, else the
  // latest change from an earlier month, else its amount.
  const changed = Object.keys(item.changesFrom ?? {})
    .filter((k) => k <= p.month && item.changesFrom![k].amount !== undefined)
    .sort()
    .pop();
  const amount = item.monthOverrides?.[p.month]?.amount ?? (changed ? item.changesFrom![changed].amount! : item.amount);
  const plan = movePlan({ ...p, amount }, to, scope, (item.changesFrom?.[p.month] as Record<string, unknown> | undefined) ?? {});
  if (plan.kind === 'item') {
    await updateDoc(ref, { dueDate: Timestamp.fromDate(plan.dueDate), [`scheduleOverrides.${p.month}`]: deleteField(), updatedAt: serverTimestamp() });
    return;
  }
  if (plan.kind === 'month') {
    await updateDoc(ref, { [`monthOverrides.${plan.month}`]: { amount: plan.override.amount, dueDate: Timestamp.fromDate(plan.override.dueDate) }, [`scheduleOverrides.${plan.month}`]: deleteField(), updatedAt: serverTimestamp() });
    return;
  }
  if (plan.kind === 'future') {
    await updateDoc(ref, { [`changesFrom.${plan.month}`]: plan.changesFrom, [`monthOverrides.${plan.clearOverride}`]: deleteField(), [`scheduleOverrides.${plan.clearOverride}`]: deleteField(), updatedAt: serverTimestamp() });
    return;
  }
  // Another month: a one-off copy there, and this month skipped.
  if (!p.recurring) {
    await updateDoc(ref, { dueDate: Timestamp.fromDate(plan.dueDate), activeFrom: plan.copyTo, updatedAt: serverTimestamp() });
    return;
  }
  await createBucketLineItem(uid, bucketId, 'Variable', {
    name: item.name,
    description: item.description ?? '',
    amount: plan.amount,
    priority: item.priority,
    necessity: item.necessity,
    categoryId: item.categoryId ?? '',
    categoryType,
    accountId: item.accountId,
    dueDate: plan.dueDate,
    recurrence: { frequency: 'Once', interval: 1 },
    automation: item.automation ?? null,
    itemKind: item.itemKind ?? null,
    currency: item.currency ?? null,
    activeFrom: plan.copyTo,
    funding: item.funding ?? null,
  });
  await updateDoc(ref, { excludedMonths: arrayUnion(plan.skip), updatedAt: serverTimestamp() });
}
