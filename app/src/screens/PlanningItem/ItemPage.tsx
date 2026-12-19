'use client';

// A budget line's own page on medium screens and up (what "Open as full
// page" opens): the same title and editable properties as its side peek,
// then its payments this month as a database, and notes.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import type { useLogic as useItemLogic } from '@/src/logic/planningItem/useLogic';
import { useBudgetMonth } from '@/src/logic/budgetMonth/useLogic';
import { itemMonthKey } from '@/src/shared/budget/monthBudget';
import { useBreadcrumb } from '@/src/widgets/AppShell/breadcrumb';
import { Database } from '@/src/widgets/Database/Database';
import { Block } from '@/src/widgets/Database/NotionPage';
import type { ColumnDef } from '@/src/widgets/Database/types';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { showToast } from '@/src/widgets/Toast/Toast';
import { LinePeekContent } from '@/src/screens/BudgetMonth/LinePeek';
import { useScopeChooser } from '@/src/screens/BudgetMonth/ScopeChooser';
import type { ColumnContext } from '@/src/screens/BudgetMonth/columns';
import { NotesBlock } from '@/src/screens/PlanningBucket/BucketPage';
import bm from '@/src/screens/BudgetMonth/BudgetMonth.module.css';
import { OffMonthItem } from '@/src/screens/PlanningBucket/OffMonth';
import { usePlanActions } from '@/src/logic/basketPage/usePlanActions';
import { basketSummaryFor } from '@/src/logic/basketPage/basketSummary';
import { basketMode, incomeLineHref, INCOME_HISTORY_NOTE, notPlannedText } from '@/src/viewmodels/basketDetail';
import { PlanSheet } from '@/src/widgets/PlanSheet/PlanSheet';
import { useItemLife } from '@/src/widgets/ItemLife/ItemLife';
import type { FlowType } from '@/src/shared/budget/flow';
import { monthTitle } from '@/src/viewmodels/planning';
import { formatAmountValue } from '@/src/widgets/Database/format';

type ItemLogic = ReturnType<typeof useItemLogic>;
type PaymentRow = ItemLogic['rows'][number];

export function ItemPage({ bucketId, itemId, it }: { bucketId: string; itemId: string; it: ItemLogic }) {
  const router = useRouter();
  const v = useBudgetMonth(it.month, it.data);
  const scope = useScopeChooser();
  const key = itemMonthKey(itemId, it.month);
  const line = it.entry ? (v.rows[it.entry.type].find((r) => r.key === key) ?? null) : null;
  // Not planned this month: its last plan from the basket's month summary, never the stored base amount.
  const plan = usePlanActions(bucketId, it.month, it.data);
  const life = useItemLife(bucketId);
  const summaryItem = it.bucket
    ? (basketSummaryFor({ basket: it.bucket, month: it.month, ctx: it.data.ctx, budget: it.data.budget, storedItems: it.data.itemsByBucket[bucketId] ?? [], incomeLines: it.data.incomeLines }).items.find((i) => i.itemId === itemId) ?? null)
    : null;
  useBreadcrumb([
    { label: 'Money', href: '/home' },
    { label: 'Baskets', href: '/baskets' },
    { label: it.bucket?.name ?? 'Basket', href: `/budget/basket/${bucketId}?month=${it.month}` },
    { label: line?.name ?? it.raw?.name ?? 'Item' },
  ]);

  // An archived basket's item: read-only, no plan, restore, record or edits.
  // An archived Income basket's item lives on its income line now.
  const mode = basketMode(it.bucket);
  if (mode !== 'live' && !it.loading && it.raw && it.bucket) {
    return (
      <OffMonthItem
        name={summaryItem?.name ?? it.raw.name}
        line={mode === 'incomeHistory' ? INCOME_HISTORY_NOTE : 'This basket is archived. Unarchive it to change this item.'}
        amount={`${formatAmountValue(summaryItem?.lastPlan ?? 0)} ${it.currency}`}
        basketName={it.bucket.name}
        basketHref={`/budget/basket/${bucketId}?month=${it.month}`}
        recordHref={null}
        lineLink={mode === 'incomeHistory' ? { href: incomeLineHref(itemId), label: 'Open its income line.' } : undefined}
      />
    );
  }

  if (!line) {
    // No line this month (not started, retired, another month's): the item
    // still opens (brief 19 Dec 2026), with its usual plan.
    if (!it.loading && it.raw && it.bucket) {
      const monthName = monthTitle(it.month).split(' ')[0];
      const income = it.bucket.type === 'Income';
      const t = plan.target(itemId);
      return (
        <>
          <OffMonthItem
            name={summaryItem?.name ?? it.raw.name}
            line={`${summaryItem?.retired ? 'Retired. ' : ''}${notPlannedText((it.bucket.type ?? 'Expense') as FlowType, it.month, false)}.`}
            amount={`${formatAmountValue(summaryItem?.lastPlan ?? 0)} ${it.currency}`}
            basketName={it.bucket.name}
            basketHref={`/budget/basket/${bucketId}?month=${it.month}`}
            recordHref={t?.recordHref ?? it.addExpenseHref}
            recordLabel={t?.recordLabel}
            unplannedWord={income ? 'income not expected' : 'unplanned spending'}
            plan={it.bucket.managed ? undefined : { label: `Plan for ${monthName}`, onSelect: () => plan.openPlan(itemId) }}
            onRestore={summaryItem?.retired && t ? () => (t.onLine ? void plan.restore(itemId) : life.restore({ bucketId, itemId, name: t.name })) : undefined}
          />
          {plan.sheet && plan.sheetTarget && (
            <PlanSheet
              mode={plan.sheet.mode}
              name={plan.sheetTarget.name}
              monthName={monthName}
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
          {life.dialogs}
        </>
      );
    }
    return <ScreenState loading={it.loading} error={!it.loading ? 'This item could not be found.' : null} />;
  }

  const ctx: ColumnContext = {
    month: it.month,
    daysLeft: v.daysLeft,
    past: v.phase === 'past',
    accounts: v.accounts,
    incomeLines: v.incomeLines.map((l) => ({ itemId: l.itemId, name: l.name })),
    askScope: (l) => scope.ask(l.name, it.month),
    editAmount: (line, amount, edit) => v.editAmount(line, amount, edit, scope.askRecorded),
    editDate: v.editDate,
    setField: v.setField,
    markPaid: v.markPaid,
    onError: (message) => showToast(message),
  };

  const columns: ColumnDef<PaymentRow>[] = [
    { id: 'date', label: 'Date', type: 'date', width: 120, value: (r) => r.date },
    { id: 'name', label: 'Name', type: 'text', width: 240, value: (r) => r.note || r.name, render: (r) => <Link className={bm.relation} href={r.href}>{r.note || r.name}</Link> },
    { id: 'amount', label: 'Amount', type: 'currency', width: 130, value: (r) => Math.abs(r.amount), calc: 'sum' },
    { id: 'account', label: 'Account', type: 'text', width: 160, value: (r) => r.method },
  ];

  return (
    <div className={bm.page}>
      <LinePeekContent
        line={line}
        ctx={ctx}
        currency={it.currency}
        compactTitle={false}
        onSkip={async (l) => {
          await v.bulkSkip([l]);
          router.push(`/budget/basket/${bucketId}?month=${it.month}`);
        }}
      />
      <Block
        title="Payments"
        actions={
          <Link href={it.addExpenseHref} className={bm.ghostButton}>
            <Plus size={14} strokeWidth={2.25} aria-hidden /> Record a payment
          </Link>
        }
      >
        <Database<PaymentRow>
          id="item.payments"
          label={`Payments for ${line.name}`}
          noun={['payment', 'payments']}
          rows={it.rows}
          rowKey={(r) => r.id}
          columns={columns}
          defaultGroup="none"
          card={{ title: (r) => r.note || r.name }}
          onOpen={(r) => router.push(r.href)}
          emptyText="Nothing recorded against this line yet."
        />
      </Block>
      <Block title="Notes">
        <NotesBlock bucketId={bucketId} itemId={itemId} initial={it.raw?.notes ?? ''} />
      </Block>
      {scope.dialog}
    </div>
  );
}
