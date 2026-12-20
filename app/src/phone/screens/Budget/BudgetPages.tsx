'use client';

// Budget on a phone (money planning brief, revision 4, section 2): the
// Overview (N1) and one page per area (N3 to N6). Each is a white Budget
// card, its lists and the most urgent callout; the Menu and + buttons sit
// below (the app layout's BottomActions). Everything shown comes worked
// out from logic/budgetPages; this file only lays it out.

import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLogic } from '@/src/logic/budgetPages/useLogic';
import { MonthPicker } from '@/src/phone/screens/Planning/MinimalParts';
import { BudgetCard, Callout, MoneyList, MoneyRow, MovesBanner, type MovesBannerView } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { seeAllHref, type BudgetArea, type BudgetPageView, type PageList } from '@/src/viewmodels/budgetPages';
import styles from './BudgetPages.module.css';

export function BudgetPage({ area }: { area: BudgetArea | 'overview' }) {
  const v = useLogic(area);
  return <BudgetPageLayout area={area} {...v} />;
}

/** The page itself, from figures already worked out (also the dev preview on the sample month). */
export function BudgetPageLayout({
  area,
  month,
  setMonth,
  page,
  banner,
  all,
  withMonth,
  loading,
}: {
  area: BudgetArea | 'overview';
  month: string;
  setMonth: (month: string) => void;
  page: BudgetPageView;
  /** The list shown alone in full (?all=), or none. */
  all: string | null;
  banner: MovesBannerView | null;
  withMonth: (href: string) => string;
  loading: boolean;
}) {
  const back = area === 'overview' ? null : all ? withMonth(`/budget/${area}`) : withMonth('/budget');

  const every: PageList[] = [{ key: '1', ...page.list }, ...(page.more ?? [])];
  const lists = all ? every.filter((l) => l.key === (every.some((x) => x.key === all) ? all : '1')) : every;

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        {back && (
          <Link href={back} className={styles.back} aria-label={all ? `Back to ${page.title}` : 'Back to Overview'}>
            <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
          </Link>
        )}
        <h1 className={styles.title}>{page.title}</h1>
        <MonthPicker month={month} onMonth={setMonth} chip />
      </header>

      <ScreenState loading={loading} />

      {!loading && (
        <>
          {!all &&
            [page.card, page.report].map(
              (card) =>
                card && (
                  <BudgetCard
                    key={card.label}
                    label={card.label}
                    pill={card.pill}
                    figure={formatMoney(card.figure)}
                    line={card.line}
                    parts={card.parts}
                    format={formatMoney}
                    stats={card.stats.map((s) => ({ label: s.label, value: formatMoney(s.value) }))}
                  />
                )
            )}

          {lists.map((l) => (
            <section key={l.key} className={styles.section}>
              <div className={styles.listHead}>
                <h2>
                  {l.title} <span>{l.count}</span>
                </h2>
                {l.link && (
                  <Link href={withMonth(l.link.href)} className={styles.link}>
                    {l.link.label}
                  </Link>
                )}
              </div>
              <div className={styles.bleed}>
                {l.rows.length === 0 ? (
                  <p className={styles.empty}>{l.key === 'covered' ? 'Nothing paid yet this month.' : l.key === 'baskets' ? 'No baskets planned this month.' : EMPTY[area]}</p>
                ) : (
                  <MoneyList seeAll={!all && l.total > l.rows.length ? l.total : null} seeAllHref={area === 'overview' ? undefined : withMonth(seeAllHref(area, l.key))}>
                    {l.rows.map((r) => (
                      <MoneyRow
                        key={r.key}
                        name={r.name}
                        detail={r.detailTone ? <span className={styles.warn}>{r.detail}</span> : r.detail}
                        amount={formatMoney(r.amount)}
                        caption={r.caption}
                        captionTone={r.captionTone}
                        ring={r.ring}
                        href={r.href ? withMonth(r.href) : undefined}
                      />
                    ))}
                  </MoneyList>
                )}
              </div>
            </section>
          ))}

          {!all &&
            page.wallets?.map((w) => (
              <Link key={w.id} href={`/wallets/${w.id}`} className={styles.wallet}>
                <span className={styles.walletText}>
                  <span className={styles.walletName}>{w.name}</span>
                  <span className={styles.walletDetail}>{w.detail}</span>
                </span>
                <span className={styles.walletAmount}>{formatMoney(w.amount)}</span>
                <ChevronRight size={18} strokeWidth={2} aria-hidden />
              </Link>
            ))}

          {!all && page.callout && <Callout tone={page.callout.tone} title={page.callout.title} text={page.callout.text} action={{ label: page.callout.action.label, href: withMonth(page.callout.action.href) }} />}

          {area === 'overview' && <MovesBanner banner={banner} href={withMonth('/budget/transfers')} />}
        </>
      )}
    </div>
  );
}

const EMPTY: Record<BudgetArea | 'overview', string> = {
  overview: 'Nothing planned for this month yet.',
  expenses: 'Nothing left to pay this month.',
  income: 'No income lines yet. Add one to plan what it pays for.',
  savings: 'No goals yet. Start one to plan what to set aside.',
  transfers: 'No money needs to move between wallets this month.',
};
