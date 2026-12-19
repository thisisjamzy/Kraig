'use client';

// Managing an item over its life (brief 2 Dec 2026, Task 1), the same on
// the basket page, the item panel and the All time tab, phone and web:
//   - Retire: asks "Last month this applies" (the month in view by
//     default), then the item leaves every later month and stays in earlier
//     ones with its payments (bucketBudget.ts's retireItem);
//   - Restore: a retired item applies again;
//   - Delete: only when nothing has ever been recorded against it, after a
//     confirm. Otherwise Retire is offered instead, with the reason.
// useItemLife returns the actions and the dialogs to render.

import { useMemo, useState } from 'react';
import { query, where } from 'firebase/firestore';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { transactionsRef, transfersRef } from '@/src/shared/firestore/refs';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { deleteBucketLineItem } from '@/src/shared/firestore/aggregation';
import { restoreItem, retireItem } from '@/src/shared/firestore/bucketBudget';
import type { FirestoreTransaction, FirestoreTransfer } from '@/src/shared/firestore/types';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { SelectField } from '@/src/widgets/FormFrame/FormFrame';
import { showToast } from '@/src/widgets/Toast/Toast';
import styles from './ItemLife.module.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "December 2026" */
export function longMonth(month: string): string {
  const [year, num] = month.split('-').map(Number);
  return `${MONTHS[num - 1]} ${year}`;
}

function monthsAround(month: string, before: number, after: number) {
  const [year, num] = month.split('-').map(Number);
  return Array.from({ length: before + after + 1 }, (_, i) => {
    const d = new Date(year, num - 1 + i - before, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { value, label: longMonth(value) };
  });
}

export interface LifeItem {
  bucketId: string;
  itemId: string;
  name: string;
  /** Legacy payment links kept on the item (payments[], expenseId, transferId). */
  legacyPayments?: number;
}

/** The one-line reason Delete isn't offered. */
export const DELETE_REFUSED = 'It has payments recorded against it, so it can only be retired. Its payments stay.';

export function useItemLife(bucketId: string) {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  // Every transaction or transfer ever linked to this basket's items.
  const { data: txs } = useFirestoreCollection<FirestoreTransaction>(
    useMemo(() => (uid ? query(transactionsRef(uid), where('bucketItem.bucketId', '==', bucketId)) : null), [uid, bucketId])
  );
  const { data: trs } = useFirestoreCollection<FirestoreTransfer>(
    useMemo(() => (uid ? query(transfersRef(uid), where('bucketItem.bucketId', '==', bucketId)) : null), [uid, bucketId])
  );
  const linked = useMemo(() => new Set([...txs, ...trs].map((r) => r.bucketItem?.itemId).filter((id): id is string => Boolean(id))), [txs, trs]);

  const [retiring, setRetiring] = useState<(LifeItem & { month: string; around: string; reason?: string }) | null>(null);
  const [deleting, setDeleting] = useState<LifeItem | null>(null);
  const [busy, setBusy] = useState(false);

  /** Delete is offered only when no transaction has ever been linked to it. */
  function canDelete(item: LifeItem): boolean {
    return !linked.has(item.itemId) && !item.legacyPayments;
  }

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    try {
      await action();
      showToast(done);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmRetire() {
    const r = retiring;
    if (!uid || !r) return;
    await run(() => retireItem(uid, r.bucketId, r.itemId, r.month), `${r.name} retired after ${longMonth(r.month)}`);
    setRetiring(null);
  }

  async function confirmDelete() {
    const d = deleting;
    if (!uid || !d) return;
    await run(() => deleteBucketLineItem(uid, d.bucketId, d.itemId), `${d.name} deleted`);
    setDeleting(null);
  }

  const dialogs = retiring ? (
    <Modal title={`Retire ${retiring.name}`} onClose={() => !busy && setRetiring(null)}>
      <div className={styles.body}>
        {retiring.reason && <p className={styles.hint}>{retiring.reason}</p>}
        <SelectField
          label="Last month this applies"
          value={retiring.month}
          onChange={(month) => setRetiring({ ...retiring, month })}
          options={monthsAround(retiring.around, 12, 12)}
        />
        <p className={styles.hint}>
          It stays in {longMonth(retiring.month)} and every month before, with its payments, and leaves Budget, Payments, reminders and forecasts from{' '}
          {longMonth(monthsAround(retiring.month, 0, 1)[1].value)}. You can restore it from All time.
        </p>
        <div className={styles.buttons}>
          <button type="button" className={styles.primary} disabled={busy} onClick={() => void confirmRetire()}>
            {busy ? 'Retiring…' : 'Retire'}
          </button>
          <button type="button" className={styles.secondary} disabled={busy} onClick={() => setRetiring(null)}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  ) : deleting ? (
    <ConfirmDialog
      title={`Delete ${deleting.name}?`}
      message="Nothing has been recorded against it. It goes from every month, past and future. This can't be undone."
      confirmLabel={busy ? 'Deleting…' : 'Delete'}
      cancelLabel="Keep it"
      onConfirm={() => void confirmDelete()}
      onCancel={() => !busy && setDeleting(null)}
    />
  ) : null;

  return {
    canDelete,
    /** Something was ever linked to one of the basket's items: the basket can be archived, not deleted. */
    basketLinked: txs.length + trs.length > 0,
    /** Opens Retire, with `month` (the month in view) as the last month. */
    askRetire: (item: LifeItem, month: string, reason?: string) => setRetiring({ ...item, month, around: month, reason }),
    askDelete: (item: LifeItem) => (canDelete(item) ? setDeleting(item) : showToast(DELETE_REFUSED)),
    restore: (item: LifeItem) => {
      if (!uid) return;
      void run(() => restoreItem(uid, item.bucketId, item.itemId), `${item.name} restored`);
    },
    dialogs,
  };
}
