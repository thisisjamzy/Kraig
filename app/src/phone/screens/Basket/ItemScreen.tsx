'use client';

// One basket item on a phone (money planning brief, revision 4, 5.4, B5):
// what funds it, the money to move for it, the wallet today, its date
// (Change date asks through B10) and Pay now.

import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useItemPage } from '@/src/logic/basketPage/useLogic';
import { BudgetCard } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { MovePaymentSheet } from '@/src/widgets/MovePayment/MovePaymentSheet';
import type { ItemDetail, ItemRowView } from '@/src/viewmodels/basketDetail';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

type Logic = ReturnType<typeof useItemPage>;

export function ItemScreen({ basketId, itemId }: { basketId: string; itemId: string }) {
  const i = useItemPage(basketId, itemId);
  return (
    <>
      <ItemLayout detail={i.detail} offMonth={i.offMonth} loading={i.loading} month={i.month} payHref={i.payHref} onChangeDate={i.payment ? i.openChange : null} />
      {i.changing && i.payment && <MovePaymentSheet payment={i.payment} to={i.payment.due} pickDate busy={i.busy} error={i.error} onMove={(to, scope) => void i.move(to, scope)} onCancel={i.closeChange} />}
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
  offMonth: off = null,
  loading,
  month,
  payHref,
  onChangeDate,
}: {
  detail: ItemDetail | null;
  /** The item when it has no line this month (brief 19 Dec 2026). */
  offMonth?: Logic['offMonth'];
  loading: boolean;
  month: string;
  payHref: Logic['payHref'];
  onChangeDate: (() => void) | null;
}) {
  const basketId = d?.basketId ?? off?.basketId ?? null;
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href={basketId ? `/budget/basket/${encodeURIComponent(basketId)}?month=${month}` : `/budget/expenses?month=${month}`} className={styles.back} aria-label="Back to the basket">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>{d?.title ?? off?.title ?? 'Item'}</h1>
      </header>
      <ScreenState loading={loading} />
      {!loading && !d && !off && <p className={styles.missing}>This item could not be found.</p>}
      {!loading && !d && off && (
        <>
          <BudgetCard label="Usual plan" figure={formatMoney(off.amount)} line={off.line} tags={[]} />
          <Rows rows={[{ key: 'basket', name: 'Basket', detail: `${off.basketName}. Anything recorded counts as unplanned spending here.`, amount: null, href: `/budget/basket/${encodeURIComponent(off.basketId)}` }]} month={month} />
          <div className={styles.actions}>
            <span />
            <Link href={off.recordHref} className={styles.primary}>
              Record a payment
            </Link>
          </div>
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
