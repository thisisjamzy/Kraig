// A month's moves between wallets (money planning brief, revision 4, 5.2,
// 5.3 and Appendix A5): record a move (B15), say it was paid another way
// (B3), and keep what a charge teaches in the wallet's rates.

import { addDoc, deleteDoc, deleteField, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { accountRef, moveResolutionRef, moveResolutionsRef, moveSettingsRef } from './refs';
import { createTransferWithAggregation } from './aggregation';
import type { FeeRates, MoveResolutionHow } from './types';

export async function recordMove(
  uid: string,
  input: { fromWalletId: string; toWalletId: string; amount: number; charges: number; date: Date; month: string; note: string; savings: boolean }
): Promise<string> {
  const id = crypto.randomUUID();
  await createTransferWithAggregation({
    id,
    date: input.date,
    description: input.note,
    fromAccountId: input.fromWalletId,
    toAccountId: input.toWalletId,
    amount: input.amount,
    charges: input.charges,
    kind: input.savings ? 'Wallet to savings' : 'Wallet to wallet',
    createdBy: uid,
    forMonth: input.month,
  });
  return id;
}

export async function resolveMove(
  uid: string,
  input: { fromWalletId: string; toWalletId: string; month: string; how: MoveResolutionHow; amount: number; itemIds: string[]; viaWalletId?: string | null }
): Promise<string> {
  const ref = await addDoc(moveResolutionsRef(uid), {
    fromWalletId: input.fromWalletId,
    toWalletId: input.toWalletId,
    month: input.month,
    how: input.how,
    amount: input.amount,
    itemIds: input.itemIds.length ? input.itemIds : null,
    viaWalletId: input.how === 'other_wallet' ? (input.viaWalletId ?? null) : null,
    at: serverTimestamp(),
  } as never);
  return ref.id;
}

export async function undoResolution(uid: string, id: string): Promise<void> {
  await deleteDoc(moveResolutionRef(uid, id));
}

/** A5: the wallet's rates with what a recorded charge taught (owner's yes only). */
export async function saveLearnedRates(uid: string, walletId: string, rates: FeeRates): Promise<void> {
  await updateDoc(accountRef(uid, walletId), { feeRates: rates, updatedAt: serverTimestamp() } as never);
}

/** A4: the way a wallet pair moves from now on ('cheapest' clears it). */
export async function setPairWay(uid: string, fromWalletId: string, toWalletId: string, way: 'cheapest' | 'direct' | 'cash'): Promise<void> {
  await setDoc(moveSettingsRef(uid), { ways: { [`${fromWalletId}>${toWalletId}`]: way === 'cheapest' ? deleteField() : way } } as never, { merge: true });
}
