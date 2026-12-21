'use client';

// Debts on web and tablet (docs/screens/debts/web W1, W1b; tablet T1).
// The header with Plan a debt and Add a debt; three summary cards; on the
// left "Your debts" with the tabs on the page and only the table as a
// card, Closed debts as its last row; on the right Coming up (next 30
// days) and the Debt repayments basket. Figures from src/logic/debtsList,
// shaped by src/viewmodels/debtsWeb.ts.

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { useLogic } from '@/src/logic/debtsList/useLogic';
import { TopBarActions, TopBarTitle } from '@/src/widgets/AppShell/TopBarSlot';
import { useBreadcrumb } from '@/src/widgets/AppShell/breadcrumb';
import { DataTable, type Column } from '@/src/widgets/Debts/DataTable';
import { DateTile } from '@/src/widgets/Debts/DateTile';
import { DebtRing } from '@/src/widgets/Debts/DebtRing';
import { ListTabs } from '@/src/widgets/Debts/Tabs';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { closedCounts, comingUp, webRows, webSummary, type Cell } from '@/src/viewmodels/debtsWeb';
import { ukDate, type DebtFigures, type DebtsTab } from '@/src/viewmodels/debtsPage';
import styles from './DebtsWeb.module.css';

const TABS: { value: DebtsTab; label: string }[] = [
  { value: 'owe', label: 'You owe' },
  { value: 'owed', label: 'Owed to you' },
  { value: 'planned', label: 'Planned' },
  { value: 'paid', label: 'Paid' },
];

const COLUMNS: Record<DebtsTab, Column[]> = {
  owe: [
    { key: 'debt', label: 'Debt', width: 'minmax(0, 1fr)' },
    { key: 'c0', label: 'Interest', width: '170px' },
    { key: 'c1', label: 'Next payment', width: '150px' },
    { key: 'c2', label: 'Left to pay', width: '130px', align: 'end' },
  ],
  owed: [
    { key: 'debt', label: 'Debt', width: 'minmax(0, 1fr)' },
    { key: 'c0', label: 'Interest', width: '170px' },
    { key: 'c1', label: 'Next back', width: '150px' },
    { key: 'c2', label: 'Still to come', width: '130px', align: 'end' },
  ],
  planned: [
    { key: 'debt', label: 'Debt', width: 'minmax(0, 1fr)' },
    { key: 'c0', label: 'How sure', width: '150px' },
    { key: 'c1', label: 'Expected', width: '150px' },
    { key: 'c2', label: 'Amount', width: '130px', align: 'end' },
  ],
  paid: [
    { key: 'debt', label: 'Debt', width: 'minmax(0, 1fr)' },
    { key: 'c0', label: 'Borrowed', width: '170px' },
    { key: 'c1', label: 'Paid off on', width: '150px' },
    { key: 'c2', label: 'Repaid', width: '130px', align: 'end' },
  ],
};

export function TwoLines({ cell, amount = false, onSub }: { cell: Cell; amount?: boolean; onSub?: () => void }) {
  return (
    <span className={styles.two}>
      <span className={amount ? styles.amount : styles.value} data-tone={cell.tone}>
        {cell.value}
      </span>
      {cell.sub &&
        (onSub && cell.subTone === 'link' ? (
          <button
            type="button"
            className={`${styles.sub} ${styles.linkButton}`}
            onClick={(e) => {
              e.stopPropagation();
              onSub();
            }}
          >
            {cell.sub}
          </button>
        ) : (
          <span className={styles.sub} data-tone={cell.subTone}>
            {cell.sub}
          </span>
        ))}
    </span>
  );
}

export function DebtNameCell({ ring, name, sub }: { ring: { share: number; state: Parameters<typeof DebtRing>[0]['state'] }; name: string; sub: string }) {
  return (
    <span className={styles.debtCell}>
      <DebtRing size={32} share={ring.share} state={ring.state} label={name} />
      <span className={styles.two}>
        <span className={styles.name}>{name}</span>
        <span className={styles.sub}>{sub}</span>
      </span>
    </span>
  );
}

function SummaryCard({ ring, label, amount, line, href }: { ring: ReactNode; label: string; amount: string; line: string; href?: string }) {
  const body = (
    <>
      {ring}
      <span className={styles.two}>
        <span className={styles.summaryLabel}>{label}</span>
        <span className={styles.summaryAmount}>{amount}</span>
        <span className={styles.summaryLine}>{line}</span>
      </span>
    </>
  );
  return href ? (
    <Link href={href} className={`${styles.card} ${styles.summaryCard}`}>
      {body}
    </Link>
  ) : (
    <div className={`${styles.card} ${styles.summaryCard}`}>{body}</div>
  );
}

export function DebtsWebListScreen({ initialTab = 'owe' }: { initialTab?: DebtsTab }) {
  const v = useLogic();
  return <DebtsWebListView figures={v.figures} today={v.today} closed={{ ...v.page.closed, archived: v.archivedCount }} basket={v.repaymentsBasket} loading={v.loading} error={v.error} initialTab={initialTab} />;
}

/** The page from its figures (also on /dev/debts/web with sample data). */
export function DebtsWebListView({
  figures,
  today,
  closed,
  basket,
  loading,
  error,
  initialTab = 'owe',
}: {
  figures: DebtFigures[];
  today: Date;
  closed: { paidOff: number; settled: number; notHappened: number; archived?: number };
  basket: { available: number; remaining: number } | null;
  loading: boolean;
  error: string | null;
  initialTab?: DebtsTab;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<DebtsTab>(initialTab);
  useBreadcrumb([
    { label: 'Money', href: '/home' },
    { label: 'Debts', href: '/debts' },
  ]);

  const summary = useMemo(() => webSummary(figures, formatMoney), [figures]);
  const rows = useMemo(() => webRows(tab, figures, today, formatMoney), [tab, figures, today]);
  const up = useMemo(() => comingUp(figures, today, formatMoney), [figures, today]);
  const closedLine = closedCounts({ ...closed, paidOff: 0 });
  const month = ukDate(today, { month: 'long' });

  const header = (
    <>
      <TopBarTitle>
        <div>
          <h1>Debts</h1>
        </div>
      </TopBarTitle>
      <TopBarActions>
        <Link href="/debts/plan-new" scroll={false} className={styles.outline}>
          Plan a debt
        </Link>
        <Link href="/debts/new" scroll={false} className={styles.primary}>
          <Plus size={18} strokeWidth={2.25} aria-hidden />
          Add a debt
        </Link>
      </TopBarActions>
    </>
  );

  if (loading || error) {
    return (
      <div className={styles.page}>
        {header}
        <ScreenState loading={loading} error={error} />
      </div>
    );
  }

  const tableRows = rows.map((r) => ({
    key: r.id,
    onClick: () => router.push(`/debts/${encodeURIComponent(r.id)}`),
    cells: {
      debt: <DebtNameCell ring={r.ring} name={r.name} sub={r.sub} />,
      c0: <TwoLines cell={r.cells[0]} />,
      c1: <TwoLines cell={r.cells[1]} amount={tab !== 'planned' && tab !== 'paid' && (!r.cells[1].tone || r.cells[1].tone === 'late')} onSub={() => router.push(`/debts/${encodeURIComponent(r.id)}/plan`)} />,
      c2: <TwoLines cell={r.cells[2]} amount />,
    },
  }));

  const EMPTY: Record<DebtsTab, string> = {
    owe: 'You do not owe anyone. Add a debt when you borrow.',
    owed: 'Nobody owes you money right now.',
    planned: 'No planned debts. Plan one when you expect a loan.',
    paid: 'No debts paid off yet. They move here once the last payment is in.',
  };

  return (
    <div className={styles.page}>
      {header}

      <section className={styles.summary} aria-label="Summary">
        <SummaryCard
          ring={
            <DebtRing size={64} share={summary.owe.share} state="active" label="Paid so far">
              <span className={styles.ringWord}>{summary.owe.percent}%</span>
            </DebtRing>
          }
          label="You owe"
          amount={formatMoney(summary.owe.amount)}
          line={summary.owe.line}
        />
        <SummaryCard
          ring={
            <DebtRing size={64} share={summary.owed.share} state="owed" label="Paid back so far">
              <span className={styles.ringWord}>{summary.owed.percent}%</span>
            </DebtRing>
          }
          label="Owed to you"
          amount={formatMoney(summary.owed.amount)}
          line={summary.owed.line}
        />
        <SummaryCard
          ring={
            <DebtRing size={64} share={0} state="planned" label="Expected">
              <span className={styles.ringWord}>
                {summary.planned.date
                  ? ukDate(summary.planned.date, {
                      day: 'numeric',
                      month: 'short',
                    })
                  : '–'}
              </span>
            </DebtRing>
          }
          label="Planned"
          amount={formatMoney(summary.planned.amount)}
          line={summary.planned.line}
        />
      </section>

      <div className={styles.columns}>
        <section className={styles.main} aria-label="Your debts">
          <div className={styles.sectionHead}>
            <h2>Your debts</h2>
            <ListTabs options={TABS} value={tab} onChange={setTab} variant="web" label="Which debts" />
          </div>
          {rows.length === 0 && !closedLine ? (
            <div className={`${styles.card} ${styles.empty}`}>{EMPTY[tab]}</div>
          ) : (
            <DataTable
              label={TABS.find((t) => t.value === tab)!.label}
              columns={COLUMNS[tab]}
              rows={tableRows}
              footer={
                <>
                  {rows.length === 0 && <p className={styles.tableNote}>{EMPTY[tab]}</p>}
                  {tab === 'planned' && rows.length > 0 && <p className={styles.tableNote}>Planned debts show in your forecast. They only count as money you owe once you mark them as came in.</p>}
                  {closedLine && (
                    <div className={styles.footerRow}>
                      <strong>Closed debts</strong>
                      <span>{closedLine}</span>
                      <Link href="/debts/closed">View</Link>
                    </div>
                  )}
                </>
              }
            />
          )}
        </section>

        <aside className={styles.side} data-tablet="row" aria-label="Coming up">
          <div>
            <div className={styles.sectionHead}>
              <h2>Coming up</h2>
              <Link href="/debts/upcoming" className={styles.sectionHint} data-tone="link">
                Repayments by month
              </Link>
            </div>
            <div className={`${styles.card} ${styles.listCard}`}>
              {up.rows.length === 0 && <p className={styles.empty}>Nothing due in the next 30 days.</p>}
              {up.rows.map((r) => (
                <Link key={r.key} href={`/debts/${encodeURIComponent(r.debtId)}`} className={styles.upRow}>
                  <DateTile date={r.date} tone={r.tone} />
                  <span className={styles.two}>
                    <span className={styles.name}>{r.name}</span>
                    <span className={styles.sub} data-tone={r.tone === 'overdue' ? 'late' : undefined}>
                      {r.sub}
                    </span>
                  </span>
                  <span className={styles.amount} data-tone={r.tone === 'in' ? 'green' : undefined}>
                    {r.amount}
                  </span>
                </Link>
              ))}
              {up.total > 0 && (
                <div className={styles.upTotal}>
                  <span>You pay in the next 30 days</span>
                  <span className={styles.amount}>{formatMoney(up.total)}</span>
                </div>
              )}
            </div>
          </div>
          {basket && (
            <div className={styles.note}>
              <span>
                <strong>Paid from your Debt repayments basket</strong>
                {formatMoney(basket.remaining)} of {formatMoney(basket.available)} set aside for {month}
              </span>
              <Link href="/budget/basket/debt-repayments">Open</Link>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
