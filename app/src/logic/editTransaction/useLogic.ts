'use client';

// Editing (or deleting) an existing Expense/Income/Savings transaction —
// reachable from the top-right edit icon on each row in Transaction History
// (src/screens/TransactionHistory). Every field is editable, including
// type/direction (an Expense CAN become an Income here — direction is
// derived from the selected type, same convention
// src/logic/addTransaction/useLogic.ts uses), all applied through
// updateTransactionWithAggregation's reverse-then-apply path
// (src/shared/firestore/aggregation.ts) so account balances and stats* end
// up exactly where a fresh, correct transaction with the new values would
// have left them. Delete goes through deleteTransactionWithAggregation, the
// same reversal half without a new contribution applied after.

import { editedTransactionTime, transactionClock } from '@/src/viewmodels/transactionTime';
import { useTimeZone } from '@/src/shared/hooks/useAccountability';
import { useEffect, useMemo, useState } from 'react';
import { useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { useBucketItemOptions, bucketItemKey as linkKey, notPlannedNote } from '@/src/shared/hooks/useBucketItemOptions';
import { transactionRef } from '@/src/shared/firestore/refs';
import { useAccounts, useCategories, useCurrencyContext } from '@/src/shared/firestore/queries';
import { updateTransactionWithAggregation, deleteTransactionWithAggregation } from '@/src/shared/firestore/aggregation';
import { usePaidFromIncome } from '@/src/logic/addTransaction/usePaidFromIncome';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { isSavingsAccount } from '@/src/viewmodels/wallets';
import { useUnaccountedWallet, isUnaccountedWallet } from '@/src/shared/hooks/useUnaccountedWallet';
import type { FirestoreTransaction } from '@/src/shared/firestore/types';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import { useFormFinish } from '@/src/shared/navigation/formPeekContext';

export type EditableTransactionType = 'Expense' | 'Income' | 'Savings';
export const TRANSACTION_TYPES: EditableTransactionType[] = ['Expense', 'Income', 'Savings'];

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function toIso(date: Date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function useLogic(transactionId: string) {
  const finish = useFormFinish();
  const { user, loading: authLoading } = useFirebaseUser();
  const uid = user?.uid;

  const { data: original, loading: docLoading, error: docError } = useFirestoreDoc<FirestoreTransaction>(
    useMemo(() => (uid ? transactionRef(uid, transactionId) : null), [uid, transactionId])
  );

  const { data: allAccounts, loading: accountsLoading } = useAccounts();
  // The account this transaction already used stays selectable even if it's
  // since been frozen (so the form doesn't silently drop it out from under
  // an in-progress edit) — aggregation.ts's own frozen check is still the
  // real enforcement point at save time.
  const accounts = allAccounts.filter((account) => !account.frozen || account.id === original?.accountId);
  // A Savings Account can never fund a direct Expense — same rule
  // src/logic/addTransaction/useLogic.ts enforces, with the same escape
  // hatch: a transaction already recorded against one stays selectable
  // rather than silently dropping out from under an in-progress edit.
  const spendableAccounts = accounts.filter(
    (account) => !isSavingsAccount(account) || account.id === original?.accountId
  );
  // "Unaccounted money" can pay an expense, never receive income.
  const unaccountedWallet = useUnaccountedWallet();
  const expenseAccounts = unaccountedWallet ? [...spendableAccounts, unaccountedWallet] : spendableAccounts;

  const [description, setDescription] = useState('');
  const [type, setTypeState] = useState<EditableTransactionType>('Expense');
  const [categoryId, setCategoryId] = useState('');
  const [amountString, setAmountString] = useState('');
  const [accountId, setAccountId] = useState('');
  const [dateValue, setDateValue] = useState('');
  // Time (owner, 23 Nov 2026): minutes, or null once cleared (back to the recorded time).
  const [timeValue, setTimeValue] = useState<number | null>(null);
  const [seededWhen, setSeededWhen] = useState<{ day: string; time: number } | null>(null);
  const timeZone = useTimeZone();
  // PRD-BUDGETS-V2.md section 6.4 — which bucket item occurrence this pays
  // for, as `${itemId}@${yyyy-MM}`; '' = not linked (unplanned spend).
  const [bucketItemKey, setBucketItemKey] = useState('');
  const [seededFor, setSeededFor] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Categories are type-specific — reflow the list off whatever type is
  // CURRENTLY SELECTED in the form, not the transaction's original type, so
  // switching type here actually shows the right category options.
  const { data: categories, loading: categoriesLoading } = useCategories(type);

  // Switching type mid-edit invalidates whatever category was picked (it
  // belongs to the old type's list) — setType is the only way the form
  // itself changes type, so clearing categoryId here can't also fire during
  // the initial seed below (that sets categoryId directly, after setType).
  // Switching TO Expense also drops the selected account if it's a Savings
  // Account (unless it's the transaction's own original account, still
  // protected by the same escape hatch spendableAccounts uses) — a Savings
  // Account can never fund a direct Expense.
  function setType(nextType: EditableTransactionType) {
    setTypeState(nextType);
    setCategoryId('');
    if (nextType !== 'Expense') setAccountId((current) => (isUnaccountedWallet(current) ? '' : current));
    if (nextType === 'Expense') {
      setAccountId((current) => {
        const account = accounts.find((a) => a.id === current);
        if (!account || !isSavingsAccount(account) || current === original?.accountId) return current;
        return spendableAccounts[0]?.id ?? '';
      });
    }
  }

  const { ctx } = useCurrencyContext();

  // Seeds the form once the original transaction loads — keyed on its id so
  // it re-seeds correctly if this screen instance ever gets reused for a
  // different transaction, without clobbering fields the user is actively
  // editing on every re-render.
  useEffect(() => {
    if (!original || seededFor === transactionId) return;
    setDescription(original.description);
    setTypeState((original.type as EditableTransactionType) || 'Expense');
    setCategoryId(original.categoryId ?? '');
    setAmountString(String(original.amount));
    setAccountId(original.accountId);
    setDateValue(toIso(original.date.toDate()));
    // The time shown is the one it has (picked, or recorded for older entries).
    const clock = transactionClock(original, timeZone);
    setTimeValue(clock);
    setSeededWhen({ day: toIso(original.date.toDate()), time: clock });
    setBucketItemKey(linkKey(original.bucketItem));
    setSeededFor(transactionId);
  }, [original, seededFor, transactionId, timeZone]);

  const bucketItemOptions = useBucketItemOptions({ categoryId, dateValue, current: original?.bucketItem });
  // The chosen item isn't planned in the month of the date: say so, never block.
  const chosenItem = bucketItemOptions.find((option) => option.key === bucketItemKey);
  const bucketItemNote = chosenItem && !chosenItem.planned && dateValue ? notPlannedNote(chosenItem.itemName, dateValue.slice(0, 7)) : null;

  // Paid from income (brief "income links", 7 Dec 2026, 4.2).
  const paidFrom = usePaidFromIncome({
    enabled: type !== 'Income',
    month: (dateValue || '').slice(0, 7) || new Date().toISOString().slice(0, 7),
    date: dateValue ? new Date(`${dateValue}T12:00:00`) : new Date(),
    accountId: accountId || null,
    itemId: chosenItem?.link?.itemId ?? null,
    amount: Number(amountString) || 0,
    initial: original && original.fundingSource !== undefined ? { lineId: original.fundingLineId ?? null, source: original.fundingSource ?? null } : null,
    transactionId: original?.id ?? null,
  });
  // A transaction from before income tracking stays unlinked unless the user picks one.
  const fundingFields = original && original.fundingSource === undefined && paidFrom.fields?.fundingSource !== 'user' ? {} : (paidFrom.fields ?? {});

  async function handleSave() {
    if (!original || !uid || submitting) return;
    if (!categoryId || !accountId || Number(amountString) <= 0) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await updateTransactionWithAggregation(
        uid,
        {
          id: transactionId,
          date: new Date(`${dateValue}T00:00:00`),
          // Only a change of date or time touches the stored time; any other edit leaves it.
          ...(original && seededWhen && (dateValue !== seededWhen.day || timeValue !== seededWhen.time)
            ? (({ occurredAt, timeSource }) => ({ occurredAt, timeSource }))(editedTransactionTime(original, dateValue, timeValue, timeZone))
            : {}),
          type,
          description,
          accountId,
          categoryId,
          amount: Number(amountString),
          direction: type === 'Income' ? 'Inflow' : 'Outflow',
          bucketItem: bucketItemOptions.find((option) => option.key === bucketItemKey)?.link ?? null,
          ...fundingFields,
        },
        ctx
      );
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
      await deleteTransactionWithAggregation(uid, transactionId, ctx);
      finish('/transactions');
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete this transaction.');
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
    !paidFrom.problem &&
    categoryId.length > 0 &&
    accountId.length > 0 &&
    !(isUnaccountedWallet(accountId) && type !== 'Expense') &&
    Number(amountString) > 0 &&
    !submitting;

  return {
    paidFrom,
    description,
    setDescription,
    type,
    setType,
    types: TRANSACTION_TYPES,
    categoryId,
    setCategoryId,
    categories,
    bucketItemKey,
    setBucketItemKey,
    bucketItemOptions,
    bucketItemNote,
    amountString,
    setAmountString,
    accountId,
    setAccountId,
    accounts,
    spendableAccounts,
    expenseAccounts,
    dateValue,
    setDateValue,
    timeValue,
    setTimeValue,
    canSave,
    submitting,
    submitError,
    handleSave,
    goBack,
    loading: authLoading || docLoading || accountsLoading || categoriesLoading,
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
