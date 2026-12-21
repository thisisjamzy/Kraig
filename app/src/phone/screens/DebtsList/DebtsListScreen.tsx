'use client';

// The phone Debts list (docs/screens/debts/phone D01, D01b, D01c, D01d,
// D02): the summary card, the closed rows, Your debts in three tabs (up
// to 5 rows, then See all) and the Add a debt sheet. Words and order come
// from src/viewmodels/debtsPage.ts through src/logic/debtsList.

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, ChevronRight, MoreHorizontal, Plus } from 'lucide-react';
import { useLogic } from '@/src/logic/debtsList/useLogic';
import { DebtRing } from '@/src/widgets/Debts/DebtRing';
import { ListTabs } from '@/src/widgets/Debts/Tabs';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import type { DebtsPage, DebtsTab } from '@/src/viewmodels/debtsPage';
import { DebtRowLink, MenuRow, TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';

const TABS: { value: DebtsTab; label: string }[] = [
  { value: 'owe', label: 'Owe' },
  { value: 'owed', label: 'Owed' },
  { value: 'planned', label: 'Planned' },
  { value: 'paid', label: 'Paid' },
];
const UNIT: Record<string, string> = { left: 'left', 'to come': 'to come', expected: 'expected', repaid: 'repaid' };
const EMPTY: Record<DebtsTab, string> = { owe: 'Nothing you owe right now.', owed: 'Nobody owes you money right now.', planned: 'No planned debts.', paid: 'No debts paid off yet.' };
const short = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).replace('Sept', 'Sep');

export function AddDebtSheet({ onClose }: { onClose: () => void }) {
  return (
    <Modal sheet title="Add a debt" onClose={onClose}>
      <div className={styles.menu}>
        <MenuRow href="/debts/new" icon={<ArrowDown size={18} />} tone="purple" title="I owe money" sub="A loan you took or a bill you are paying off" />
        <MenuRow href="/debts/new?direction=owed" icon={<ArrowUp size={18} />} tone="green" title="Someone owes me" sub="Money you lent to a person or business" />
        <MenuRow href="/debts/plan-new" icon={<MoreHorizontal size={18} />} tone="blue" title="Plan a debt" sub="A loan you expect but have not received yet" />
        <button type="button" className={styles.cancel} onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

export function DebtsListScreen() {
  const router = useRouter();
  const { page, archivedCount, loading, error } = useLogic();
  if (loading || error) {
    return (
      <div className={styles.page}>
        <TopBar big title="Debts" fallback="/home" />
        <ScreenState loading={loading} error={error ? 'Could not load your debts.' : null} onRetry={() => router.refresh()} />
      </div>
    );
  }
  return <DebtsListView page={page} archivedCount={archivedCount} />;
}

/** The list itself, from its page model (also on /dev/debts with sample data). */
export function DebtsListView({ page, archivedCount = 0, initialTab = 'owe' }: { page: DebtsPage; archivedCount?: number; initialTab?: DebtsTab }) {
  const [tab, setTab] = useState<DebtsTab>(initialTab);
  const [adding, setAdding] = useState(false);

  const add = (
    <button type="button" className={styles.add} onClick={() => setAdding(true)} aria-label="Add a debt">
      <Plus size={22} strokeWidth={2.25} />
    </button>
  );

  if (page.empty && archivedCount === 0) {
    return (
      <div className={styles.page}>
        <TopBar big title="Debts" fallback="/home" right={add} />
        <div className={styles.empty}>
          <span className={styles.emptyCircle} aria-hidden />
          <h2 className={styles.emptyTitle}>Nothing owed either way</h2>
          <p className={styles.emptyText}>Record money you owe or money someone owes you, and Dreda shows how close you are to clearing it.</p>
          <div className={styles.stack}>
            <button type="button" className={styles.primary} onClick={() => setAdding(true)}>
              Record a debt
            </button>
            <Link href="/debts/plan-new" className={styles.tonal}>
              Plan a debt
            </Link>
          </div>
        </div>
        {adding && <AddDebtSheet onClose={() => setAdding(false)} />}
      </div>
    );
  }

  const { summary, closed } = page;
  const rows = page.tabs[tab];
  // Paid off has its own tab (Paid); the rest close here.
  const closedRows = [
    { kind: 'settled', label: 'Forgiven or cancelled', count: closed.settled },
    { kind: 'not_happened', label: 'Did not happen', count: closed.notHappened },
    { kind: 'archived', label: 'Archived', count: archivedCount },
  ].filter((r) => r.count > 0);

  return (
    <div className={styles.page}>
      <TopBar big title="Debts" fallback="/home" right={add} />

      <section className={styles.card} aria-label="What you owe">
        <div className={styles.summaryTop}>
          <DebtRing size={76} share={summary.share} state="active" label={`${summary.percent}% paid`}>
            <span className={styles.ringPercent}>{summary.percent}%</span>
          </DebtRing>
          <div>
            <p className={styles.label}>You owe</p>
            <p className={styles.bigAmount}>{formatMoney(summary.owe)}</p>
            <p className={styles.label}>
              Paid {formatMoney(summary.paid)} of {formatMoney(summary.total)}
            </p>
          </div>
        </div>
        {summary.next && (
          <Link href="/debts/upcoming" className={styles.summaryLine}>
            <span>Next</span>
            <span>
              {formatMoney(summary.next.amount)} to {summary.next.to} on {short(summary.next.date)}
            </span>
            <ChevronRight size={18} className={styles.chevron} />
          </Link>
        )}
        <Link href="/debts/upcoming" className={styles.summaryLine}>
          <span>Repayments</span>
          <span>Paid and planned, by month</span>
          <ChevronRight size={18} className={styles.chevron} />
        </Link>
        {summary.owed.amount > 0 && (
          <button type="button" className={styles.summaryLine} onClick={() => setTab('owed')}>
            <span>Owed to you</span>
            <span>
              {formatMoney(summary.owed.amount)} from {summary.owed.people} {summary.owed.people === 1 ? 'person' : 'people'}
            </span>
            <ChevronRight size={18} className={styles.chevron} />
          </button>
        )}
      </section>

      {closedRows.length > 0 && (
        <nav className={styles.cardFlush} aria-label="Closed debts">
          {closedRows.map((r) => (
            <Link key={r.kind} href={`/debts/closed?kind=${r.kind}`} className={styles.cardRow}>
              <span>{r.label}</span>
              <span className={styles.count}>{r.count}</span>
              <ChevronRight size={16} className={styles.chevron} />
            </Link>
          ))}
        </nav>
      )}

      <div>
        <div className={`${styles.sectionHead} ${styles.sectionHeadWrap}`}>
          <h2 className={styles.sectionTitle}>Your debts</h2>
          <ListTabs options={TABS} value={tab} onChange={setTab} variant="phone" label="Your debts" />
        </div>
        <div className={styles.band} style={{ marginTop: 'var(--space-md)' }}>
          {rows.length === 0 && (
            <p className={styles.rowLine} style={{ padding: 'var(--space-lg) 0' }}>
              {EMPTY[tab]}
            </p>
          )}
          {rows.slice(0, 5).map((r) => (
            <DebtRowLink key={r.id} row={{ ...r, unit: UNIT[r.unit] }} />
          ))}
          {rows.length > 0 && (
            <Link href={`/debts/list?tab=${tab}`} className={styles.seeAll}>
              See all
            </Link>
          )}
        </div>
      </div>

      {adding && <AddDebtSheet onClose={() => setAdding(false)} />}
    </div>
  );
}
