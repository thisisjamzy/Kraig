'use client';

// Repayments by month (owner, 20 Dec 2026; was Upcoming repayments, D16):
// every debt you owe, one month at a time with a step either way: what the
// month plans, what is paid and what is still to pay, then the lists.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLogic } from '@/src/logic/debtRepaymentMonths/useLogic';
import type { RepaymentMonth, RepaymentRow } from '@/src/viewmodels/debtRepaymentMonths';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';
import own from './DebtsUpcoming.module.css';

function Rows({ title, total, rows }: { title: string; total: number; rows: RepaymentRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className={styles.monthHead}>
        <span>{title}</span>
        <span>{formatMoney(total)}</span>
      </h2>
      <div className={styles.band} style={{ marginTop: 'var(--space-sm)' }}>
        {rows.map((r) => (
          <Link key={r.key} href={`/debts/${encodeURIComponent(r.debtId)}`} className={styles.row}>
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
  );
}

export function DebtsUpcomingScreen({ month }: { month: string }) {
  const { view, loading, error, prev, next } = useLogic(month);
  return <DebtsUpcomingView view={view} loading={loading} error={error} onPrev={prev} onNext={next} />;
}

/** The page from its month (also on /dev/debts/phone?screen=D16 with sample data). */
export function DebtsUpcomingView({ view, loading = false, error = null, onPrev, onNext }: { view: RepaymentMonth; loading?: boolean; error?: string | null; onPrev: () => void; onNext: () => void }) {
  const router = useRouter();
  const empty = view.paidRows.length === 0 && view.toPayRows.length === 0;
  return (
    <div className={styles.page}>
      <TopBar title="Repayments" fallback="/debts" />
      <ScreenState loading={loading} error={error ? 'Could not load your repayments.' : null} onRetry={() => router.refresh()} />
      {!loading && !error && (
        <>
          <div className={own.stepper}>
            <button type="button" className={styles.circle} onClick={onPrev} disabled={!view.prev} aria-label="Month before">
              <ChevronLeft size={20} />
            </button>
            <h2 className={own.month} aria-live="polite">
              {view.label}
            </h2>
            <button type="button" className={styles.circle} onClick={onNext} disabled={!view.next} aria-label="Month after">
              <ChevronRight size={20} />
            </button>
          </div>
          <dl className={own.figures}>
            <div>
              <dt>Planned</dt>
              <dd>{formatMoney(view.planned)}</dd>
            </div>
            <div>
              <dt>Paid</dt>
              <dd>{formatMoney(view.paid)}</dd>
            </div>
            <div>
              <dt>To pay</dt>
              <dd>{formatMoney(view.toPay)}</dd>
            </div>
          </dl>
          {empty && <p className={`${styles.label} ${styles.inset}`}>No repayments in {view.label}.</p>}
          <Rows title="Still to pay" total={view.toPay} rows={view.toPayRows} />
          <Rows title="Paid" total={view.paid} rows={view.paidRows} />
        </>
      )}
    </div>
  );
}
