'use client';

// Closed debts on web and tablet (docs/screens/debts/web W1C): tabs All,
// Paid off, Forgiven or cancelled, Did not happen; the table with how
// each one closed, when, and the amount. A row opens the debt.

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useLogic } from '@/src/logic/debtsList/useLogic';
import { TopBarTitle } from '@/src/widgets/AppShell/TopBarSlot';
import { useBreadcrumb } from '@/src/widgets/AppShell/breadcrumb';
import { DataTable, type Column } from '@/src/widgets/Debts/DataTable';
import { ListTabs } from '@/src/widgets/Debts/Tabs';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { closedWeb, type ClosedFilter } from '@/src/viewmodels/debtsWeb';
import type { ClosedKind, DebtFigures } from '@/src/viewmodels/debtsPage';
import { DebtNameCell, TwoLines } from './DebtsWebListScreen';
import styles from './DebtsWeb.module.css';

const TABS: { value: ClosedFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'paid', label: 'Paid off' },
  { value: 'settled', label: 'Forgiven or cancelled' },
  { value: 'not_happened', label: 'Did not happen' },
];

const COLUMNS: Column[] = [
  { key: 'debt', label: 'Debt', width: 'minmax(0, 1fr)' },
  { key: 'how', label: 'How it closed', width: '200px' },
  { key: 'on', label: 'Closed on', width: '140px' },
  { key: 'amount', label: 'Amount', width: '130px', amount: true },
];

export function DebtsWebClosedScreen({ kind }: { kind?: ClosedKind | null }) {
  const v = useLogic();
  return <DebtsWebClosedView figures={v.figures} loading={v.loading} error={v.error} kind={kind} />;
}

/** The page from its figures (also on /dev/debts/web with sample data). */
export function DebtsWebClosedView({ figures, loading, error, kind }: { figures: DebtFigures[]; loading: boolean; error: string | null; kind?: ClosedKind | null }) {
  const router = useRouter();
  const [tab, setTab] = useState<ClosedFilter>(kind ?? 'all');
  useBreadcrumb([
    { label: 'Money', href: '/home' },
    { label: 'Debts', href: '/debts' },
    { label: 'Closed', href: '/debts/closed' },
  ]);
  const all = useMemo(() => closedWeb(figures, 'all', formatMoney), [figures]);
  const rows = tab === 'all' ? all : all.filter((r) => r.kind === tab);

  return (
    <div className={styles.page}>
      <TopBarTitle>
        <div className={styles.titleBlock}>
          <div className={styles.crumbs}>
            <Link href="/debts">
              <ArrowLeft size={14} aria-hidden /> Debts
            </Link>
          </div>
          <h1>Closed debts</h1>
          <p>Debts that are paid off, forgiven, cancelled or did not happen</p>
        </div>
      </TopBarTitle>
      <ScreenState loading={loading} error={error} />
      {!loading && !error && (
        <section className={styles.main} aria-label="Closed debts">
          <div className={styles.sectionHead}>
            <h2>{all.length} closed</h2>
            <ListTabs options={TABS} value={tab} onChange={setTab} variant="web" label="How they closed" />
          </div>
          {rows.length === 0 ? (
            <div className={`${styles.card} ${styles.empty}`}>{all.length === 0 ? 'No closed debts yet. Debts land here once they are paid off or settled.' : 'None closed this way.'}</div>
          ) : (
            <DataTable
              label="Closed debts"
              columns={COLUMNS}
              rows={rows.map((r) => ({
                key: r.id,
                onClick: () => router.push(`/debts/${encodeURIComponent(r.id)}`),
                cells: {
                  debt: <DebtNameCell ring={r.ring} name={r.name} sub={r.sub} />,
                  how: <TwoLines cell={r.how} />,
                  on: <span className={styles.value}>{r.closedOn}</span>,
                  amount: <span className={styles.amount}>{r.amount}</span>,
                },
              }))}
            />
          )}
        </section>
      )}
    </div>
  );
}
