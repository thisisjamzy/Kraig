'use client';

// Budget's Funding section (brief "funding and planned debt", 1.3): per
// income line planned in the month, what it brings in, what is assigned to
// it and what is free (or short), with a thin bar of assigned against
// expected; over-assigned rows sit on the warning background. The last row
// totals planned outflow with no funding source and links to those
// baskets. Hidden until the household funds a basket at all.

import Link from 'next/link';
import type { FundingView } from '@/src/shared/budget/funding';
import { formatAmountValue } from '@/src/widgets/Database/format';
import styles from './Funding.module.css';

export function FundingBlock({ view, month, currency }: { view: FundingView; month: string; currency: string }) {
  if (!view.inUse || (!view.rows.length && view.unfunded <= 0.5)) return null;
  const fmt = (n: number) => formatAmountValue(n);
  return (
    <section aria-label="Funding" style={{ marginTop: 16 }}>
      <h2 className={styles.title} style={{ marginBottom: 8 }}>
        Funding · {currency}
      </h2>
      <div className={styles.table} role="table" aria-label="What each income line pays for">
        <div className={`${styles.row} ${styles.head}`} role="row">
          <span role="columnheader">Income line</span>
          <span role="columnheader" className={styles.figure}>
            Expected
          </span>
          <span role="columnheader" className={styles.figure}>
            Assigned
          </span>
          <span role="columnheader" className={styles.figure}>
            Free or short
          </span>
        </div>
        {view.rows.map((r) => (
          <Link key={r.lineId} className={styles.row} role="row" data-over={r.over || undefined} href={`/budget/item/${r.bucketId}/${r.lineId}?month=${month}`}>
            <span className={styles.name} role="cell">
              <span>{r.name}</span>
              <small>
                {r.bucketName}
                {r.subtype === 'debt_financing' ? <span className={styles.debtTag}> · Debt financing</span> : null}
              </small>
            </span>
            <span className={styles.figure} role="cell">
              {fmt(r.expected)}
            </span>
            <span className={styles.figure} role="cell">
              {fmt(r.assigned)}
            </span>
            <span className={styles.figure} role="cell" data-tone={r.free < -0.5 ? 'short' : undefined}>
              {r.free < -0.5 ? `${fmt(-r.free)} short` : `${fmt(r.free)} free`}
            </span>
            <span className={styles.bar} aria-hidden>
              <span data-over={r.over || undefined} style={{ width: `${Math.round(Math.min(1, r.expected > 0 ? r.assigned / r.expected : r.assigned > 0 ? 1 : 0) * 100)}%` }} />
            </span>
          </Link>
        ))}
        {view.unfunded > 0.5 && (
          <Link className={styles.row} role="row" href={`/baskets?unfunded=1&month=${month}`}>
            <span className={styles.name} role="cell">
              <span>No funding source</span>
              <small>
                {view.unfundedBuckets.length} {view.unfundedBuckets.length === 1 ? 'basket' : 'baskets'}: {view.unfundedBuckets.slice(0, 3).map((b) => b.bucketName).join(', ')}
                {view.unfundedBuckets.length > 3 ? ' and more' : ''}
              </small>
            </span>
            <span className={styles.figure} role="cell" />
            <span className={styles.figure} role="cell">
              {fmt(view.unfunded)}
            </span>
            <span className={styles.figure} role="cell" />
          </Link>
        )}
      </div>
    </section>
  );
}
