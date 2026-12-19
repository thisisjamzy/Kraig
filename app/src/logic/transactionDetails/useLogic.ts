'use client';

// Transaction details — one transaction (or transfer) as a full page: the
// amount, when, what, which wallet, which bucket item and month it counts
// toward, the note — and, for a transaction not tied to any bucket, the
// "Assign to bucket" picker (?assign=1 opens straight on it).

import { INCOME_SUBTYPE_LABEL, incomeSubtypeOfTransaction } from '@/src/shared/budget/flow';
import { recordedAt } from '@/src/shared/time/recordedAt';
import { useMemo, useState } from 'react';
import { query } from 'firebase/firestore';
import { useFirestoreCollection, useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { bucketsRef, transactionRef, transferRef, UNJUSTIFIED_WALLET_ID } from '@/src/shared/firestore/refs';
import { useAccounts, useCategories, useCurrencyContext } from '@/src/shared/firestore/queries';
import { toDisplay } from '@/src/shared/firestore/currency';
import { assignTransactionToItem } from '@/src/shared/firestore/aggregation';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useBucketItemOptions, bucketItemKey, type BucketItemOption } from '@/src/shared/hooks/useBucketItemOptions';
import { pickerMonthName } from '@/src/shared/budget/pickerGroups';
import { useBucketLineItemsByBucket } from '@/src/shared/hooks/useBucketLineItemsByBucket';
import { monthKeyOf, monthLabel } from '@/src/shared/budget/monthBudget';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import type { BucketItemLink, FirestoreBucket, FirestoreTransaction, FirestoreTransfer } from '@/src/shared/firestore/types';

function dateValue(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** `transfer`: the link says it's a transfer (a hint, both are looked up);
 * `assign`: open on the basket picker (?assign=1). */
export function useLogic(id: string, opts: { transfer?: boolean; assign?: boolean } = {}) {
  const { user, loading: authLoading } = useFirebaseUser();
  const uid = user?.uid;
  // An id is looked up as both a transaction and a transfer (two reads):
  // a link's ?kind=transfer is only a hint, and a link without it (an old
  // one, or one read before the address bar caught up) used to look in the
  // wrong place and say "could not be found". Whichever exists is shown.
  const assign = opts.assign ?? false;
  const { data: transaction, loading: txLoading } = useFirestoreDoc<FirestoreTransaction>(
    useMemo(() => (uid ? transactionRef(uid, id) : null), [uid, id])
  );
  const { data: transferDoc, loading: trLoading } = useFirestoreDoc<FirestoreTransfer>(
    useMemo(() => (uid ? transferRef(uid, id) : null), [uid, id])
  );
  const isTransfer = !transaction && (Boolean(transferDoc) || (opts.transfer ?? false));
  const { data: accounts } = useAccounts();
  const { data: categories } = useCategories();
  const { ctx } = useCurrencyContext();
  const { data: buckets } = useFirestoreCollection<FirestoreBucket>(
    // Archived ones too, so a payment still shows the bucket it paid.
    useMemo(() => (uid ? query(bucketsRef(uid)) : null), [uid])
  );
  const { itemsByBucket } = useBucketLineItemsByBucket(buckets);

  const account = new Map(accounts.map((a) => [a.id, a]));
  const link: BucketItemLink | null = transaction?.bucketItem ?? transferDoc?.bucketItem ?? null;
  const linkDate = (transaction ?? transferDoc)?.date?.toDate() ?? null;
  const linkedBucket = link ? buckets.find((b) => b.id === link.bucketId) ?? null : null;
  const linkedItem = link ? itemsByBucket[link.bucketId]?.find((i) => i.id === link.itemId) ?? null : null;

  const options = useBucketItemOptions({
    categoryId: transaction?.categoryId ?? '',
    dateValue: transaction ? dateValue(transaction.date.toDate()) : '',
    current: transaction?.bucketItem,
  });

  const [picking, setPicking] = useState(assign);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function assignTo(next: BucketItemLink | null) {
    if (!uid || !transaction || busy) return;
    setBusy(true);
    setError(null);
    try {
      await assignTransactionToItem(uid, transaction, next, ctx);
      setPicking(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update this transaction.');
    } finally {
      setBusy(false);
    }
  }

  let view = null as null | {
    title: string;
    note: string;
    flow: 'in' | 'out' | 'move';
    amount: number;
    date: Date;
    /** False when only the day is known (no time recorded). */
    timeKnown: boolean;
    type: string;
    /** Income only: earned, other, or debt financing (borrowed). */
    subtype: string | null;
    category: string;
    method: string;
    editHref: string;
    /** Kept for the record but not counted (its debt is record only). */
    excluded: boolean;
    excludedReason: string;
    /** The debt it borrowed or repaid, when it's linked to one. */
    debtHref: string | null;
  };
  if (transaction) {
    const currency = account.get(transaction.accountId)?.currency ?? ctx.base;
    const category = categories.find((c) => c.id === transaction.categoryId)?.name ?? '';
    view = {
      title: category !== '' ? category : transaction.description || 'Transaction',
      note: transaction.description,
      flow: transaction.direction === 'Inflow' ? 'in' : 'out',
      amount: toDisplay(ctx, transaction.amount, currency),
      ...recordedAt(transaction),
      type: transaction.type,
      subtype: transaction.type === 'Income' ? INCOME_SUBTYPE_LABEL[incomeSubtypeOfTransaction(transaction)] : null,
      category,
      method: transaction.accountId === UNJUSTIFIED_WALLET_ID ? 'Unaccounted money' : account.get(transaction.accountId)?.name ?? '',
      editHref: `/edit-transaction/${transaction.id}`,
      excluded: Boolean(transaction.excluded),
      excludedReason: transaction.excludedReason ?? '',
      debtHref: transaction.linkedDebtId ? `/debts/${transaction.linkedDebtId}` : null,
    };
  } else if (transferDoc) {
    const currency = account.get(transferDoc.fromAccountId)?.currency ?? ctx.base;
    view = {
      title: transferDoc.kind || 'Transfer',
      note: transferDoc.description || transferDoc.notes || '',
      flow: 'move',
      amount: toDisplay(ctx, transferDoc.amount, currency),
      ...recordedAt(transferDoc),
      type: 'Transfer',
      subtype: null,
      category: transferDoc.kind,
      method: `${account.get(transferDoc.fromAccountId)?.name ?? ''} → ${account.get(transferDoc.toAccountId)?.name ?? ''}`,
      editHref: `/edit-transfer/${transferDoc.id}`,
      excluded: false,
      excludedReason: '',
      debtHref: null,
    };
  }

  const navigateBack = useGoBack();
  return {
    /** The transaction or transfer id (for Duplicate). */
    id,
    /** Its short ID ("TX-7K2QXM"), shown last on the page. */
    recordRef: (transaction ?? transferDoc)?.ref ?? null,
    view,
    currency: ctx.display,
    isTransfer,
    link,
    linkLabel: link ? `${linkedItem?.name ?? 'Item'} · ${linkedBucket?.name ?? 'Basket'}` : null,
    // The month it counts towards is the month of its date (brief 2 Dec 2026).
    linkMonth: link && linkDate ? monthLabel(monthKeyOf(linkDate)) : null,
    bucketHref: link ? `/budget/basket/${link.bucketId}${linkDate ? `?month=${monthKeyOf(linkDate)}` : ''}` : null,
    canAssign: Boolean(transaction && transaction.categoryId && !transaction.isDebtRepayment && !transaction.isUnjustifiedAdjustment),
    options,
    /** Planned for the month of its date first, then the rest (brief 19 Dec 2026). */
    optionSections: optionSections(options, transaction ? dateValue(transaction.date.toDate()) : ''),
    currentKey: bucketItemKey(transaction?.bucketItem),
    picking,
    setPicking,
    assignTo,
    busy,
    error,
    goBack: () => navigateBack('/transactions'),
    // Not "missing" until signed in and both lookups have answered.
    loading: authLoading || txLoading || trLoading,
    missing: !authLoading && Boolean(uid) && !txLoading && !trLoading && !view,
  };
}

/** The assign list's sections: "Planned for <Month>", then "Not planned for <Month>". */
function optionSections(options: BucketItemOption[], day: string): { label: string; options: BucketItemOption[] }[] {
  if (!day) return [{ label: '', options }];
  const name = pickerMonthName(day.slice(0, 7));
  return [
    { label: `Planned for ${name}`, options: options.filter((o) => o.planned) },
    { label: `Not planned for ${name}`, options: options.filter((o) => !o.planned) },
  ].filter((section) => section.options.length > 0);
}
