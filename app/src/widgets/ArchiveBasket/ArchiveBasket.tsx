'use client';

// Archive a basket, from the Baskets list (its context menu) and from the
// basket's own page, phone and web: a confirm, then the basket leaves the
// Baskets list and future months. Nothing is deleted: payments already
// recorded against it still count in their months (monthBudget.ts keeps an
// archived basket's items only where something was recorded), and it can
// be restored from Settings > Archived baskets. The managed Debt
// repayments basket can't be archived.

import { useState } from 'react';
import { archiveBucket } from '@/src/shared/firestore/aggregation';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { showToast } from '@/src/widgets/Toast/Toast';

export function useArchiveBasket(onArchived?: (id: string) => void) {
  const { user } = useFirebaseUser();
  const [asking, setAsking] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    const basket = asking;
    if (!user || !basket || busy) return;
    setBusy(true);
    try {
      await archiveBucket(user.uid, basket.id);
      setAsking(null);
      showToast(`${basket.name} archived. Restore it from Settings, Archived baskets.`);
      onArchived?.(basket.id);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not archive this basket.');
    } finally {
      setBusy(false);
    }
  }

  const dialog = asking ? (
    <ConfirmDialog
      tone="neutral"
      title={`Archive ${asking.name}?`}
      message="It leaves your baskets and every month from now on. Payments already recorded against it still count. You can restore it from Settings, Archived baskets."
      confirmLabel={busy ? 'Archiving…' : 'Archive'}
      cancelLabel="Cancel"
      onConfirm={() => void confirm()}
      onCancel={() => !busy && setAsking(null)}
    />
  ) : null;

  return {
    /** Asks first; the managed Debt repayments basket is never offered. */
    ask: (basket: { id: string; name: string }) => setAsking(basket),
    dialog,
  };
}
