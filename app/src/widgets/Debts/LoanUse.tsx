'use client';

// What a loan was planned to pay for against what has been paid, once it
// came in (src/viewmodels/loanUse.ts). One card on the phone and web debt
// pages: three tiles, then each basket with its items, planned and paid.

import Link from 'next/link';
import type { LoanUse } from '@/src/viewmodels/loanUse';
import { formatMoney } from '@/src/widgets/Money/Money';
import styles from './LoanUse.module.css';

export function LoanUseCard({ use, variant = 'web' }: { use: LoanUse; variant?: 'phone' | 'web' }) {
  return (
    <section className={styles.card} data-variant={variant} aria-label="Planned and spent">
      <h2 className={styles.title}>Planned and spent</h2>
      <dl className={styles.tiles}>
        {use.tiles.map((t) => (
          <div key={t.label}>
            <dt>{t.label}</dt>
            <dd>{t.value}</dd>
            <dd className={styles.tileSub}>{t.sub}</dd>
          </div>
        ))}
      </dl>
      {use.groups.map((g) => (
        <div key={g.bucketId} className={styles.group}>
          <Link href={`/budget/basket/${encodeURIComponent(g.bucketId)}`} className={styles.groupHead}>
            <span className={styles.dot} data-tone={g.tone} aria-hidden />
            <span className={styles.groupName}>{g.name}</span>
            <span className={styles.money}>
              {formatMoney(g.spent)} <span className={styles.of}>of {formatMoney(g.planned)}</span>
            </span>
          </Link>
          {g.items.map((i) => (
            <div key={i.key} className={styles.item}>
              <span className={styles.itemText}>
                <span>{i.name}</span>
                <span className={styles.itemLine} data-over={i.over || undefined}>
                  {i.line}
                </span>
              </span>
              <span className={styles.money}>{formatMoney(i.planned)}</span>
            </div>
          ))}
        </div>
      ))}
      {use.notPlanned > 0.005 && (
        <p className={styles.note}>
          {formatMoney(use.notPlanned)} of what came in was not planned for anything.
        </p>
      )}
    </section>
  );
}
