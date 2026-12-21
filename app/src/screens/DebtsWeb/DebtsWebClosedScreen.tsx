'use client';

// Closed debts on web and tablet (docs/screens/debts/web W1C): tabs All,
// Paid off, Forgiven or cancelled, Did not happen, Archived; the table
// with how each one closed, when, and the amount. A row opens the debt;
// an archived one has Restore (owner, 21 Dec 2026).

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
import { archivedRows, type ArchivedDebt, type ClosedKind, type DebtFigures } from '@/src/viewmodels/debtsPage';
import { showToast } from '@/src/widgets/Toast/Toast';
import { DebtNameCell, TwoLines } from './DebtsWebListScreen';
import styles from './DebtsWeb.module.css';

const TABS: { value: ClosedFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'paid', label: 'Paid off' },
  { value: 'settled', label: 'Forgiven or cancelled' },
  { value: 'not_happened', label: 'Did not happen' },
  { value: 'archived', label: 'Archived' },
];

const ARCHIVED_COLUMNS: Column[] = [
  { key: 'debt', label: 'Debt', width: 'minmax(0, 1fr)' },
  { key: 'amount', label: 'Amount', width: '130px', amount: true },
  { key: 'restore', label: '', width: '120px', align: 'end' },
];

const COLUMNS: Column[] = [
  { key: 'debt', label: 'Debt', width: 'minmax(0, 1fr)' },
  { key: 'how', label: 'How it closed', width: '200px' },
  { key: 'on', label: 'Closed on', width: '140px' },
  { key: 'amount', label: 'Amount', width: '130px', amount: true },
];

export function DebtsWebClosedScreen({ kind }: { kind?: ClosedKind | null }) {
  const v = useLogic();
  return <DebtsWebClosedView figures={v.figures} archived={v.archived} onRestore={v.restoreDebt} loading={v.loading} error={v.error} kind={kind} />;
}

/** The page from its figures (also on /dev/debts/web with sample data). */
export function DebtsWebClosedView({
  figures,
  archived = [],
  onRestore,
  loading,
  error,
  kind,
}: {
  figures: DebtFigures[];
  archived?: ArchivedDebt[];
  onRestore?: (id: string) => Promise<void>;
  loading: boolean;
  error: string | null;
  kind?: ClosedKind | null;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<ClosedFilter>(kind ?? 'all');
  useBreadcrumb([
    { label: 'Money', href: '/home' },
    { label: 'Debts', href: '/debts' },
    { label: 'Closed', href: '/debts/closed' },
  ]);
  const all = useMemo(() => closedWeb(figures, 'all', formatMoney), [figures]);
  const rows = tab === 'all' ? all : all.filter((r) => r.kind === tab);
  const archivedList = useMemo(() => archivedRows(archived, formatMoney), [archived]);
  const restore = (id: string, name: string) =>
    void onRestore?.(id).then(
      () => showToast(`${name} is back in your debts`),
      () => showToast('Could not restore this debt.')
    );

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
        </div>
      </TopBarTitle>
      <ScreenState loading={loading} error={error} />
      {!loading && !error && (
        <section className={styles.main} aria-label="Closed debts">
          <div className={styles.sectionHead}>
            <h2>{all.length} closed</h2>
            <ListTabs options={TABS} value={tab} onChange={setTab} variant="web" label="How they closed" />
          </div>
          {tab === 'archived' ? (
            archivedList.length === 0 ? (
              <div className={`${styles.card} ${styles.empty}`}>Nothing archived. Archive a debt from its page to hide it from your lists.</div>
            ) : (
              <DataTable
                label="Archived debts"
                columns={ARCHIVED_COLUMNS}
                rows={archivedList.map((r) => ({
                  key: r.id,
                  onClick: () => router.push(`/debts/${encodeURIComponent(r.id)}`),
                  cells: {
                    debt: <DebtNameCell ring={r.ring} name={r.name} sub={r.line} />,
                    amount: <span className={styles.amount}>{formatMoney(r.amount)}</span>,
                    restore: (
                      <button
                        type="button"
                        className={styles.linkButton}
                        onClick={(e) => {
                          e.stopPropagation();
                          restore(r.id, r.name);
                        }}
                      >
                        Restore
                      </button>
                    ),
                  },
                }))}
              />
            )
          ) : rows.length === 0 ? (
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
