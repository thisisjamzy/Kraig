'use client';

// A basket's page on tablet and web, full width: two columns from 1024px
// (main ~65%, a sticky side column ~35%), one column below with the side
// blocks first. The side column can be hidden (the panel button beside the
// title, or "Hide side panel" in the "..." menu), remembered on this
// device, and the main column then takes the whole width.
//   main: the basket's name (no icon) over "Expense basket"; four
//   properties (Month as a dropdown, Repeats: Recurring or One time (a
//   basket has no category, its items do), Account: the default paid
//   from for new items, Automation "3 of 5 items"), more behind "Show more
//   properties" (Type, Created, Items mix, Highest priority); the items
//   database (Table, Cards, Board by Status; New with New item and Import
//   items; row actions Mark paid, Edit, Move to month, Delete; sums and a
//   count in the footer); Upcoming payments with their Ready to pay state;
//   this month's transactions; the adjustments timeline.
//   side: Summary (Planned, Spent, Left, Items; spent against planned; On
//   track, Over plan or Unused), Automation (each automated item and the
//   next one), Payments due (with Open priorities), Notes.
// Item-level things (kind, need, priority) live on the items, not here.
// The phone keeps its BASELINE basket screen.

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Archive, CalendarX, Check, MoveRight, PanelRightClose, PanelRightOpen, Pencil, Trash2, Zap } from 'lucide-react';
import { DELETE_REFUSED, useItemLife, type LifeItem } from '@/src/widgets/ItemLife/ItemLife';
import { useArchiveBasket } from '@/src/widgets/ArchiveBasket/ArchiveBasket';
import { BasketTransfers } from '@/src/widgets/PlannedTransfers/TransfersToMake';
import type { useLogic as useBucketLogic } from '@/src/logic/planningBucket/useLogic';
import { useBudgetMonth } from '@/src/logic/budgetMonth/useLogic';
import type { LineRow } from '@/src/logic/budgetMonth/lines';
import { itemStatus, itemsMix, highestPriority, nextAutomated, paymentsDue, summaryStatus, upcomingPayments } from '@/src/logic/planningBucket/basketPage';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useReadyToPay } from '@/src/shared/hooks/useReadyToPay';
import { updateBucketFields, updateItemFields } from '@/src/shared/firestore/bucketBudget';
import { automationLabel, BASKET_REPEATS_LABEL, basketRepeats, FLOW_LABEL, FLOW_NOUN, type FlowType } from '@/src/shared/budget/flow';
import { addMonths, monthKeyOf } from '@/src/shared/budget/monthBudget';
import { monthTitle } from '@/src/viewmodels/planning';
import { useBreadcrumb, usePageMenu } from '@/src/widgets/AppShell/breadcrumb';
import { Database } from '@/src/widgets/Database/Database';
import { Block, NotionPageHeader } from '@/src/widgets/Database/NotionPage';
import { TopBarControls } from '@/src/widgets/AppShell/TopBarSlot';
import { MonthPicker } from '@/src/widgets/Database/MonthPicker';
import { BasketAllTime } from '@/src/widgets/BasketAllTime/BasketAllTime';
import { PropertiesBlock } from '@/src/widgets/Database/PropertiesBlock';
import { SidePeek, usePeek } from '@/src/widgets/Database/SidePeek';
import { formatAmountValue } from '@/src/widgets/Database/format';
import type { ColumnDef } from '@/src/widgets/Database/types';
import { Modal } from '@/src/widgets/Modal/Modal';
import { showToast } from '@/src/widgets/Toast/Toast';
import { useFlowLinks } from '@/src/screens/Planning/PlanningParts';
import { LinePeekContent } from '@/src/screens/BudgetMonth/LinePeek';
import { useScopeChooser } from '@/src/screens/BudgetMonth/ScopeChooser';
import type { ColumnContext } from '@/src/screens/BudgetMonth/columns';
import bm from '@/src/screens/BudgetMonth/BudgetMonth.module.css';
import { AdjustmentRow, AdjustmentSheet } from './Adjustments';
import { CloseBucketSheet } from './CloseBucketSheet';
import { ReceiptPanel } from './ReceiptPanel';
import { basketItemColumns, statusGroup } from './itemColumns';
import styles from './BucketPage.module.css';
import { MonthNoteBar, OffMonthItems } from './OffMonth';
import { BASKET_DELETE_REFUSED, useBasketActions } from '@/src/logic/basketPage/useBasketActions';
import { monthName, usePlanActions } from '@/src/logic/basketPage/usePlanActions';
import { PlanSheet } from '@/src/widgets/PlanSheet/PlanSheet';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { basketMode, basketOverview, incomeLineHref, INCOME_HISTORY_NOTE } from '@/src/viewmodels/basketDetail';
import { basketSummaryFor } from '@/src/logic/basketPage/basketSummary';
import { useFormLink } from '@/src/shared/navigation/useFormLink';

type BucketLogic = ReturnType<typeof useBucketLogic>;
type TxRow = BucketLogic['rows'][number];

const SIDE_KEY = 'dreda.basketPage.side';

/** The side column's visibility, remembered on this device. */
function useSidePanel(): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDE_KEY) !== 'hidden';
    } catch {
      return true;
    }
  });
  function toggle() {
    setOpen((was) => {
      try {
        localStorage.setItem(SIDE_KEY, was ? 'hidden' : 'shown');
      } catch {
        // Not remembered; still applies on this page.
      }
      return !was;
    });
  }
  return [open, toggle];
}

const ADD_LABEL: Record<FlowType, string> = { Income: 'Record income', Expense: 'Add expense', Savings: 'Add savings', Transfer: 'Record transfer' };
const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function BucketPage({ bucketId, b }: { bucketId: string; b: BucketLogic }) {
  const { coverHref, reallocateHref } = useFlowLinks();
  const formLink = useFormLink();
  const router = useRouter();
  const { user } = useFirebaseUser();
  const v = useBudgetMonth(b.month, b.data);
  const ready = useReadyToPay();
  const scope = useScopeChooser();
  const peek = usePeek<LineRow>((r) => `/budget/item/${r.bucketId}/${r.itemId}?month=${r.month}`);
  const [closing, setClosing] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const [sideOpen, toggleSide] = useSidePanel();
  const [moving, setMoving] = useState<LineRow | null>(null);
  const life = useItemLife(bucketId);
  const basketActions = useBasketActions(bucketId, b.month, b.bucket?.name ?? 'This basket');
  // Plan for <Month> on items not planned that month (brief 19 Dec 2026, basket edit).
  const plan = usePlanActions(bucketId, b.month, b.data);
  // Archived: back to the Baskets list (Settings, Archived baskets restores it).
  const archive = useArchiveBasket(() => router.replace('/baskets'));
  const bucket = b.bucket;
  const type = (bucket?.type ?? 'Expense') as FlowType;
  // Archived: Unarchive only; an archived Income basket is read-only
  // history whose items open their income lines (basketMode).
  const mode = basketMode(bucket);
  const isLive = mode === 'live';
  const locked = Boolean(bucket?.managed) || !isLive;
  useBreadcrumb([{ label: 'Money', href: '/home' }, { label: 'Baskets', href: '/baskets' }, { label: bucket?.name ?? 'Basket' }]);
  // The basket's actions live in the top bar's "..." menu.
  usePageMenu(
    bucket && mode === 'archived'
      ? [{ label: 'Unarchive basket', onSelect: () => void b.unarchiveBucket() }]
      : bucket && mode === 'incomeHistory'
        ? []
        : bucket
      ? [
          { label: ADD_LABEL[type], href: b.addExpenseHref },
          ...(bucket.managed ? [] : [{ label: 'Add item', href: formLink('basket-item', { basket: bucketId, month: b.month }) }]),
          { label: 'Edit basket', href: formLink('edit-basket', { id: bucketId }) },
          ...(bucket.managed ? [] : [{ label: 'Duplicate basket', onSelect: () => void basketActions.duplicate() }]),
          ...(bucket.managed
            ? []
            : bucket.archived
              ? [{ label: 'Unarchive basket', onSelect: () => void b.unarchiveBucket() }]
              : [{ label: 'Archive basket', hint: life.basketLinked ? BASKET_DELETE_REFUSED : undefined, onSelect: () => archive.ask({ id: bucketId, name: bucket.name }) }]),
          // Delete only when nothing was ever linked (brief 19 Dec 2026, basket edit, Task 2.3).
          ...(bucket.managed || life.basketLinked ? [] : [{ label: 'Delete basket', danger: true, onSelect: basketActions.askDelete }]),
          b.closed ? { label: 'Reopen basket', onSelect: () => void b.reopenBucket() } : { label: `Close basket for ${monthTitle(b.month)}`, onSelect: () => setClosing(true) },
          ...(b.card?.prompt?.kind === 'over' || b.card?.prompt?.kind === 'uncovered' ? [{ label: 'Cover or justify', href: coverHref(b.month, bucketId) }] : []),
          ...(b.card?.prompt?.kind === 'leftover' ? [{ label: 'Reallocate', href: reallocateHref(b.month, bucketId) }] : []),
          { label: 'All transactions', href: `/transactions?month=${b.month}&bucket=${bucketId}` },
          { label: sideOpen ? 'Hide side panel' : 'Show side panel', onSelect: toggleSide },
          // Both open the budget snapshot's options step, with Print and Export as PDF.
          { label: 'Print basket', onSelect: () => setReceipt(true), replacesPageExport: true },
          { label: 'Export as PDF', onSelect: () => setReceipt(true), replacesPageExport: true },
        ]
      : undefined
  );

  const lines = useMemo(() => v.rows[type].filter((r) => r.bucketId === bucketId), [v.rows, type, bucketId]);
  const ctx: ColumnContext = {
    month: b.month,
    daysLeft: v.daysLeft,
    past: v.phase === 'past',
    accounts: v.accounts,
    incomeLines: v.incomeLines.map((l) => ({ itemId: l.itemId, name: l.name })),
    askScope: (line) => scope.ask(line.name, b.month),
    editAmount: (line, amount, edit) => v.editAmount(line, amount, edit, scope.askRecorded),
    editDate: v.editDate,
    setField: v.setField,
    markPaid: v.markPaid,
    onError: (message) => showToast(message),
  };

  // Ready to pay's own view of this month (only the current month has one).
  const occurrences = useMemo(
    () => (b.month === monthKeyOf(new Date()) ? ready.all.filter((o) => o.bucketId === bucketId).map((o) => ({ itemId: o.itemId, state: o.state, waitingFor: o.waitingFor })) : []),
    [ready.all, b.month, bucketId]
  );
  const statusOf = useMemo(() => {
    const byItem = new Map(occurrences.map((o) => [o.itemId, o]));
    return (r: LineRow) => itemStatus(r, v.coverage.byKey.get(r.key), byItem.get(r.itemId));
  }, [occurrences, v.coverage]);
  const templates = useMemo(() => new Map(b.templates.map((t) => [t.id, t])), [b.templates]);
  const today = useMemo(() => new Date(), []);

  // The basket itself, whatever the month (brief 19 Dec 2026): the month
  // note under the heading, and every item, those with no line this month
  // listed after this month's own.
  const overview = useMemo(() => {
    if (!bucket) return null;
    const data = b.data;
    // One source for the month's figures (basketSummaryFor, basket edit Task 1).
    const summary = basketSummaryFor({ basket: bucket, month: b.month, ctx: data.ctx, budget: data.budget, storedItems: data.itemsByBucket[bucketId] ?? [], incomeLines: data.incomeLines });
    const fundingName = bucket.fundingLineId ? (data.incomeLines.find((l) => l.id === bucket.fundingLineId)?.name ?? null) : null;
    return basketOverview({ basket: bucket, month: b.month, summary, fundingName, fmt: (n) => `${formatAmountValue(n)} ${b.currency}` });
  }, [bucket, b.data, b.month, b.currency, bucketId]);

  if (!bucket) return null;
  const planned = lines.reduce((s, l) => s + l.available, 0);
  const actual = lines.reduce((s, l) => s + l.actual, 0);
  const left = planned - actual;
  const money = (n: number) => `${formatAmountValue(n)} ${b.currency}`;
  const actualLabel = type === 'Income' ? 'Received' : type === 'Savings' ? 'Saved' : type === 'Transfer' ? 'Moved' : 'Spent';
  const automated = lines.filter((l) => l.automation.mode !== 'off');
  const next = nextAutomated(lines, b.templates, b.month, today);
  const status = summaryStatus(planned, actual, type);
  const due = paymentsDue(lines);
  const upcoming = upcomingPayments(lines, occurrences, today);
  const peekLine = peek.row ? (lines.find((r) => r.key === peek.row!.key) ?? peek.row) : null;
  const over = actual > planned + 0.5 && type !== 'Income';

  // The basket's default paid from (the New basket form's own).
  const live = v.accounts.filter((a) => !a.archived);
  const paidFromOptions = [
    ...live.map((a) => ({ value: `account:${a.id}`, label: a.name })),
    { value: 'savings', label: 'Savings' },
    { value: 'any_income', label: 'Any income' },
    ...v.incomeLines.map((l) => ({ value: `income:${l.itemId}`, label: `When ${l.name} arrives` })),
  ];
  const paidFromLabel = (key: string | null | undefined) => paidFromOptions.find((o) => o.value === key)?.label ?? null;
  const save = (patch: Record<string, unknown>) => (user ? updateBucketFields(user.uid, bucketId, patch) : undefined);
  const mix = itemsMix(lines);
  const highest = highestPriority(lines);
  const created = bucket.createdAt?.toDate() ?? null;

  const txColumns: ColumnDef<TxRow>[] = [
    { id: 'date', label: 'Date', type: 'date', width: 110, value: (r) => r.date, render: (r) => day(r.date) },
    { id: 'name', label: 'Name', type: 'text', width: 220, value: (r) => r.note || r.name, render: (r) => <Link className={bm.relation} href={r.href}>{r.note || r.name}</Link> },
    { id: 'item', label: 'Item', type: 'text', width: 180, value: (r) => r.name },
    { id: 'account', label: 'Account', type: 'text', width: 160, value: (r) => r.method },
    { id: 'amount', label: 'Amount', type: 'currency', width: 130, value: (r) => Math.abs(r.amount), calc: 'sum' },
  ];

  // The item's life (Task 1, brief 2 Dec 2026): Retire, or Delete when
  // nothing was ever recorded against it.
  const lifeItem = (r: LineRow): LifeItem => {
    const raw = templates.get(r.itemId);
    return { bucketId: r.bucketId, itemId: r.itemId, name: r.name, legacyPayments: (raw?.payments?.length ?? 0) + (raw?.expenseId || raw?.transferId ? 1 : 0) };
  };
  async function skipLine(r: LineRow) {
    try {
      await v.bulkSkip([r]);
      showToast(`${r.name} skipped in ${monthTitle(b.month)}`);
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : 'Could not skip that item.');
    }
  }

  return (
    <div className={`${bm.page} ${styles.layout}`} data-side={sideOpen ? undefined : 'hidden'}>
      <div className={styles.main}>
        <NotionPageHeader
          title={bucket.name}
          sub={`${FLOW_NOUN[type]} basket · Budget › ${monthTitle(b.month).split(' ')[0]}`}
          actions={
            <button
              type="button"
              className={styles.sideToggle}
              onClick={toggleSide}
              aria-pressed={sideOpen}
              aria-label={sideOpen ? 'Hide side panel' : 'Show side panel'}
              title={sideOpen ? 'Hide summary and notes' : 'Show summary and notes'}
            >
              {sideOpen ? <PanelRightClose size={18} strokeWidth={2} /> : <PanelRightOpen size={18} strokeWidth={2} />}
            </button>
          }
        >
          <PropertiesBlock
            visible={4}
            properties={readOnlyWhen(!isLive, [
              {
                id: 'repeats',
                label: 'Repeats',
                display: BASKET_REPEATS_LABEL[basketRepeats(bucket)],
                edit: {
                  type: 'select' as const,
                  value: basketRepeats(bucket),
                  options: [
                    { value: 'monthly', label: BASKET_REPEATS_LABEL.monthly },
                    { value: 'once', label: BASKET_REPEATS_LABEL.once },
                  ],
                  onSave: (next) => save({ repeats: next === 'once' ? 'once' : 'monthly' }),
                },
              },
              {
                id: 'account',
                label: 'Account',
                title: 'Where new items are paid from',
                display: paidFromLabel(bucket.defaultPaidFrom),
                ...(type === 'Income' ? {} : { edit: { type: 'select' as const, value: bucket.defaultPaidFrom ?? null, options: paidFromOptions, onSave: (next) => save({ defaultPaidFrom: next || null }) } }),
              },
              { id: 'automation', label: 'Automation', display: lines.length ? `${automated.length} of ${lines.length} ${lines.length === 1 ? 'item' : 'items'}` : 'No items' },
              // These open Edit at that field (brief 19 Dec 2026, basket edit, Task 2.4).
              { id: 'type', label: 'Type', display: FLOW_LABEL[type], onOpen: () => router.push(formLink('edit-basket', { id: bucketId, focus: 'type' })) },
              { id: 'kind', label: 'Fixed or Variable', display: bucket.kind ?? 'Variable', onOpen: () => router.push(formLink('edit-basket', { id: bucketId, focus: 'kind' })) },
              // Income baskets are never funded by an income line.
              ...(type === 'Income' ? [] : [{ id: 'funding', label: 'Funded by', display: overview?.facts.find((f) => f.label === 'Funded by')?.value ?? null, onOpen: () => router.push(formLink('edit-basket', { id: bucketId, focus: 'funding' })) }]),
              { id: 'created', label: 'Created', display: created ? created.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null },
              { id: 'mix', label: 'Items mix', display: mix },
              { id: 'priority', label: 'Highest priority', display: highest },
            ])}
          />
        </NotionPageHeader>
        <TopBarControls>
          <MonthPicker value={b.month} onChange={b.setMonth} allTime={{ active: b.allTime, onPick: () => b.setAllTime(true) }} />
          {isLive && (
            <Link href={formLink('edit-basket', { id: bucketId })} scroll={false} className={styles.editButton} aria-label={`Edit ${bucket.name}`}>
              <Pencil size={15} strokeWidth={2.25} aria-hidden />
              Edit
            </Link>
          )}
        </TopBarControls>

        {!b.allTime && overview && <MonthNoteBar note={overview.note} />}

        {!b.allTime && (
          <section className={styles.strip} aria-label="This month">
            <div className={styles.stripFigure}>
              <span>{type === 'Income' ? 'Expected' : 'Planned'}</span>
              <strong>{formatAmountValue(planned)}</strong>
            </div>
            <div className={styles.stripFigure}>
              <span>{actualLabel}</span>
              <strong>{formatAmountValue(actual)}</strong>
            </div>
            <div className={styles.stripFigure} data-tone={over ? 'bad' : undefined}>
              <span>{over ? 'Over by' : type === 'Income' ? 'To come' : 'Left'}</span>
              <strong>{formatAmountValue(Math.abs(left))}</strong>
            </div>
            <div className={styles.stripProgress}>
              <span>
                {lines.filter((l) => l.actual >= l.available - 0.5 && l.available > 0).length} of {lines.length} {lines.length === 1 ? 'item' : 'items'} {type === 'Income' ? 'received' : 'paid'}
                {b.closed ? ' · closed for the month' : ' · basket closes at month end'}
              </span>
              <span className={styles.stripBar}>
                <span data-over={over || undefined} style={{ width: `${Math.round(Math.min(1, planned > 0 ? actual / planned : 0) * 100)}%` }} />
              </span>
            </div>
            {b.closed ? (
              <button type="button" className={styles.stripButton} onClick={() => void b.reopenBucket()}>
                Reopen basket
              </button>
            ) : (
              <button type="button" className={styles.stripButton} onClick={() => setClosing(true)}>
                Close for {monthTitle(b.month).split(' ')[0]}
              </button>
            )}
          </section>
        )}

        {mode === 'incomeHistory' && <p className={styles.managed}>{INCOME_HISTORY_NOTE} Open an item to see or change its income line.</p>}
        {mode === 'archived' && (
          <p className={styles.managed}>
            This basket is archived. Its payments still count.{' '}
            <button type="button" className={bm.inlineAction} onClick={() => void b.unarchiveBucket()}>
              Unarchive
            </button>
          </p>
        )}
        {bucket.managed && <p className={styles.managed}>Dreda keeps this basket up to date from your debts&apos; scheduled repayments. Change them on each debt&apos;s page.</p>}

        {b.allTime ? (
          <Block title="Every item, all time">
            <BasketAllTime
              view={b.allTimeView}
              bucketId={bucketId}
              currency={b.currency}
              loading={b.allTimeLoading}
              paidWord={type === 'Income' ? 'Received' : type === 'Savings' ? 'Saved' : 'Paid'}
              onRestore={locked ? undefined : (i) => life.restore({ bucketId, itemId: i.id, name: i.name })}
            />
          </Block>
        ) : (
          <>
            <Block title="Items">
              <div className={styles.tableBlock}>
                <Database<LineRow>
                  id={`basket.page.items.${type.toLowerCase()}`}
                  label={`Items in ${bucket.name}`}
                  noun={['item', 'items']}
                  rows={lines}
                  rowKey={(r) => r.key}
                  columns={basketItemColumns(type, ctx, statusOf, (r) => templates.get(r.itemId))}
                  views={[
                    { id: 'table', name: 'Table', layout: 'table' },
                    { id: 'cards', name: 'Cards', layout: 'cards' },
                    { id: 'board', name: 'Board', layout: 'board', group: 'status' },
                  ]}
                  groups={[statusGroup(statusOf)]}
                  board={{ group: 'status' }}
                  defaultGroup="none"
                  card={{
                    title: (r) => r.name,
                    progress: (r) => (r.available > 0 ? { value: r.actual / r.available, over: type !== 'Income' && r.actual > r.available + 0.5 } : null),
                  }}
                  onOpen={mode === 'incomeHistory' ? (r: LineRow) => router.push(incomeLineHref(r.itemId)) : peek.open}
                  {...(locked
                    ? {}
                    : {
                        onNew: () => router.push(formLink('basket-item', { basket: bucketId, month: b.month })),
                        newTemplates: [
                          { id: 'item', label: 'Add item', onSelect: () => router.push(formLink('basket-item', { basket: bucketId, month: b.month })) },
                          { id: 'import', label: 'Import items', onSelect: () => router.push('/settings/money-import') },
                        ],
                      })}
                  rowActions={!isLive ? [] : [
                    ...(type !== 'Income' ? [{ id: 'paid', label: 'Mark paid', icon: Check, run: (r: LineRow) => v.markPaid(r), show: (r: LineRow) => r.left > 0.5 }] : []),
                    { id: 'edit', label: 'Edit', icon: Pencil, run: (r: LineRow) => router.push(formLink('basket-item', { basket: r.bucketId, item: r.itemId, month: b.month })) },
                    { id: 'move', label: 'Move to month', icon: MoveRight, run: (r: LineRow) => setMoving(r), show: (r: LineRow) => !r.recurring && r.actual <= 0 },
                    { id: 'skip', label: `Skip ${monthTitle(b.month).split(' ')[0]}`, icon: CalendarX, run: skipLine, show: (r: LineRow) => r.recurring && !bucket.managed },
                    { id: 'retire', label: 'Retire', icon: Archive, run: (r: LineRow) => life.askRetire(lifeItem(r), b.month), show: (r: LineRow) => !bucket.managed && life.canDelete(lifeItem(r)) },
                    // Something was recorded against it: Retire instead of Delete, with why.
                    { id: 'retire-instead', label: 'Retire (has payments)', icon: Archive, run: (r: LineRow) => life.askRetire(lifeItem(r), b.month, DELETE_REFUSED), show: (r: LineRow) => !bucket.managed && !life.canDelete(lifeItem(r)) },
                    { id: 'delete', label: 'Delete', icon: Trash2, danger: true, run: (r: LineRow) => life.askDelete(lifeItem(r)), show: (r: LineRow) => !bucket.managed && life.canDelete(lifeItem(r)) },
                  ]}
                  bulkActions={!isLive ? [] : [
                    ...(type !== 'Income' ? [{ id: 'paid', label: 'Mark paid', run: (rows: LineRow[]) => v.bulkMarkPaid(rows) }] : []),
                    { id: 'skip', label: `Delete from ${monthTitle(b.month).split(' ')[0]}`, danger: true, run: (rows: LineRow[]) => v.bulkSkip(rows) },
                  ]}
                  emptyText={
                    overview?.otherItems.length
                      ? `Nothing planned in this basket for ${monthTitle(b.month)}. Its items are listed below.`
                      : `No items in this basket yet.`
                  }
                />
              </div>
            </Block>

            {overview && overview.otherItems.length > 0 && (
              <Block title={`Not planned for ${monthTitle(b.month).split(' ')[0]}`}>
                <OffMonthItems rows={overview.otherItems} month={b.month} money={(n) => `${formatAmountValue(n)} ${b.currency}`} onPlan={locked ? undefined : plan.openPlan} itemHref={mode === 'incomeHistory' ? incomeLineHref : undefined} planLabel={`Plan for ${monthName(b.month)}`} />
              </Block>
            )}

            {/* Transfers this basket needs this month (brief "funding and planned debt", 2.3). */}
            {type !== 'Income' && <BasketTransfers month={b.month} itemIds={new Set(lines.map((l) => l.itemId))} currency={b.currency} />}

            {type !== 'Income' && upcoming.length > 0 && (
              <Block title="Upcoming payments">
                <ul className={styles.upcoming}>
                  {upcoming.map((u) => (
                    <li key={u.key}>
                      <span className={styles.upDate}>{u.date ? day(u.date) : 'No date'}</span>
                      <span className={styles.upName}>
                        <Link className={bm.relation} href={`/budget/item/${bucketId}/${u.itemId}?month=${b.month}`}>
                          {u.name}
                        </Link>
                        {u.paidFrom && <small>{u.paidFrom}</small>}
                      </span>
                      <span className={styles.upAmount}>{money(u.amount)}</span>
                      <span className={styles.status} data-tone={u.tone}>
                        {u.state}
                      </span>
                    </li>
                  ))}
                </ul>
              </Block>
            )}

            <Block
              title="Transactions this month"
              actions={
                <Link href={`/transactions?bucket=${bucketId}`} className={bm.inlineAction}>
                  See all months
                </Link>
              }
            >
              <Database<TxRow>
                id="bucket.transactions"
                label={`Transactions in ${bucket.name} this month`}
                noun={['transaction', 'transactions']}
                rows={b.rows}
                rowKey={(r) => r.id}
                columns={txColumns}
                views={[
                  { id: 'table', name: 'Table', layout: 'table' },
                  { id: 'list', name: 'List', layout: 'list' },
                ]}
                defaultGroup="none"
                card={{ title: (r) => r.note || r.name }}
                onOpen={(r) => router.push(r.href)}
                emptyText={`No transactions in ${monthTitle(b.month)} yet.`}
              />
            </Block>

            {b.adjustments.length > 0 && (
              <Block title="Adjustments and justifications">
                <div className={styles.timeline}>
                  {b.adjustments.map((entry) => (
                    <AdjustmentRow key={entry.id} entry={entry} currency={b.currency} onOpen={() => b.setOpenAdjustment(entry.id)} />
                  ))}
                </div>
              </Block>
            )}
          </>
        )}

      </div>

      {sideOpen && (
        <aside className={styles.side} aria-label="Summary and notes">
          <section className={styles.sideCard}>
            <div className={styles.sideHead}>
              <h2>Summary</h2>
              <span className={styles.status} data-tone={status.tone}>
                {status.text}
              </span>
            </div>
            <dl className={styles.grid}>
              <div>
                <dt>{type === 'Income' ? 'Expected' : 'Planned'}</dt>
                <dd>{money(planned)}</dd>
              </div>
              <div>
                <dt>{actualLabel}</dt>
                <dd data-tone={over ? 'bad' : undefined}>{money(actual)}</dd>
              </div>
              <div>
                <dt>{left < 0 ? 'Over' : type === 'Income' ? 'To come' : 'Left'}</dt>
                <dd data-tone={over ? 'bad' : undefined}>{money(Math.abs(left))}</dd>
              </div>
              <div>
                <dt>Items</dt>
                <dd>{lines.length}</dd>
              </div>
            </dl>
            <SpentBar planned={planned} actual={actual} label={`${actualLabel} ${money(actual)} of ${money(planned)}`} />
          </section>

          {type !== 'Income' && (
            <section className={styles.sideCard}>
              <div className={styles.sideHead}>
                <h2>Automation</h2>
                <Zap size={16} strokeWidth={2.25} aria-hidden />
              </div>
              {automated.length ? (
                <ul className={styles.autoList}>
                  {automated.map((l) => (
                    <li key={l.key}>
                      <strong>{l.name}</strong>
                      <span>{automationLabel(l.automation, (id) => v.incomeLines.find((i) => i.itemId === id)?.name)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nothing in this basket is prepared automatically. Set it per item in the Automation column.</p>
              )}
              {next && (
                <p className={styles.next}>
                  Next: {next.name}, {money(next.amount)}
                  {next.date ? ` on ${day(next.date)}` : ''}
                </p>
              )}
            </section>
          )}

          {type !== 'Income' && (
            <section className={styles.sideCard}>
              <div className={styles.sideHead}>
                <h2>Payments due</h2>
              </div>
              <p>
                {due.count
                  ? `${due.count} ${due.count === 1 ? 'payment' : 'payments'} still to pay in ${monthTitle(b.month).split(' ')[0]}: ${money(due.total)}.`
                  : `Nothing left to pay in ${monthTitle(b.month).split(' ')[0]}.`}
              </p>
              <Link href="/payments" className={bm.inlineAction}>
                Open priorities
              </Link>
            </section>
          )}

          <section className={styles.sideCard}>
            <div className={styles.sideHead}>
              <h2>Notes</h2>
            </div>
            <NotesBlock bucketId={bucketId} initial={bucket.notes ?? ''} readOnly={!isLive} />
          </section>
        </aside>
      )}

      {peekLine && (
        <SidePeek title={peekLine.name} mode={peek.mode} onMode={peek.setMode} onClose={peek.close} fullHref={peek.href}>
          <LinePeekContent
            line={peekLine}
            ctx={ctx}
            currency={b.currency}
            onSkip={async (line) => {
              await v.bulkSkip([line]);
              peek.close();
            }}
          />
        </SidePeek>
      )}
      {moving && (
        <Modal title={`Move ${moving.name}`} onClose={() => setMoving(null)}>
          <div className={styles.moveList}>
            {Array.from({ length: 6 }, (_, i) => addMonths(b.month, i + 1)).map((m) => (
              <button
                key={m}
                type="button"
                onClick={async () => {
                  const line = moving;
                  setMoving(null);
                  const [y, mo] = m.split('-').map(Number);
                  const dayOfMonth = line.due ? Math.min(line.due.getDate(), 28) : 1;
                  try {
                    await v.editDate(line, new Date(y, mo - 1, dayOfMonth), 'month');
                    showToast(`${line.name} moved to ${monthTitle(m)}`);
                  } catch (caught) {
                    showToast(caught instanceof Error ? caught.message : 'Could not move that item.');
                  }
                }}
              >
                {monthTitle(m)}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {receipt && <ReceiptPanel bucketId={bucketId} month={b.month} onClose={() => setReceipt(false)} />}
      {closing && (
        <CloseBucketSheet
          month={monthTitle(b.month)}
          currency={b.currency}
          leftover={b.netLeftover}
          over={b.netOver}
          busy={b.adjustmentBusy}
          error={b.adjustmentError}
          onClose={() => setClosing(false)}
          onConfirm={async (note) => {
            await b.closeBucket(note);
            setClosing(false);
          }}
        />
      )}
      {b.openAdjustment && (
        <AdjustmentSheet
          key={b.openAdjustment.id}
          entry={b.openAdjustment}
          currency={b.currency}
          busy={b.adjustmentBusy}
          error={b.adjustmentError}
          onClose={() => b.setOpenAdjustment(null)}
          onUndo={() => b.undoAdjustment(b.openAdjustment!)}
          onSave={(fields) => b.editJustification(b.openAdjustment!.justification!.id, fields)}
        />
      )}
      {scope.dialog}
      {life.dialogs}
      {archive.dialog}
      {plan.sheet && plan.sheetTarget && (
        <PlanSheet
          mode={plan.sheet.mode}
          name={plan.sheetTarget.name}
          monthName={monthName(b.month)}
          prefill={plan.sheetTarget.prefill}
          label={plan.sheetTarget.label}
          dueDay={plan.sheetTarget.dueDay}
          showDue={plan.sheetTarget.showDue}
          busy={plan.busy}
          error={plan.error}
          onSave={(amount, day, scope) => void plan.save(amount, day, scope)}
          onCancel={plan.closeSheet}
        />
      )}
      {basketActions.deleting && (
        <ConfirmDialog
          title={`Delete ${bucket.name}?`}
          message="Nothing has ever been recorded against it. It and its items are deleted for good."
          confirmLabel={basketActions.busy ? 'Deleting…' : 'Delete'}
          cancelLabel="Keep it"
          onConfirm={() => void basketActions.confirmDelete()}
          onCancel={basketActions.cancelDelete}
        />
      )}
    </div>
  );
}

/** Spent against planned: navy on a light grey track, the part over the plan in red. */
function SpentBar({ planned, actual, label }: { planned: number; actual: number; label: string }) {
  const whole = Math.max(planned, actual, 1);
  const within = Math.min(actual, planned);
  const overBy = Math.max(0, actual - planned);
  return (
    <span className={styles.bar} role="img" aria-label={label}>
      <span className={styles.barFill} style={{ width: `${(within / whole) * 100}%` }} />
      {overBy > 0.5 && <span className={styles.barOver} style={{ width: `${(overBy / whole) * 100}%` }} />}
    </span>
  );
}

/** Free-text notes, like a Notion page body. Saved when it loses focus. */
export function NotesBlock({ bucketId, itemId, initial, readOnly = false }: { bucketId: string; itemId?: string; initial: string; readOnly?: boolean }) {
  const { user } = useFirebaseUser();
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  // Follow edits from another device while not typing here — "adjust
  // state during render", not an effect.
  if (initial !== saved && text === saved) {
    setText(initial);
    setSaved(initial);
  }
  return (
    <textarea
      className={styles.notes}
      placeholder={readOnly ? 'No notes.' : 'Add notes…'}
      readOnly={readOnly}
      value={text}
      aria-label="Notes"
      onChange={(e) => setText(e.target.value)}
      onBlur={async () => {
        if (!user || text === saved) return;
        try {
          if (itemId) {
            await updateItemFields(user.uid, bucketId, itemId, { notes: text });
          } else {
            await updateBucketFields(user.uid, bucketId, { notes: text });
          }
          setSaved(text);
        } catch (caught) {
          showToast(caught instanceof Error ? caught.message : 'Could not save the notes.');
        }
      }}
    />
  );
}

/** An archived basket's properties: shown, never edited or opened for editing. */
function readOnlyWhen<P extends { edit?: unknown; onOpen?: unknown }>(readOnly: boolean, properties: P[]): P[] {
  return readOnly ? properties.map((p) => ({ ...p, edit: undefined, onOpen: undefined })) : properties;
}
