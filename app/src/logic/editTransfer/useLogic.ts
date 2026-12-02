'use client';

// Editing (or deleting) an existing transfer — reachable from the same
// Transaction History row a transaction edit is (src/screens/TransactionHistory
// routes a 'transfer' row here instead of edit-transaction, see that
// screen's editHref). Every field is editable (description, kind, amount,
// charges, both accounts, date), applied through
// updateTransferWithAggregation's reverse-then-apply path
// (src/shared/firestore/aggregation.ts) so both wallets' balances and
// perCategorySpend/perCategoryCount end up exactly where a fresh, correct
// transfer with the new values would have left them. Delete goes through
// deleteTransferWithAggregation, the same reversal half without a new
// contribution applied after. No currency-conversion context is needed
// here — transfers only ever move an account's own native-currency amount
// (see createTransferWithAggregation's own header).

import { editedTransactionTime, transactionClock } from '@/src/viewmodels/transactionTime';
import { useTimeZone } from '@/src/shared/hooks/useAccountability';
import { useEffect, useMemo, useState } from 'react';
import { useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { transferRef } from '@/src/shared/firestore/refs';
import { useAccounts } from '@/src/shared/firestore/queries';
import { updateTransferWithAggregation, deleteTransferWithAggregation } from '@/src/shared/firestore/aggregation';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useUnaccountedWallet, isUnaccountedWallet } from '@/src/shared/hooks/useUnaccountedWallet';
import { useBucketItemOptions, bucketItemKey as linkKey, notPlannedNote } from '@/src/shared/hooks/useBucketItemOptions';
import { TRANSFER_CATEGORIES } from '@/src/viewmodels/categories';
import type { FirestoreTransfer } from '@/src/shared/firestore/types';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import { useFormFinish } from '@/src/shared/navigation/formPeekContext';

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function toIso(date: Date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function useLogic(transferId: string) {
  const finish = useFormFinish();
  const { user, loading: authLoading } = useFirebaseUser();
  const uid = user?.uid;

  const { data: original, loading: docLoading, error: docError } = useFirestoreDoc<FirestoreTransfer>(
    useMemo(() => (uid ? transferRef(uid, transferId) : null), [uid, transferId])
  );

  const { data: allAccounts, loading: accountsLoading } = useAccounts();
  // Either side of this transfer stays selectable even if it's since been
  // frozen (so the form doesn't silently drop it out from under an
  // in-progress edit) — aggregation.ts's own frozen check is still the real
  // enforcement point at save time. Same escape-hatch convention as
  // src/logic/editTransaction/useLogic.ts's own `accounts`.
  const accounts = allAccounts.filter(
    (account) => !account.frozen || account.id === original?.fromAccountId || account.id === original?.toAccountId
  );

  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<string>(TRANSFER_CATEGORIES[0]);
  const [amountString, setAmountString] = useState('');
  const [chargesString, setChargesString] = useState('');
  // "Unaccounted money" can be the "from" side only (a reconciliation's own
  // transfer into it keeps it as its destination).
  const unaccountedWallet = useUnaccountedWallet();
  const fromAccounts = unaccountedWallet ? [...accounts, unaccountedWallet] : accounts;
  const toAccounts =
    unaccountedWallet && isUnaccountedWallet(original?.toAccountId) ? [...accounts, unaccountedWallet] : accounts;
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [dateValue, setDateValue] = useState('');
  // Time (owner, 23 Nov 2026): minutes, or null once cleared (back to the recorded time).
  const [timeValue, setTimeValue] = useState<number | null>(null);
  const [seededWhen, setSeededWhen] = useState<{ day: string; time: number } | null>(null);
  const timeZone = useTimeZone();
  // PRD-BUDGETS-V2.md section 6.4 — the Transfer bucket item occurrence
  // this transfer settles, as `${itemId}@${yyyy-MM}`; '' = not linked.
  const [bucketItemKey, setBucketItemKey] = useState('');
  const [seededFor, setSeededFor] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Seeds the form once the original transfer loads — keyed on its id so it
  // re-seeds correctly if this screen instance ever gets reused for a
  // different transfer, without clobbering fields the user is actively
  // editing on every re-render.
  useEffect(() => {
    if (!original || seededFor === transferId) return;
    setDescription(original.description);
    setKind(original.kind);
    setAmountString(String(original.amount));
    setChargesString(original.charges ? String(original.charges) : '');
    setFromAccountId(original.fromAccountId);
    setToAccountId(original.toAccountId);
    setDateValue(toIso(original.date.toDate()));
    // The time shown is the one it has (picked, or recorded for older entries).
    const clock = transactionClock(original, timeZone);
    setTimeValue(clock);
    setSeededWhen({ day: toIso(original.date.toDate()), time: clock });
    setBucketItemKey(linkKey(original.bucketItem));
    setSeededFor(transferId);
  }, [original, seededFor, transferId, timeZone]);

  // A Transfer bucket's items use the transfer kind as their category.
  const bucketItemOptions = useBucketItemOptions({ categoryId: kind, dateValue, current: original?.bucketItem });
  // The chosen item isn't planned in the month of the date: say so, never block.
  const chosenItem = bucketItemOptions.find((option) => option.key === bucketItemKey);
  const bucketItemNote = chosenItem && !chosenItem.planned && dateValue ? notPlannedNote(chosenItem.itemName, dateValue.slice(0, 7)) : null;

  async function handleSave() {
    if (!original || !uid || submitting) return;
    if (!kind || !fromAccountId || !toAccountId || fromAccountId === toAccountId || Number(amountString) <= 0) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await updateTransferWithAggregation(uid, {
        id: transferId,
        date: new Date(`${dateValue}T00:00:00`),
          // Only a change of date or time touches the stored time; any other edit leaves it.
          ...(original && seededWhen && (dateValue !== seededWhen.day || timeValue !== seededWhen.time)
            ? (({ occurredAt, timeSource }) => ({ occurredAt, timeSource }))(editedTransactionTime(original, dateValue, timeValue, timeZone))
            : {}),
        description,
        fromAccountId,
        toAccountId,
        amount: Number(amountString),
        charges: Number(chargesString) || 0,
        kind,
        bucketItem: bucketItemOptions.find((option) => option.key === bucketItemKey)?.link ?? null,
      });
      finish('/transactions');
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not save changes.');
      setSubmitting(false);
    }
  }

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function openDeleteConfirm() {
    setDeleteError(null);
    setDeleteConfirmOpen(true);
  }

  function cancelDelete() {
    setDeleteConfirmOpen(false);
  }

  async function confirmDelete() {
    if (!uid || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteTransferWithAggregation(uid, transferId);
      finish('/transactions');
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete this transfer.');
      setDeleting(false);
    }
  }

  // Back to the page the user came from (skipping forms); '/transactions' only
  // when there's no history — see src/shared/navigation/useGoBack.ts.
  const navigateBack = useGoBack();
  function goBack() {
    navigateBack('/transactions');
  }

  const canSave =
    kind.length > 0 &&
    fromAccountId.length > 0 &&
    toAccountId.length > 0 &&
    fromAccountId !== toAccountId &&
    Number(amountString) > 0 &&
    !submitting;

  return {
    description,
    setDescription,
    kind,
    setKind,
    kinds: TRANSFER_CATEGORIES,
    bucketItemKey,
    setBucketItemKey,
    bucketItemOptions,
    bucketItemNote,
    amountString,
    setAmountString,
    chargesString,
    setChargesString,
    fromAccountId,
    setFromAccountId,
    toAccountId,
    setToAccountId,
    fromAccounts,
    toAccounts,
    dateValue,
    setDateValue,
    timeValue,
    setTimeValue,
    sameAccount: fromAccountId.length > 0 && fromAccountId === toAccountId,
    canSave,
    submitting,
    submitError,
    handleSave,
    goBack,
    loading: authLoading || docLoading || accountsLoading,
    error: docError,
    // Not until signed in: before that nothing has been looked up yet.
    notFound: !authLoading && Boolean(uid) && !docLoading && !docError && !original,

    deleteConfirmOpen,
    openDeleteConfirm,
    cancelDelete,
    confirmDelete,
    deleting,
    deleteError,
  };
}
