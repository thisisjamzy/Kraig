'use client';

// "What this pays for" (brief "funding and planned debt", 1.2.3 and 3.3.2):
// for one income line in one month, every basket it funds (and any item
// moved onto it on its own) with its planned amount, then the totals
// sentence, a warning when more is assigned than the line brings in, and
// "Fund a basket from this". Used on the income line's panel and on a
// planned debt's page.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import { fundingSentence } from '@/src/shared/budget/funding';
import { updateBucketFields } from '@/src/shared/firestore/bucketBudget';
import { formatAmountValue } from '@/src/widgets/Database/format';
import { showToast } from '@/src/widgets/Toast/Toast';
import styles from './Funding.module.css';

export function FundingUses({
  lineId,
  month,
  title = 'What this pays for',
  words,
}: {
  lineId: string;
  month: string;
  title?: string;
  /** The sentence's words, e.g. a planned debt says "Planned uses". */
  words?: { lead?: string };
}) {
  const { user } = useFirebaseUser();
  const f = useFundingLines(month);
  const row = f.view.rows.find((r) => r.lineId === lineId) ?? null;
  const lineName = f.nameOf(lineId) ?? 'This line';
  const [picking, setPicking] = useState('');
  const fmt = (n: number) => formatAmountValue(n);
  // Baskets it could fund: outflow baskets not funded by it yet.
  const candidates = useMemo(
    () => f.data.buckets.filter((b) => !b.archived && b.type !== 'Income' && !b.managed && b.fundingLineId !== lineId).sort((a, b) => a.name.localeCompare(b.name)),
    [f.data.buckets, lineId]
  );

  async function fund(bucketId: string) {
    if (!user || !bucketId) return;
    const bucket = f.bucketsById.get(bucketId);
    try {
      await updateBucketFields(user.uid, bucketId, { fundingLineId: lineId });
      showToast(`${bucket?.name ?? 'The basket'} is now funded by ${lineName}`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not change the funding.');
    } finally {
      setPicking('');
    }
  }

  if (f.loading) return null;
  const expected = row?.expected ?? 0;
  const assigned = row?.assigned ?? 0;
  const sentence = words?.lead
    ? (() => {
        const free = expected - assigned;
        return {
          text: `${words.lead}: ${fmt(assigned)} of ${fmt(expected)}.${free > 0.5 ? ` ${fmt(free)} not assigned.` : ''}`,
          warning: free < -0.5 ? `Assigned ${fmt(-free)} more than this line brings in.` : null,
        };
      })()
    : fundingSentence({ name: lineName, expected, assigned }, fmt);

  return (
    <section className={styles.section} aria-label={title}>
      <h3 className={styles.title}>{title}</h3>
      {row && row.uses.length > 0 ? (
        <ul className={styles.uses}>
          {row.uses.map((u) => (
            <li key={`${u.bucketId}-${u.itemId ?? 'basket'}`}>
              <Link className={styles.useName} href={u.itemId ? `/budget/item/${u.bucketId}/${u.itemId}?month=${month}` : `/budget/basket/${u.bucketId}?month=${month}`}>
                {u.itemId ? `${u.bucketName}: ${u.name}` : u.name}
              </Link>
              <span className={styles.useAmount}>{fmt(u.amount)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>Nothing is funded by {lineName} this month yet.</p>
      )}
      <p className={styles.sentence}>{sentence.text}</p>
      {sentence.warning && <p className={styles.warning}>{sentence.warning}</p>}
      {candidates.length > 0 && (
        <label className={styles.fund}>
          <span className={styles.fundLabel}>Fund a basket from this</span>
          <select className={styles.select} value={picking} onChange={(e) => void fund(e.target.value)}>
            <option value="">Choose a basket</option>
            {candidates.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.fundingLineId ? ` (now ${f.nameOf(b.fundingLineId)})` : ''}
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}
