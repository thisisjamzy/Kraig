'use client';

// The "Pays for basket item" picker shared by Edit Transaction, Edit
// Transfer and Transaction details (brief 2 Dec 2026, Task 2): each basket
// once and each item once, basket before item, never a copy per month.
// The user picks the item; the transaction's date decides the month it
// counts towards. Lists every item of every basket that isn't archived (in
// the given category, or Transfer kind), whatever the month (brief 19 Dec
// 2026): the month only sorts them into "Planned for <Month>" first and
// "Not planned for <Month>" after. Whatever the record is linked to now is
// always listed, so an existing link never silently disappears.

import { useMemo } from 'react';
import { query, where } from 'firebase/firestore';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { bucketsRef } from '@/src/shared/firestore/refs';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useBucketLineItemsByBucket } from '@/src/shared/hooks/useBucketLineItemsByBucket';
import { itemOccurrence } from '@/src/shared/budget/monthBudget';
import { isRetiredBy } from '@/src/shared/budget/itemLife';
import { notPlannedNote as noteFor, plannedGroups, type PickerGroup } from '@/src/shared/budget/pickerGroups';
import type { BucketItemLink, FirestoreBucket } from '@/src/shared/firestore/types';

export interface BucketItemOption {
  key: string; // the item id
  link: BucketItemLink;
  label: string;
  /** The basket's name, for grouping (basket before item). */
  group: string;
  itemName: string;
  /** Planned in the month of the date (active, not closed for the month). */
  planned: boolean;
  /** Retired by the month of the date: tagged "Retired", still listed. */
  retired: boolean;
}

export function bucketItemKey(link: BucketItemLink | null | undefined): string {
  return link ? link.itemId : '';
}

/**
 * The inline note under the picker when the chosen item is not planned in
 * the month of the date. Saving is never blocked.
 */
export function notPlannedNote(option: Pick<BucketItemOption, 'itemName' | 'group'>, month: string): string {
  return noteFor(option.itemName, month, option.group);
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
      // Only archived baskets' items are gone (the query above).
      .filter((item) => bucketById.has(item.goalId))
      .map((item) => {
        // Planned: active in the date's month (itemLife.ts, through
        // itemOccurrence); a one-time basket only in its own month; not in
        // a basket closed for the month. Fully paid items stay planned.
        const bucket = bucketById.get(item.goalId);
        const planned = !bucket?.closedMonths?.[month] && Boolean(itemOccurrence(item, month, bucket));
        const group = bucket?.name ?? 'Basket';
        return { key: item.id, link: { bucketId: item.goalId, itemId: item.id }, label: `${group}: ${item.name}`, group, itemName: item.name, planned, retired: isRetiredBy(item, month) };
      })
      .sort((a, b) => a.group.localeCompare(b.group) || a.itemName.localeCompare(b.itemName));
    if (current && !options.some((option) => option.key === current.itemId)) {
      const item = itemsByBucket[current.bucketId]?.find((candidate) => candidate.id === current.itemId);
      const group = bucketById.get(current.bucketId)?.name ?? 'Basket';
      const itemName = item?.name ?? 'Deleted item';
      options.push({ key: current.itemId, link: { bucketId: current.bucketId, itemId: current.itemId }, label: `${group}: ${itemName}`, group, itemName, planned: false, retired: false });
    }
    return options;
  }, [itemsByBucket, buckets, categoryId, dateValue, current]);
}

/**
 * The options for a grouped, searchable select: "Planned for <Month>"
 * first, then "Not planned for <Month>", each as "Basket: Item" in the
 * usual order (basket, then item), retired items tagged.
 */
export function groupedItemOptions(options: BucketItemOption[], dateValue: string): PickerGroup[] {
  if (!dateValue) return [];
  return plannedGroups(options, dateValue.slice(0, 7), (option) => option.planned, (option) => ({ value: option.key, label: option.label, ...(option.retired ? { tag: 'Retired' } : {}) }));
}
