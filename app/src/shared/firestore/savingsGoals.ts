// Savings goals in Firestore (money planning brief, revision 4, 4.1 and
// 4.3): users/{uid}/savingsGoals. Money added to a goal is a transfer into
// its savings wallet tagged with goalId (and debtId when it is part of a
// loan); it is never income.

import { doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { savingsGoalRef, savingsGoalsRef } from './refs';
import { createTransferWithAggregation } from './aggregation';
import type { GoalSource } from './types';

export interface GoalFields {
  name: string;
  target: number;
  targetDate: Date;
  walletId: string;
  alreadySaved: number;
  sources: GoalSource[];
  legacyBucketId?: string | null;
}

/** Sources as stored: no empty or zero entries, nothing undefined. */
function cleanSources(sources: GoalSource[]): GoalSource[] {
  return sources
    .filter((s) => (s.mode ?? 'fixed') === 'left_over' || (s.amount ?? 0) > 0)
    .map((s) => ({ type: s.type, incomeLineId: s.incomeLineId ?? null, debtId: s.debtId ?? null, amount: s.mode === 'left_over' ? null : (s.amount ?? 0), mode: s.mode ?? 'fixed' }));
}

function stored(f: GoalFields) {
  return {
    name: f.name.trim(),
    target: f.target,
    targetDate: Timestamp.fromDate(f.targetDate),
    walletId: f.walletId,
    alreadySaved: f.alreadySaved > 0 ? f.alreadySaved : 0,
    sources: cleanSources(f.sources),
  };
}

export async function createGoal(uid: string, fields: GoalFields): Promise<string> {
  const id = doc(savingsGoalsRef(uid)).id;
  await setDoc(savingsGoalRef(uid, id), { ...stored(fields), legacyBucketId: fields.legacyBucketId ?? null, archived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return id;
}

export async function saveGoal(uid: string, id: string, fields: GoalFields): Promise<void> {
  await updateDoc(savingsGoalRef(uid, id), { ...stored(fields), updatedAt: serverTimestamp() });
}

export async function archiveGoal(uid: string, id: string): Promise<void> {
  await updateDoc(savingsGoalRef(uid, id), { archived: true, updatedAt: serverTimestamp() });
}

export async function goalExists(uid: string, id: string): Promise<boolean> {
  return (await getDoc(savingsGoalRef(uid, id))).exists();
}

/**
 * B14 Add money: a transfer into the goal's wallet, tagged with the goal
 * (and the loan when it is part of one), counted for `month`.
 */
export async function addMoneyToGoal(
  uid: string,
  input: { goalId: string; goalName: string; goalWalletId: string; fromWalletId: string; amount: number; charges: number; month: string; debtId?: string | null; date?: Date }
): Promise<string> {
  const id = crypto.randomUUID();
  await createTransferWithAggregation({
    id,
    date: input.date ?? new Date(),
    description: input.debtId ? `Part of a loan to ${input.goalName}` : `To ${input.goalName}`,
    fromAccountId: input.fromWalletId,
    toAccountId: input.goalWalletId,
    amount: input.amount,
    charges: input.charges,
    kind: 'Wallet to savings',
    createdBy: uid,
    forMonth: input.month,
    goalId: input.goalId,
    debtId: input.debtId ?? null,
  });
  return id;
}
