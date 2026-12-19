'use client';

// Buckets — one month's buckets as a page, on every screen size: the title
// "Buckets", properties (Month as a dropdown, how many buckets of each
// type), then one database whose only tabs are the types (a bucket holds
// one type). Default view: Cards — square cards showing the properties
// chosen in View settings (name, items, need, actual of planned, progress,
// available, next due) and the one action the bucket needs along the
// bottom. One "New" button, for the current type. Each bucket opens its
// own page.

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import { useLogic, type BucketRow } from '@/src/logic/buckets/useLogic';
import { useSwipeModeSwitch } from '@/src/shared/hooks/useSwipeModeSwitch';
import { FLOW_LABEL, FLOW_NOUN, FLOW_TYPES, type FlowType } from '@/src/shared/budget/flow';
import { Database } from '@/src/widgets/Database/Database';
import { NotionPage } from '@/src/widgets/Database/NotionPage';
import { TopBarControls } from '@/src/widgets/AppShell/TopBarSlot';
import { MonthPicker } from '@/src/widgets/Database/MonthPicker';
import { TypeTabs } from '@/src/widgets/Database/TypeTabs';
import { formatAmountValue } from '@/src/widgets/Database/format';
import type { ColumnDef } from '@/src/widgets/Database/types';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { FLOW_ICON } from '@/src/screens/BudgetMonth/BudgetMonthPage';
import { useFlowLinks } from '@/src/screens/Planning/PlanningParts';
import bm from '@/src/screens/BudgetMonth/BudgetMonth.module.css';
import styles from './BucketsScreen.module.css';
import { ReceiptPanel } from '@/src/screens/PlanningBucket/ReceiptPanel';
import { useFormLink } from '@/src/shared/navigation/useFormLink';
import { useArchiveBasket } from '@/src/widgets/ArchiveBasket/ArchiveBasket';
import { Archive } from 'lucide-react';

// Kept here for the screens that already import it from this file.
export { formatAmount } from '@/src/viewmodels/format';

const STATUSES = ['On track', 'Expected', 'Paid', 'Received', 'Saved', 'Moved', 'Overdue', 'Missed', 'Late', 'Over plan', 'Leftover', 'Not planned this month'];

function bucketColumns(type: FlowType, month: string): ColumnDef<BucketRow>[] {
  const actual = type === 'Income' ? 'Received' : type === 'Savings' ? 'Saved' : type === 'Transfer' ? 'Moved' : 'Spent';
  const need = type === 'Expense' || type === 'Savings';
  return [
    {
      id: 'name',
      label: 'Name',
      type: 'text',
      width: 260,
      value: (r) => r.name,
      render: (r) => {
        const Icon = FLOW_ICON[r.type as FlowType];
        return (
          <Link className={styles.nameCell} href={`/budget/basket/${r.id}?month=${month}`}>
            <span className={styles.nameIcon} aria-hidden>
              {Icon ? <Icon size={18} strokeWidth={2} /> : null}
            </span>
            <span className={styles.nameText}>
              <span className={styles.nameTitle}>
                {r.name}
              </span>
              <span className={styles.nameSub}>
                {r.itemCount} {r.itemCount === 1 ? 'item' : 'items'}
              </span>
            </span>
          </Link>
        );
      },
    },
    { id: 'items', label: 'Items', type: 'number', width: 80, value: (r) => r.itemCount, calc: 'sum', onCard: true },
    ...(need
      ? [
          {
            id: 'need',
            label: 'Need',
            type: 'select' as const,
            width: 120,
            onCard: true,
            value: (r: BucketRow) => r.summary?.topNeed ?? null,
            options: [
              { value: 'must', label: 'Must have' },
              { value: 'nice', label: 'Nice to have' },
            ],
          },
        ]
      : []),
    {
      id: 'progressText',
      label: `${actual} of planned`,
      type: 'text',
      width: 200,
      onCard: true,
      noQuery: true,
      value: (r) => (r.planned > 0 ? `${formatAmountValue(r.actual)} of ${formatAmountValue(r.planned)} this month` : 'Not planned this month'),
      // Every basket is listed; one with no plan this month says so, quietly (brief 19 Dec 2026).
      render: (r) =>
        r.planned > 0 ? (
          <span className={styles.figure}>
            {formatAmountValue(r.actual)} <span>of {formatAmountValue(r.planned)} this month</span>
          </span>
        ) : (
          <span className={styles.notPlanned}>Not planned this month</span>
        ),
    },
    { id: 'planned', label: type === 'Income' ? 'Expected' : 'Planned', type: 'currency', width: 130, value: (r) => r.planned, calc: 'sum', hidden: true },
    { id: 'actual', label: actual, type: 'currency', width: 130, value: (r) => r.actual, calc: 'sum', hidden: true, tone: (r) => (type !== 'Income' && r.actual > r.planned + 0.5 ? 'bad' : undefined) },
    {
      id: 'left',
      label: type === 'Income' ? 'To come' : type === 'Savings' ? 'Still to save' : type === 'Transfer' ? 'Still to move' : 'Available',
      type: 'currency',
      width: 130,
      onCard: true,
      value: (r) => (type === 'Income' ? Math.max(0, r.left) : r.left),
      calc: 'sum',
      tone: (r) => (type !== 'Income' && r.left < -0.5 ? 'bad' : undefined),
    },
    { id: 'progress', label: 'Progress', type: 'progress', width: 160, value: (r) => r.progress, noQuery: true },
    {
      id: 'status',
      label: 'Status',
      type: 'select',
      width: 150,
      onCard: true,
      value: (r) => r.status,
      options: STATUSES.map((s) => ({ value: s, label: s })),
      render: (r) => (
        <span className={bm.chip} data-tone={r.statusTone}>
          {r.status}
        </span>
      ),
    },
    { id: 'next', label: 'Next due', type: 'date', width: 130, value: (r) => r.nextDue, onCard: true },
  ];
}

export function BucketsScreen() {
  const formLink = useFormLink();
  const { coverHref, reallocateHref } = useFlowLinks();
  const v = useLogic();
  const router = useRouter();
  const archive = useArchiveBasket();
  // ?unfunded=1 (from Budget's Funding): the items not linked to an income this month, and their baskets.
  const params = useSearchParams();
  const funding = useFundingLines(v.month);
  const unfundedOnly = params.get('unfunded') === '1';
  const unfundedIds = new Set(funding.view.unfundedBuckets.map((b) => b.bucketId));
  const rowsFor = (rows: BucketRow[]) => (unfundedOnly ? rows.filter((r) => unfundedIds.has(r.id)) : rows);
  const swipeRef = useSwipeModeSwitch('money');
  const [receiptFor, setReceiptFor] = useState<string | null>(null);
  const counts = FLOW_TYPES.map((t) => {
    const n = v.byType[t].length;
    const noun = t === 'Income' ? 'income' : t === 'Savings' ? 'savings' : t === 'Expense' ? (n === 1 ? 'expense' : 'expenses') : n === 1 ? 'transfer' : 'transfers';
    return `${n} ${noun}`;
  }).join(', ');

  const tabs = (
    <TypeTabs
      label="Money type"
      value={v.flow}
      onChange={v.setFlow}
      tabs={FLOW_TYPES.map((t) => ({ key: t, label: FLOW_LABEL[t], icon: FLOW_ICON[t], count: v.byType[t].length }))}
    />
  );

  return (
    <div ref={swipeRef}>
      <NotionPage
        title="Baskets"
        sub="Every envelope you plan with, all time"
        crumbs={[{ label: 'Money', href: '/home' }, { label: 'Baskets' }]}
        properties={[
          { id: 'count', label: 'Active baskets', display: String(FLOW_TYPES.reduce((n, t) => n + v.byType[t].filter((r) => !r.archived).length, 0)), sub: counts },
          {
            id: 'planned',
            label: 'Planned this month',
            display: formatAmountValue(FLOW_TYPES.filter((t) => t !== 'Income').reduce((n, t) => n + v.byType[t].reduce((s2, r) => s2 + r.planned, 0), 0)),
            sub: 'across expense, savings and transfer baskets',
          },
          { id: 'left', label: 'Left to plan', display: `${formatAmountValue(v.totals.leftToPlan)} ${v.currency}`, tone: v.totals.leftToPlan < 0 ? 'bad' : 'neutral' },
          { id: 'available', label: 'Available now', display: `${formatAmountValue(v.totals.availableNow)} ${v.currency}`, tone: v.totals.availableNow > 0 ? 'good' : v.totals.availableNow < 0 ? 'bad' : 'neutral' },
        ]}
      >
        <TopBarControls>
          <MonthPicker value={v.month} onChange={v.setMonth} />
        </TopBarControls>
        {v.loading ? (
          <ScreenState loading />
        ) : (
          <div role="tabpanel" aria-label={FLOW_LABEL[v.flow]}>
            {unfundedOnly && (
              <div className={styles.filterNote}>
                <p>
                  Items not linked to an income in {v.monthText}. Open one and choose &quot;Paid from&quot;, or use{' '}
                  <Link href="/settings/link-incomes">Link items to incomes</Link>.{' '}
                  <Link href={`/baskets?month=${v.month}`}>Show all baskets</Link>
                </p>
                <ul>
                  {funding.view.unfundedItems.map((i) => (
                    <li key={`${i.bucketId}/${i.itemId}`}>
                      <Link href={`/budget/item/${i.bucketId}/${i.itemId}?month=${v.month}`}>
                        {i.bucketName}: {i.name}
                      </Link>{' '}
                      {Math.round(i.amount).toLocaleString('en-US')}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Database<BucketRow>
              key={v.flow}
              // v2 (brief 19 Dec 2026): views saved before then are not restored, so no old
              // filter (a status like "Nothing this month", a month) hides a basket on opening.
              id={`buckets.v2.${v.flow.toLowerCase()}`}
              label={`${FLOW_LABEL[v.flow]} baskets`}
              noun={['basket', 'baskets']}
              tabs={tabs}
              rows={rowsFor(v.byType[v.flow])}
              rowKey={(r) => r.id}
              columns={bucketColumns(v.flow, v.month)}
              views={[
                { id: 'table', name: 'Table', layout: 'table' },
                { id: 'cards', name: 'Cards', layout: 'cards' },
                { id: 'attention', name: 'Needs attention', layout: 'cards', filter: (r) => r.statusTone === 'bad' || r.statusTone === 'watch' },
              ]}
              groups={[{ id: 'status', label: 'Status', key: (r) => ({ key: r.status, label: r.status }), order: STATUSES }]}
              defaultGroup="none"
              currency={v.currency}
              subtotalColumn="left"
              card={{
                title: (r) => r.name,
                progress: (r) => (r.progress === null ? null : { value: r.progress, over: r.type !== 'Income' && r.actual > r.planned + 0.5 }),
              }}
              // What a bucket needs is its status chip; the action is in its "..." menu.
              rowActions={[
                { id: 'paid', label: 'Mark overdue paid', show: (r) => Boolean(r.summary?.overdue.length) && (r.type === 'Expense' || r.type === 'Savings'), run: () => router.push('/payments') },
                { id: 'cover', label: 'Cover or justify', show: (r) => r.card.prompt?.kind === 'over' || r.card.prompt?.kind === 'uncovered', run: (r) => router.push(coverHref(v.month, r.id)) },
                { id: 'reallocate', label: 'Reallocate', show: (r) => r.card.prompt?.kind === 'leftover', run: (r) => router.push(reallocateHref(v.month, r.id)) },
                { id: 'print', label: 'Print basket', run: (r) => setReceiptFor(r.id) },
                { id: 'export', label: 'Export as PDF', run: (r) => setReceiptFor(r.id) },
                { id: 'edit', label: 'Edit basket', run: (r) => router.push(formLink('edit-basket', { id: r.id })) },
                { id: 'archive', label: 'Archive basket', icon: Archive, danger: true, show: (r) => !r.archived && !r.managed, run: (r) => archive.ask({ id: r.id, name: r.name }) },
              ]}
              onOpen={(r) => router.push(`/budget/basket/${r.id}?month=${v.month}`)}
              onNew={() => router.push(formLink('basket', { type: v.flow }))}
              newLabel={`New ${FLOW_NOUN[v.flow].toLowerCase()} basket`}
              emptyText={`No ${FLOW_LABEL[v.flow].toLowerCase()} baskets yet.`}
            />
          </div>
        )}
      </NotionPage>
      {receiptFor && <ReceiptPanel bucketId={receiptFor} month={v.month} onClose={() => setReceiptFor(null)} />}
      {archive.dialog}
    </div>
  );
}
