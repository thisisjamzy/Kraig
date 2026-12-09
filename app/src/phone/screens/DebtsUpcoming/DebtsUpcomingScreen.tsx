'use client';

// Upcoming repayments (docs/screens/debts/phone D16): every debt you owe,
// the next six months grouped by month with each month's total; overdue
// ones first, in this month.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { useLogic } from '@/src/logic/debtsList/useLogic';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';

export function DebtsUpcomingScreen() {
  const router = useRouter();
  const { upcoming, loading, error } = useLogic();
  return (
    <div className={styles.page}>
      <TopBar title="Upcoming repayments" fallback="/debts" />
      <ScreenState loading={loading} error={error ? 'Could not load your repayments.' : null} onRetry={() => router.refresh()} />
      {!loading && !error && upcoming.length === 0 && <p className={`${styles.label} ${styles.inset}`}>Nothing planned in the next six months.</p>}
      {upcoming.map((m) => (
        <section key={m.key} aria-label={m.label}>
          <h2 className={styles.monthHead}>
            <span>{m.label}</span>
            <span>{formatMoney(m.total)}</span>
          </h2>
          <div className={styles.band} style={{ marginTop: 'var(--space-sm)' }}>
            {m.rows.map((r) => (
              <Link key={`${r.debtId}-${r.date.getTime()}`} href={`/debts/${encodeURIComponent(r.debtId)}`} className={styles.row}>
                <span className={styles.rowText}>
                  <span className={styles.rowName}>{r.name}</span>
                  <span className={styles.rowLine}>{r.line}</span>
                </span>
                <span className={styles.rowAmount}>{formatMoney(r.amount)}</span>
                <ChevronRight size={18} className={styles.chevron} />
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
