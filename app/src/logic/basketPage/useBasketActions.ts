'use client';

// A basket's own actions on its page (brief 19 Dec 2026, basket edit,
// Task 2): Print, Duplicate, Unarchive, and Delete, which is offered only
// when nothing has ever been linked to the basket (the screen asks first).
// Archive goes through the ArchiveBasket widget, which confirms.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { deleteBucket, duplicateBucket, restoreBucket } from '@/src/shared/firestore/aggregation';
import { showToast } from '@/src/widgets/Toast/Toast';

/** Why Delete is not offered, in one line. */
export const BASKET_DELETE_REFUSED = 'Payments are linked to it, so it can be archived, not deleted.';

export function useBasketActions(basketId: string, month: string, name: string) {
  const router = useRouter();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const [printing, setPrinting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<void>, fail: string) {
    if (!uid || busy) return;
    setBusy(true);
    try {
      await work();
    } catch (e) {
      showToast(e instanceof Error ? e.message : fail);
    } finally {
      setBusy(false);
    }
  }

  return {
    printing,
    openPrint: () => setPrinting(true),
    closePrint: () => setPrinting(false),
    duplicate: () =>
      run(async () => {
        const id = await duplicateBucket(uid!, basketId);
        showToast(`${name} copied. You are on the copy now.`);
        router.push(`/budget/basket/${encodeURIComponent(id)}?month=${month}`);
      }, 'Could not copy this basket.'),
    unarchive: () =>
      run(async () => {
        await restoreBucket(uid!, basketId);
        showToast(`${name} is back on the Baskets list.`);
      }, 'Could not unarchive this basket.'),
    deleting,
    askDelete: () => setDeleting(true),
    cancelDelete: () => !busy && setDeleting(false),
    confirmDelete: () =>
      run(async () => {
        await deleteBucket(uid!, basketId);
        setDeleting(false);
        showToast(`${name} deleted`);
        router.replace('/baskets');
      }, 'Could not delete this basket.'),
    busy,
  };
}
