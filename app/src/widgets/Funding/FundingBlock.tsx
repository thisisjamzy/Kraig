'use client';

// Budget's Funding section (brief "income links", 7 Dec 2026, Part 3): one
// row per income line active in the month, with what it is expected to
// bring in, what is planned from it, and what is not yet planned (or
// over-planned), and a thin bar of the plan by type. A row opens the
// income line panel. The last row totals the planned outflow with no income
// line and opens the list of those items. Until anything is linked, it
// offers the Link items helper once.

import Link from 'next/link';
import type { FundingView } from '@/src/shared/budget/funding';
import { typeSplit } from '@/src/shared/budget/funding';
import { useDismissedCard } from '@/src/shared/hooks/useDismissedCard';
import { formatAmountValue } from '@/src/widgets/Database/format';
import styles from './Funding.module.css';

export function FundingBlock({ view, month, currency }: { view: FundingView; month: string; currency: string }) {
  const offer = useDismissedCard('linkIncomes', !view.inUse && view.rows.length ? { key: 'linkIncomes' } : null);
  if (!view.rows.length && view.unfunded <= 0.5) return null;
  if (!view.inUse) {
    if (offer.hidden) return null;
    return (
      <section aria-label="Funding" className={styles.section}>
        <h2 className={styles.title}>Funding · {currency}</h2>
        <p className={styles.sentence}>Link each item to the income that pays for it, to see what every income&apos;s money is planned for.</p>
        <div className={styles.actionsRow}>
          <Link className={styles.button} data-primary href="/settings/link-incomes">
            Link items to incomes
          </Link>
          <button type="button" className={styles.button} onClick={() => offer.dismiss('Hidden. The helper stays in Settings, Tools.')}>
            Not now
          </button>
        </div>
      </section>
    );
  }
  const fmt = (n: number) => formatAmountValue(n);
  return (
    <section aria-label="Funding" style={{ marginTop: 16 }}>
      <h2 className={styles.title} style={{ marginBottom: 8 }}>
        Funding · {currency}
      </h2>
      <div className={styles.table} role="table" aria-label="What each income pays for">
        <div className={`${styles.row} ${styles.head}`} role="row">
          <span role="columnheader">Income</span>
          <span role="columnheader" className={styles.figure}>
            Expected
          </span>
          <span role="columnheader" className={styles.figure}>
            Planned
          </span>
          <span role="columnheader" className={styles.figure}>
            Not yet planned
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
              {r.free < -0.5 ? `${fmt(-r.free)} over` : fmt(r.free)}
            </span>
            <span className={styles.bar} aria-hidden>
              <span className={styles.stack} style={{ display: 'flex', width: '100%', height: '100%', background: 'transparent' }}>
                {typeSplit(r).map((s) => (
                  <span key={s.key} data-key={s.key} style={{ width: `${s.percent}%` }} />
                ))}
              </span>
            </span>
          </Link>
        ))}
        {view.unfunded > 0.5 && (
          <Link className={styles.row} role="row" href={`/baskets?unfunded=1&month=${month}`}>
            <span className={styles.name} role="cell">
              <span>Not linked</span>
              <small>
                {view.unfundedItems.length} {view.unfundedItems.length === 1 ? 'item' : 'items'}: {view.unfundedItems.slice(0, 3).map((i) => i.name).join(', ')}
                {view.unfundedItems.length > 3 ? ' and more' : ''}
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
