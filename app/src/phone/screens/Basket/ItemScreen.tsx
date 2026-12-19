'use client';

// One basket item on a phone (money planning brief, revision 4, 5.4, B5):
// what funds it, the money to move for it, the wallet today, its date
// (Change date asks through B10) and Pay now. Brief 19 Dec 2026, basket
// edit: Edit and a More menu (Change amount, Retire or Restore, Delete when
// nothing is linked, Move to another basket, Record), and for a month it is
// not planned in, "Not planned for <Month>." with Plan for <Month>.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Archive, ChevronLeft, ChevronRight, Coins, MoreHorizontal, MoveRight, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import { useItemPage } from '@/src/logic/basketPage/useLogic';
import { monthName } from '@/src/logic/basketPage/usePlanActions';
import { BudgetCard } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { MovePaymentSheet } from '@/src/widgets/MovePayment/MovePaymentSheet';
import { ActionMenu, type ActionMenuItem } from '@/src/widgets/ActionMenu/ActionMenu';
import { MoveItemSheet, PlanSheet } from '@/src/widgets/PlanSheet/PlanSheet';
import { useItemLife } from '@/src/widgets/ItemLife/ItemLife';
import { incomeLineHref, INCOME_HISTORY_NOTE, type ItemDetail, type ItemRowView } from '@/src/viewmodels/basketDetail';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

type Logic = ReturnType<typeof useItemPage>;

export function ItemScreen({ basketId, itemId }: { basketId: string; itemId: string }) {
  const i = useItemPage(basketId, itemId);
  const router = useRouter();
  const life = useItemLife(basketId);
  const t = i.target;
  const p = i.panel;
  const lifeItem = { bucketId: basketId, itemId, name: p?.title ?? t?.name ?? 'This item' };
  // An archived basket's item has no actions (Unarchive the basket first).
  const live = i.mode === 'live';
  const menu: ActionMenuItem[] =
    t && p && live
      ? [
          { key: 'amount', label: 'Change amount', icon: <Coins size={16} strokeWidth={2} />, onSelect: () => i.plan.openChange(itemId) },
          p.retired
            ? { key: 'restore', label: 'Restore', icon: <Undo2 size={16} strokeWidth={2} />, onSelect: () => (t.onLine ? void i.plan.restore(itemId) : life.restore(lifeItem)) }
            : { key: 'retire', label: 'Retire', icon: <Archive size={16} strokeWidth={2} />, onSelect: () => (t.onLine ? void i.plan.retireLine(itemId) : life.askRetire(lifeItem, i.month)) },
          ...(!t.onLine && life.canDelete(lifeItem) ? [{ key: 'delete', label: 'Delete', icon: <Trash2 size={16} strokeWidth={2} />, danger: true, onSelect: () => life.askDelete(lifeItem) }] : []),
          ...(t.canMove ? [{ key: 'move', label: 'Move to another basket', icon: <MoveRight size={16} strokeWidth={2} />, onSelect: () => i.plan.openMove(itemId) }] : []),
          { key: 'record', label: t.recordLabel, icon: <Plus size={16} strokeWidth={2} />, onSelect: () => router.push(t.recordHref) },
        ]
      : [];
  const sheet = i.plan.sheet && i.plan.sheetTarget;
  const moving = i.plan.moving && i.plan.movingTarget;
  return (
    <>
      <ItemLayout
        detail={i.detail}
        panel={p}
        target={live ? t : null}
        menu={menu}
        onPlan={live ? () => i.plan.openPlan(itemId) : undefined}
        lineHref={i.mode === 'incomeHistory' ? incomeLineHref(itemId) : null}
        onRestore={live && p?.retired && t ? () => (t.onLine ? void i.plan.restore(itemId) : life.restore(lifeItem)) : null}
        loading={i.loading}
        month={i.month}
        payHref={live ? i.payHref : null}
        onChangeDate={live && i.payment ? i.openChange : null}
      />
      {i.changing && i.payment && <MovePaymentSheet payment={i.payment} to={i.payment.due} pickDate busy={i.busy} error={i.error} onMove={(to, scope) => void i.move(to, scope)} onCancel={i.closeChange} />}
      {sheet && i.plan.sheet && (
        <PlanSheet
          mode={i.plan.sheet.mode}
          name={sheet.name}
          monthName={monthName(i.month)}
          prefill={sheet.prefill}
          label={sheet.label}
          dueDay={sheet.dueDay}
          showDue={sheet.showDue}
          busy={i.plan.busy}
          error={i.plan.error}
          onSave={(amount, day, scope) => void i.plan.save(amount, day, scope)}
          onCancel={i.plan.closeSheet}
        />
      )}
      {moving && <MoveItemSheet name={moving.name} targets={i.plan.moveTargets} busy={i.plan.busy} error={i.plan.error} onMove={(to) => void i.plan.moveTo(to)} onCancel={i.plan.closeMove} />}
      {life.dialogs}
    </>
  );
}

function Rows({ rows, month }: { rows: ItemRowView[]; month: string }) {
  return (
    <div className={styles.card}>
      {rows.map((r) => {
        const body = (
          <span className={styles.useTop}>
            <span className={styles.useText}>
              <span className={styles.useName}>{r.name}</span>
              <span className={styles.useDetail}>{r.detail}</span>
            </span>
            {r.amount !== null && <span className={styles.useAmount}>{r.amount}</span>}
            {r.href && <ChevronRight size={18} strokeWidth={2} aria-hidden />}
          </span>
        );
        return r.href ? (
          <Link key={r.key} href={r.href.includes('?') ? r.href : `${r.href}?month=${month}`} className={styles.use}>
            {body}
          </Link>
        ) : (
          <div key={r.key} className={styles.use}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** Presentational: the dev preview renders it with the sample month. */
export function ItemLayout({
  detail: d,
  panel: p = null,
  target: t = null,
  menu = [],
  onPlan,
  onRestore = null,
  loading,
  month,
  payHref,
  onChangeDate,
  lineHref = null,
}: {
  detail: ItemDetail | null;
  /** The item in the month in view, from the basket's month summary. */
  panel?: Logic['panel'];
  target?: Logic['target'];
  menu?: ActionMenuItem[];
  onPlan?: () => void;
  onRestore?: (() => void) | null;
  loading: boolean;
  month: string;
  payHref: Logic['payHref'];
  onChangeDate: (() => void) | null;
  /** An archived Income basket's item: its income line, where it is changed. */
  lineHref?: string | null;
}) {
  const basketId = d?.basketId ?? p?.basketId ?? null;
  const name = monthName(month);
  const income = p?.type === 'Income';
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href={basketId ? `/budget/basket/${encodeURIComponent(basketId)}?month=${month}` : `/budget/expenses?month=${month}`} className={styles.back} aria-label="Back to the basket">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>{d?.title ?? p?.title ?? 'Item'}</h1>
        {t && (
          <span className={styles.headActions}>
            <Link href={t.editHref} className={styles.back} aria-label={`Edit ${t.name}`}>
              <Pencil size={18} strokeWidth={2.25} aria-hidden />
            </Link>
            {menu.length > 0 && <ActionMenu items={menu} ariaLabel={`More for ${t.name}`} triggerIcon={<MoreHorizontal size={20} strokeWidth={2.25} />} triggerClassName={styles.back} />}
          </span>
        )}
      </header>
      <ScreenState loading={loading} />
      {!loading && !d && !p && <p className={styles.missing}>This item could not be found.</p>}
      {!loading && lineHref && (
        <Link href={lineHref} className={styles.monthNote}>
          {INCOME_HISTORY_NOTE} Open this income line to change it.
        </Link>
      )}
      {!loading && p?.notPlanned && (
        <section className={styles.notPlannedCard} aria-label={p.notPlanned}>
          <p>{p.notPlanned}</p>
          <div className={styles.actions}>
            {onPlan && (
              <button type="button" className={styles.primary} onClick={onPlan}>
                Plan for {name}
              </button>
            )}
            {onRestore && (
              <button type="button" className={styles.secondary} onClick={onRestore}>
                Restore
              </button>
            )}
          </div>
        </section>
      )}
      {!loading && !d && p && (
        <>
          <BudgetCard
            label={p.active ? (income ? `Expected in ${name}` : `Planned for ${name}`) : 'Last plan'}
            figure={formatMoney(p.active ? p.planned : p.lastPlan)}
            line={p.active ? (income ? `Received ${formatMoney(p.actual)} so far.` : `${formatMoney(p.actual)} recorded so far.`) : `Anything recorded in ${name} counts as ${income ? 'not expected' : 'unplanned'} in ${p.basketName}.`}
            tags={[]}
          />
          <Rows rows={[{ key: 'basket', name: 'Basket', detail: p.basketName, amount: null, href: `/budget/basket/${encodeURIComponent(p.basketId)}` }]} month={month} />
          {t && (
            <div className={styles.actions}>
              <span />
              <Link href={t.recordHref} className={styles.primary}>
                {t.recordLabel}
              </Link>
            </div>
          )}
        </>
      )}
      {!loading && d && (
        <>
          <BudgetCard label={d.hero.label} figure={formatMoney(d.hero.figure)} line={d.hero.line} tags={d.hero.pills} />
          <Rows rows={d.money} month={month} />
          <Rows rows={d.facts} month={month} />
          {!d.paid && (
            <div className={styles.actions}>
              {onChangeDate ? (
                <button type="button" className={styles.secondary} onClick={onChangeDate}>
                  Change date
                </button>
              ) : (
                <span />
              )}
              {payHref && (
                <Link href={payHref} className={styles.primary}>
                  Pay now
                </Link>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
