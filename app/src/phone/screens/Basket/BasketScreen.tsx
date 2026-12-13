'use client';

// A basket on a phone (money planning brief, revision 4, 5.4, B4): Items
// and Activity switched by a segmented control at the top of the content
// (1.2). The hero is a white card (decision 8).

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { useBasketPage, type BasketView } from '@/src/logic/basketPage/useLogic';
import { MoneyList, MoneyRing, MoneyRow, SegmentedControl } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import type { BasketDetail } from '@/src/viewmodels/basketDetail';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

const VIEWS: { value: BasketView; label: string }[] = [
  { value: 'items', label: 'Items' },
  { value: 'activity', label: 'Activity' },
];

export function BasketScreen({ basketId }: { basketId: string }) {
  const b = useBasketPage(basketId);
  return <BasketLayout detail={b.detail} loading={b.loading} view={b.view} onView={b.setView} addHref={b.addHref} month={b.month} />;
}

/** Presentational: the dev preview renders it with the sample month. */
export function BasketLayout({ detail: d, loading, view, onView, addHref, month }: { detail: BasketDetail | null; loading: boolean; view: BasketView; onView: (v: BasketView) => void; addHref: string; month: string }) {
  const withMonth = (href?: string) => (href ? `${href}?month=${month}` : undefined);
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href={`/budget/expenses?month=${month}`} className={styles.back} aria-label="Back to Expenses">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>{d?.title ?? 'Basket'}</h1>
      </header>
      <ScreenState loading={loading} />
      {!loading && !d && <p className={styles.missing}>Nothing planned in this basket this month.</p>}
      {!loading && d && (
        <>
          <SegmentedControl options={VIEWS} value={view} onChange={onView} label="Basket view" />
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
          <div className={styles.listHead}>
            <h2>
              {view === 'items' ? 'Items' : 'Paid this month'} <span>{view === 'items' ? d.items.length : d.activity.length}</span>
            </h2>
            {view === 'items' && (
              <Link href={addHref} className={styles.linkButton}>
                Add item
              </Link>
            )}
          </div>
          <div className={styles.bleed}>
            {(view === 'items' ? d.items : d.activity).length === 0 ? (
              <p className={styles.emptyRow}>{view === 'items' ? 'No items yet.' : 'Nothing paid yet this month.'}</p>
            ) : (
              <MoneyList>
                {(view === 'items' ? d.items : d.activity).map((r) => (
                  <MoneyRow key={r.key} name={r.name} detail={r.detail} amount={formatMoney(r.amount)} caption={r.caption} captionTone={r.captionTone} ring={r.ring} href={withMonth(r.href)} />
                ))}
              </MoneyList>
            )}
          </div>
        </>
      )}
    </div>
  );
}
