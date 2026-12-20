'use client';

// Budget on a wide screen (money planning brief, revision 4, W1). The four
// areas are compact white Budget cards that act as tabs (the selected one
// has a 2px primary border); the selected area's lists sit on the left and
// Needs you on the right, with every callout from the four areas and the
// transfer charges line. No description under the title. Tablet: the cards
// in a 2 by 2 grid and Needs you under the lists.

import { useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import { useLogic } from '@/src/logic/budgetPages/useLogic';
import { TopBarActions, TopBarTitle } from '@/src/widgets/AppShell/TopBarSlot';
import { useBreadcrumb } from '@/src/widgets/AppShell/breadcrumb';
import { BudgetCard, Callout, MoneyList, MoneyRing, MoneyRow } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { MonthPicker } from '@/src/widgets/Database/MonthPicker';
import { webBudget, type WebBudget } from '@/src/viewmodels/webBudget';
import type { BudgetArea } from '@/src/viewmodels/budgetPages';
import styles from './BudgetWeb.module.css';

const AREAS: BudgetArea[] = ['expenses', 'income', 'savings', 'transfers'];

export function BudgetWebScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const fromUrl = params.get('area');
  const area: BudgetArea = AREAS.includes(fromUrl as BudgetArea) ? (fromUrl as BudgetArea) : 'expenses';
  const { month, setMonth, withMonth, live, unaccounted, offerNames } = useLogic('overview');
  const view = useMemo(
    () => webBudget({ input: live.input, month: live.month, fmt: formatMoney, walletName: live.walletName, unaccounted }, area, live.walletType, offerNames),
    [area, live.input, live.month, live.walletName, live.walletType, offerNames, unaccounted]
  );
  useBreadcrumb([{ label: 'Money', href: '/home' }, { label: 'Budget', href: '/budget' }]);

  const pick = (next: BudgetArea) => {
    const q = new URLSearchParams(window.location.search);
    q.set('area', next);
    router.replace(`/budget?${q.toString()}`, { scroll: false });
  };

  return (
    <div className={styles.page}>
      <TopBarTitle>
        <div>
          <h1>Budget</h1>
        </div>
      </TopBarTitle>
      <TopBarActions>
        <MonthPicker value={month} onChange={setMonth} />
        <Link href="/budget/basket/new" className={styles.primary}>
          <Plus size={18} strokeWidth={2} aria-hidden />
          New basket
        </Link>
      </TopBarActions>

      {live.loading ? <ScreenState loading /> : <BudgetWebLayout view={view} area={area} onPick={pick} withMonth={withMonth} />}
    </div>
  );
}

/** W1's cards, lists and Needs you (also the sample preview). */
export function BudgetWebLayout({ view, area, onPick, withMonth = (h) => h }: { view: WebBudget; area: BudgetArea; onPick: (area: BudgetArea) => void; withMonth?: (href: string) => string }) {
  return (
    <>
          <div className={styles.summary}>
            {view.summary.map((c) => (
              <BudgetCard key={c.label} label={c.label} pill={c.pill} figure={formatMoney(c.figure)} line={c.line} parts={c.parts} format={formatMoney} stats={c.stats.map((s) => ({ label: s.label, value: formatMoney(s.value) }))} />
            ))}
          </div>

          <div className={styles.cards} role="tablist" aria-label="Budget areas">
            {view.cards.map((c) => (
              <button key={c.area} type="button" role="tab" aria-selected={c.area === area} className={styles.card} onClick={() => onPick(c.area)}>
                <span className={styles.cardHead}>
                  <span className={styles.cardLabel}>{c.label}</span>
                  <MoneyRing size={36} share={c.share} />
                </span>
                <span className={styles.cardFigure}>{formatMoney(c.figure)}</span>
                <span className={styles.cardLine}>{c.line}</span>
              </button>
            ))}
          </div>

          <div className={styles.body}>
            <div className={styles.lists}>
              {view.lists.map((l) => (
                <section key={l.title} className={styles.section}>
                  <header className={styles.sectionHead}>
                    <h2>
                      {l.title} <span className={styles.count}>{l.count}</span>
                    </h2>
                    {l.link && (
                      <Link href={withMonth(l.link.href)} className={styles.link}>
                        {l.link.label}
                      </Link>
                    )}
                  </header>
                  {l.rows.length ? (
                    <MoneyList>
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
                  ) : (
                    <p className={styles.empty}>Nothing here this month.</p>
                  )}
                </section>
              ))}
            </div>

            <aside className={styles.side} aria-label="Needs you">
              <header className={styles.sectionHead}>
                <h2>Needs you</h2>
                <span className={styles.count}>{view.needsYou.length}</span>
              </header>
              {view.needsYou.length === 0 && <p className={styles.empty}>Nothing needs you this month.</p>}
              {view.needsYou.map((c) => (
                <Callout key={c.title} tone={c.tone} title={c.title} text={c.text} action={{ label: c.action.label, href: withMonth(c.action.href) }} />
              ))}
              {view.charges && (
                <Link href={withMonth('/budget/transfers')} className={styles.charges}>
                  <span className={styles.chargesText}>
                    <strong>Transfer charges</strong>
                    <span>Due this month{view.charges.paid > 0.004 ? `, ${formatMoney(view.charges.paid)} already paid` : ''}</span>
                  </span>
                  <span className={styles.chargesAmount}>{formatMoney(view.charges.due)}</span>
                </Link>
              )}
            </aside>
          </div>
    </>
  );
}