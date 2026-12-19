'use client';

// A basket on a phone (money planning brief, revision 4, 5.4, B4): Items
// and Activity switched by a segmented control at the top of the content
// (1.2). The hero is a white card (decision 8). Under the heading, the
// month note; every item is listed, those not planned this month muted,
// and the basket's own facts close the page (brief 19 Dec 2026).
//
// Basket edit (19 Dec 2026): Edit and a More menu in the header (Add item,
// Print, Duplicate, Archive, and Delete only when nothing was ever linked),
// the month switcher under the heading, every row opening its item (with
// Edit and Plan for <Month> on a swipe), and About rows opening Edit at
// that field. Every figure comes from basketMonthSummary.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Archive, CalendarPlus, ChevronLeft, ChevronRight, Copy, MoreHorizontal, Pencil, Plus, Printer, Trash2, Undo2 } from 'lucide-react';
import { useBasketPage, type BasketView } from '@/src/logic/basketPage/useLogic';
import { BASKET_DELETE_REFUSED, useBasketActions } from '@/src/logic/basketPage/useBasketActions';
import { monthName } from '@/src/logic/basketPage/usePlanActions';
import { MoneyList, MoneyRing, MoneyRow, SegmentedControl } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { ActionMenu, type ActionMenuItem } from '@/src/widgets/ActionMenu/ActionMenu';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { SwipeRow } from '@/src/widgets/SwipeRow/SwipeRow';
import { PlanSheet } from '@/src/widgets/PlanSheet/PlanSheet';
import { useArchiveBasket } from '@/src/widgets/ArchiveBasket/ArchiveBasket';
import { useItemLife } from '@/src/widgets/ItemLife/ItemLife';
import { ReceiptSheet } from '@/src/phone/screens/PlanningBucket/ReceiptSheet';
import { basketMode, incomeLineHref, INCOME_HISTORY_NOTE, type BasketDetail, type BasketOverview } from '@/src/viewmodels/basketDetail';
import type { FlowType } from '@/src/shared/budget/flow';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

const VIEWS: { value: BasketView; label: string }[] = [
  { value: 'items', label: 'Items' },
  { value: 'activity', label: 'Activity' },
];

const BACK: Record<FlowType, { href: string; label: string }> = {
  Expense: { href: '/budget/expenses', label: 'Back to Expenses' },
  Income: { href: '/budget/income', label: 'Back to Income' },
  Savings: { href: '/budget/savings', label: 'Back to Savings' },
  Transfer: { href: '/budget/transfers', label: 'Back to Transfers' },
};

/** About rows open Edit at that field. */
const FOCUS: Record<string, string> = { Kind: 'type', 'Fixed or Variable': 'kind', 'Funded by': 'funding', Notes: 'notes' };

const addMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export function BasketScreen({ basketId }: { basketId: string }) {
  const b = useBasketPage(basketId);
  const router = useRouter();
  const name = b.basket?.name ?? 'This basket';
  const a = useBasketActions(basketId, b.month, name);
  const life = useItemLife(basketId);
  const archive = useArchiveBasket(() => router.replace('/baskets'));
  const editHref = `/baskets/${encodeURIComponent(basketId)}/edit`;
  const basket = b.basket;
  // Archived: Unarchive only; an archived Income basket is read-only history.
  const mode = basketMode(basket);
  const live = mode === 'live';
  const menu: ActionMenuItem[] = !basket
    ? []
    : mode === 'incomeHistory'
      ? []
      : mode === 'archived'
        ? [{ key: 'unarchive', label: 'Unarchive', icon: <Undo2 size={16} strokeWidth={2} />, onSelect: () => void a.unarchive() }]
        : [
        ...(basket.managed ? [] : [{ key: 'add', label: 'Add item', icon: <Plus size={16} strokeWidth={2} />, onSelect: () => router.push(b.addHref) }]),
        { key: 'print', label: 'Print', icon: <Printer size={16} strokeWidth={2} />, onSelect: a.openPrint },
        ...(basket.managed ? [] : [{ key: 'duplicate', label: 'Duplicate', icon: <Copy size={16} strokeWidth={2} />, onSelect: () => void a.duplicate() }]),
        ...(basket.managed
          ? []
          : basket.archived
            ? [{ key: 'unarchive', label: 'Unarchive', icon: <Undo2 size={16} strokeWidth={2} />, onSelect: () => void a.unarchive() }]
            : [{ key: 'archive', label: 'Archive', icon: <Archive size={16} strokeWidth={2} />, divider: true, hint: life.basketLinked ? BASKET_DELETE_REFUSED : undefined, onSelect: () => archive.ask({ id: basketId, name: basket.name }) }]),
        ...(basket.managed || life.basketLinked ? [] : [{ key: 'delete', label: 'Delete', icon: <Trash2 size={16} strokeWidth={2} />, danger: true, onSelect: a.askDelete }]),
      ];
  const sheet = b.plan.sheet && b.plan.sheetTarget;
  return (
    <>
      <BasketLayout
        detail={b.detail}
        overview={b.overview}
        loading={b.loading}
        view={b.view}
        onView={b.setView}
        addHref={b.addHref}
        month={b.month}
        onMonth={b.setMonth}
        editHref={basket && live ? editHref : undefined}
        menu={menu}
        readOnly={!live}
        banner={mode === 'incomeHistory' ? INCOME_HISTORY_NOTE : null}
        itemHref={mode === 'incomeHistory' ? incomeLineHref : undefined}
        onPlanItem={live ? (itemId) => b.plan.openPlan(itemId) : undefined}
        itemEditHref={live ? (itemId) => b.plan.target(itemId)?.editHref ?? null : undefined}
      />
      {sheet && b.plan.sheet && (
        <PlanSheet
          mode={b.plan.sheet.mode}
          name={sheet.name}
          monthName={monthName(b.month)}
          prefill={sheet.prefill}
          label={sheet.label}
          dueDay={sheet.dueDay}
          showDue={sheet.showDue}
          busy={b.plan.busy}
          error={b.plan.error}
          onSave={(amount, day, scope) => void b.plan.save(amount, day, scope)}
          onCancel={b.plan.closeSheet}
        />
      )}
      {a.printing && <ReceiptSheet bucketId={basketId} month={b.month} onClose={a.closePrint} />}
      {a.deleting && (
        <ConfirmDialog
          title={`Delete ${name}?`}
          message="Nothing has ever been recorded against it. It and its items are deleted for good."
          confirmLabel={a.busy ? 'Deleting…' : 'Delete'}
          cancelLabel="Keep it"
          onConfirm={() => void a.confirmDelete()}
          onCancel={a.cancelDelete}
        />
      )}
      {archive.dialog}
      {life.dialogs}
    </>
  );
}

/** Presentational: the dev preview renders it with the sample month. */
export function BasketLayout({
  detail: d,
  overview: o = null,
  loading,
  view,
  onView,
  addHref,
  month,
  onMonth,
  editHref,
  menu = [],
  onPlanItem,
  itemEditHref,
  readOnly = false,
  banner = null,
  itemHref,
}: {
  detail: BasketDetail | null;
  /** The basket itself, whatever the month (brief 19 Dec 2026): never a blank page. */
  overview?: BasketOverview | null;
  loading: boolean;
  view: BasketView;
  onView: (v: BasketView) => void;
  addHref: string;
  month: string;
  /** The month switcher (basket edit, Task 4.1). */
  onMonth?: (month: string) => void;
  editHref?: string;
  menu?: ActionMenuItem[];
  /** Swipe left on a row: Plan for <Month>. */
  onPlanItem?: (itemId: string) => void;
  /** Swipe right on a row: Edit. */
  itemEditHref?: (itemId: string) => string | null;
  /** Archived: no Add item. */
  readOnly?: boolean;
  /** A note at the top ("Income now lives on income lines."). */
  banner?: string | null;
  /** Where an item row opens, when not its item page. */
  itemHref?: (itemId: string) => string;
}) {
  const withMonth = (href?: string) => (href ? `${href}?month=${month}` : undefined);
  const items = o?.items ?? [];
  const shown = view === 'activity' && d ? d.activity : null;
  const back = BACK[o?.type ?? 'Expense'];
  const title = d?.title ?? o?.title ?? 'Basket';
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href={`${back.href}?month=${month}`} className={styles.back} aria-label={back.label}>
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>{title}</h1>
        {(editHref || menu.length > 0) && (
          <span className={styles.headActions}>
            {editHref && (
              <Link href={editHref} className={styles.back} aria-label={`Edit ${title}`}>
                <Pencil size={18} strokeWidth={2.25} aria-hidden />
              </Link>
            )}
            {menu.length > 0 && <ActionMenu items={menu} ariaLabel={`More for ${title}`} triggerIcon={<MoreHorizontal size={20} strokeWidth={2.25} />} triggerClassName={styles.back} />}
          </span>
        )}
      </header>
      {onMonth && (
        <nav className={styles.monthStep} aria-label="Month">
          <button type="button" onClick={() => onMonth(addMonth(month, -1))} aria-label={`Previous month, ${monthName(addMonth(month, -1))}`}>
            <ChevronLeft size={18} strokeWidth={2.25} aria-hidden />
          </button>
          <span aria-live="polite">
            {monthName(month)} {month.slice(0, 4)}
          </span>
          <button type="button" onClick={() => onMonth(addMonth(month, 1))} aria-label={`Next month, ${monthName(addMonth(month, 1))}`}>
            <ChevronRight size={18} strokeWidth={2.25} aria-hidden />
          </button>
        </nav>
      )}
      <ScreenState loading={loading} />
      {!loading && !d && !o && <p className={styles.missing}>This basket could not be found.</p>}
      {!loading && banner && <p className={styles.monthNote}>{banner}</p>}
      {!loading && o && (
        <Link href={o.note.href} className={styles.monthNote} data-tone={o.note.tone}>
          {o.note.text}
        </Link>
      )}
      {!loading && (d || o) && (
        <>
          {d && <SegmentedControl options={VIEWS} value={view} onChange={onView} label="Basket view" />}
          {d && (
            <section className={styles.goalHero} aria-label={d.hero.label}>
              <div className={styles.goalTop}>
                <span className={styles.goalRing}>
                  <MoneyRing size={72} share={d.hero.percent / 100} label={`${d.hero.percent}% paid`} />
                  <strong aria-hidden>{d.hero.percent}%</strong>
                </span>
                <span className={styles.goalText}>
                  <span className={styles.goalLabel}>{d.hero.label}</span>
                  <span className={styles.goalFigure}>{formatMoney(d.hero.figure)}</span>
                  <span className={styles.goalLabel}>{d.hero.line}</span>
                </span>
              </div>
              <dl className={styles.stats}>
                {d.hero.stats.map((s) => (
                  <div key={s.label}>
                    <dt>{s.label}</dt>
                    <dd>{s.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          <div className={styles.listHead}>
            <h2>
              {shown ? 'Paid this month' : 'Items'} <span>{shown ? shown.length : items.length}</span>
            </h2>
            {!shown && !readOnly && (
              <Link href={addHref} className={styles.linkButton}>
                Add item
              </Link>
            )}
          </div>
          <div className={styles.bleed}>
            {shown ? (
              shown.length === 0 ? (
                <p className={styles.emptyRow}>Nothing paid yet this month.</p>
              ) : (
                <MoneyList>
                  {shown.map((r) => (
                    <MoneyRow key={r.key} name={r.name} detail={r.detail} amount={formatMoney(r.amount)} caption={r.caption} captionTone={r.captionTone} ring={r.ring} href={withMonth(r.href)} />
                  ))}
                </MoneyList>
              )
            ) : items.length === 0 ? (
              <p className={styles.emptyRow}>No items yet.</p>
            ) : (
              <MoneyList>
                {items.map((r) => (
                  <SwipeRow
                    key={r.key}
                    label={r.name}
                    editHref={itemEditHref?.(r.itemId) ?? null}
                    action={onPlanItem ? { label: `Plan for ${monthName(month)}`, icon: <CalendarPlus size={18} strokeWidth={2} aria-hidden />, onSelect: () => onPlanItem(r.itemId) } : null}
                  >
                    <MoneyRow
                      name={r.name}
                      detail={r.detail || undefined}
                      amount={formatMoney(r.amount)}
                      caption={r.caption ?? undefined}
                      muted={!r.active}
                      // The ring is this month's progress (actual of planned); a dashed one keeps muted rows in line.
                      ring={r.share !== null ? { share: Math.min(1, r.share), tone: r.share >= 1 ? 'good' : 'primary' } : { share: 0, dashed: true }}
                      href={itemHref ? itemHref(r.itemId) : withMonth(r.href)}
                      chevron
                    />
                  </SwipeRow>
                ))}
              </MoneyList>
            )}
          </div>
          {o && !shown && (
            <>
              <div className={styles.listHead}>
                <h2>About</h2>
              </div>
              <dl className={styles.facts}>
                {o.facts.map((f) =>
                  editHref && FOCUS[f.label] ? (
                    <Link key={f.label} href={`${editHref}?focus=${FOCUS[f.label]}`} aria-label={`Edit ${f.label}`}>
                      <dt>{f.label}</dt>
                      <dd>
                        {f.value}
                        <ChevronRight size={16} strokeWidth={2} aria-hidden />
                      </dd>
                    </Link>
                  ) : (
                    <div key={f.label}>
                      <dt>{f.label}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  )
                )}
              </dl>
            </>
          )}
        </>
      )}
    </div>
  );
}
