'use client';

// Repayments by month on web and tablet (owner, 20 Dec 2026): a month with
// a step either way, what it plans, what is paid and what is still to pay,
// then one table, still to pay first. A row opens the debt.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { useLogic } from '@/src/logic/debtRepaymentMonths/useLogic';
import type { RepaymentMonth } from '@/src/viewmodels/debtRepaymentMonths';
import { TopBarTitle } from '@/src/widgets/AppShell/TopBarSlot';
import { useBreadcrumb } from '@/src/widgets/AppShell/breadcrumb';
import { DataTable, type Column } from '@/src/widgets/Debts/DataTable';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import styles from './DebtsWeb.module.css';
import own from './DebtsWebRepayments.module.css';

const COLUMNS: Column[] = [
  { key: 'debt', label: 'Debt', width: 'minmax(0, 1fr)' },
  { key: 'state', label: 'Status', width: '220px' },
  { key: 'amount', label: 'Amount', width: '140px', amount: true },
];

export function DebtsWebRepaymentsScreen({ month }: { month: string }) {
  const { view, loading, error, prev, next } = useLogic(month);
  return <DebtsWebRepaymentsView view={view} loading={loading} error={error} onPrev={prev} onNext={next} />;
}

/** The page from its month (also on /dev/debts/web with sample data). */
export function DebtsWebRepaymentsView({ view, loading = false, error = null, onPrev, onNext }: { view: RepaymentMonth; loading?: boolean; error?: string | null; onPrev: () => void; onNext: () => void }) {
  const router = useRouter();
  useBreadcrumb([
    { label: 'Money', href: '/home' },
    { label: 'Debts', href: '/debts' },
    { label: 'Repayments', href: '/debts/upcoming' },
  ]);
  const rows = [...view.toPayRows, ...view.paidRows];

  return (
    <div className={styles.page}>
      <TopBarTitle>
        <div className={styles.titleBlock}>
          <div className={styles.crumbs}>
            <Link href="/debts">
              <ArrowLeft size={14} aria-hidden /> Debts
            </Link>
          </div>
          <h1>Repayments</h1>
        </div>
      </TopBarTitle>
      <ScreenState loading={loading} error={error ? 'Could not load your repayments.' : null} />
      {!loading && !error && (
        <section className={styles.main} aria-label={`Repayments in ${view.label}`}>
          <div className={own.stepper}>
            <button type="button" onClick={onPrev} disabled={!view.prev} aria-label="Month before">
              <ChevronLeft size={18} />
            </button>
            <h2 aria-live="polite">{view.label}</h2>
            <button type="button" onClick={onNext} disabled={!view.next} aria-label="Month after">
              <ChevronRight size={18} />
            </button>
          </div>
          <dl className={own.figures}>
            <div className={styles.card}>
              <dt>Planned</dt>
              <dd>{formatMoney(view.planned)}</dd>
            </div>
            <div className={styles.card}>
              <dt>Paid</dt>
              <dd>{formatMoney(view.paid)}</dd>
            </div>
            <div className={styles.card}>
              <dt>Still to pay</dt>
              <dd>{formatMoney(view.toPay)}</dd>
            </div>
          </dl>
          {rows.length === 0 ? (
            <div className={`${styles.card} ${styles.empty}`}>No repayments in {view.label}.</div>
          ) : (
            <DataTable
              label={`Repayments in ${view.label}`}
              columns={COLUMNS}
              rows={rows.map((r) => ({
                key: r.key,
                onClick: () => router.push(`/debts/${encodeURIComponent(r.debtId)}`),
                cells: {
                  debt: <span className={styles.name}>{r.name}</span>,
                  state: (
                    <span className={styles.sub} data-tone={r.tone === 'paid' ? 'green' : r.tone === 'late' ? 'late' : undefined}>
                      {r.line}
                    </span>
                  ),
                  amount: <span className={styles.amount}>{formatMoney(r.amount)}</span>,
                },
              }))}
            />
          )}
        </section>
      )}
    </div>
  );
}
