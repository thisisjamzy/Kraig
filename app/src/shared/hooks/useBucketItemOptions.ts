'use client';

// The "Pays for basket item" picker shared by Edit Transaction, Edit
// Transfer and Transaction details (brief 2 Dec 2026, Task 2): each basket
// once and each item once, basket before item, never a copy per month.
// The user picks the item; the transaction's date decides the month it
// counts towards. Lists the items planned in the month of the date (in
// the given category, or Transfer kind), plus whatever the record is
// linked to now, so an existing link never silently disappears.

import { useMemo } from 'react';
import { query, where } from 'firebase/firestore';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { bucketsRef } from '@/src/shared/firestore/refs';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useBucketLineItemsByBucket } from '@/src/shared/hooks/useBucketLineItemsByBucket';
import { itemOccurrence, monthTitleOf } from '@/src/shared/budget/monthBudget';
import type { BucketItemLink, FirestoreBucket } from '@/src/shared/firestore/types';

export interface BucketItemOption {
  key: string; // the item id
  link: BucketItemLink;
  label: string;
  /** The basket's name, for grouping (basket before item). */
  group: string;
  itemName: string;
  /** Planned in the month of the date. False only for the current link. */
  planned: boolean;
}

export function bucketItemKey(link: BucketItemLink | null | undefined): string {
  return link ? link.itemId : '';
}

/**
 * The inline note under the picker when the chosen item is not planned in
 * the month of the date. Saving is never blocked.
 */
export function notPlannedNote(itemName: string, month: string): string {
  return `${itemName} is not planned for ${monthTitleOf(month)}. This will be recorded as unplanned spending unless you choose another item.`;
}

export function useBucketItemOptions({
  categoryId,
  dateValue,
  current,
}: {
  categoryId: string; // a real category id, or a TRANSFER_CATEGORIES kind for a transfer
  dateValue: string; // yyyy-MM-dd
  current: BucketItemLink | null | undefined;
}): BucketItemOption[] {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const { data: buckets } = useFirestoreCollection<FirestoreBucket>(
    useMemo(() => (uid ? query(bucketsRef(uid), where('archived', '==', false)) : null), [uid])
  );
  const { itemsByBucket } = useBucketLineItemsByBucket(buckets);

  return useMemo(() => {
    if (!dateValue) return [];
    const month = dateValue.slice(0, 7);
    const bucketById = new Map(buckets.map((bucket) => [bucket.id, bucket]));
    const options: BucketItemOption[] = Object.values(itemsByBucket)
      .flat()
      .filter((item) => item.categoryId === categoryId)
      .filter((item) => {
        // Active in the date's month (itemLife.ts, through itemOccurrence);
        // a one-time basket only in its own month; fully paid items stay; a
        // basket closed for the month doesn't.
        const bucket = bucketById.get(item.goalId);
        return !bucket?.closedMonths?.[month] && Boolean(itemOccurrence(item, month, bucket));
      })
      .map((item) => {
        const group = bucketById.get(item.goalId)?.name ?? 'Basket';
        return { key: item.id, link: { bucketId: item.goalId, itemId: item.id }, label: `${group}: ${item.name}`, group, itemName: item.name, planned: true };
      })
      .sort((a, b) => a.group.localeCompare(b.group) || a.itemName.localeCompare(b.itemName));
    if (current && !options.some((option) => option.key === current.itemId)) {
      const item = itemsByBucket[current.bucketId]?.find((candidate) => candidate.id === current.itemId);
      const group = bucketById.get(current.bucketId)?.name ?? 'Basket';
      const itemName = item?.name ?? 'Deleted item';
      options.push({ key: current.itemId, link: { bucketId: current.bucketId, itemId: current.itemId }, label: `${group}: ${itemName}`, group, itemName, planned: false });
    }
    return options;
  }, [itemsByBucket, buckets, categoryId, dateValue, current]);
}

/** The options grouped by basket, basket before item, for a grouped select. */
export function groupedItemOptions(options: BucketItemOption[]): { label: string; options: { value: string; label: string }[] }[] {
  const groups = new Map<string, { value: string; label: string }[]>();
  for (const option of options) groups.set(option.group, [...(groups.get(option.group) ?? []), { value: option.key, label: option.itemName }]);
  return [...groups.entries()].map(([label, items]) => ({ label, options: items }));
}
