'use client';

// One income line on a phone (money planning brief, revision 4, 3.2): B11
// a lump sum, B12 an investment return, B13 a trickle. The hero is a white
// Budget card (decision 8: cards are white; green only for status).

import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useIncomeLine } from '@/src/logic/incomeLine/useLogic';
import { BudgetCard, ShareBar } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import type { IncomeLineDetail } from '@/src/viewmodels/incomeLineDetail';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

export function IncomeLineScreen({ lineId }: { lineId: string }) {
  const { detail, loading, archive, withMonth } = useIncomeLine(lineId);
  return <IncomeLineLayout detail={detail} loading={loading} withMonth={withMonth} onArchive={archive} />;
}

export function IncomeLineLayout({ detail: d, loading, withMonth, onArchive }: { detail: IncomeLineDetail | null; loading: boolean; withMonth: (href: string) => string; onArchive?: () => void }) {
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href={withMonth('/budget/income')} className={styles.back} aria-label="Back to Income">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>{d?.title ?? 'Income'}</h1>
      </header>
      <ScreenState loading={loading} />
      {!loading && !d && <p className={styles.missing}>This income line is not there any more.</p>}
      {!loading && d && (
        <>
          <BudgetCard label={d.hero.label} figure={formatMoney(d.hero.figure)} line={d.hero.line} tags={d.hero.pills} />

          {d.pace && (
            <section className={styles.pace} aria-label="Pace">
              <div className={styles.paceTop}>
                <span>{d.pace.day}</span>
                <strong>{d.pace.figures}</strong>
              </div>
              <ShareBar share={d.pace.share} tone="good" />
              <p className={styles.paceText} data-tone={d.pace.ahead ? 'good' : 'warning'}>
                {d.pace.text}
              </p>
            </section>
          )}

          {d.investment && (
            <>
              <h2 className={styles.section}>The investment it comes from</h2>
              {d.investment.expense ? (
                <div className={styles.card}>
                  <Use name={d.investment.expense.name} detail={d.investment.expense.detail} amount={d.investment.expense.amount} href={d.investment.expense.href} />
                </div>
              ) : (
                <p className={styles.hint}>No expense linked yet. Edit the line to link what you spent to earn it.</p>
              )}
              <section className={styles.pace} aria-label="Returned so far">
                <div className={styles.paceTop}>
                  <span>Returned so far</span>
                  <strong>{d.investment.returned.figures}</strong>
                </div>
                <ShareBar share={d.investment.returned.share} tone="good" />
                <p className={styles.paceText}>{d.investment.returned.text}</p>
              </section>
              {d.investment.history.length > 0 && (
                <div className={styles.card}>
                  {d.investment.history.map((h) => (
                    <Use key={h.key} name={h.name} detail={h.detail} amount={h.amount} />
                  ))}
                </div>
              )}
            </>
          )}

          {d.payFor.length > 0 && (
            <>
              <h2 className={styles.section}>{d.payForTitle}</h2>
              <div className={styles.card}>
                {d.payFor.map((r) => (
                  <Use key={r.key} name={r.name} detail={r.detail} amount={r.amount} href={r.href ? withMonth(r.href) : undefined} bar={d.line.mode === 'trickle' ? null : { share: r.share, tone: r.tone }} warning={r.tone === 'warning'} />
                ))}
              </div>
            </>
          )}

          {d.spent.length > 0 && (
            <>
              <h2 className={styles.section}>Spent from it</h2>
              <div className={styles.card}>
                {d.spent.map((r) => (
                  <Use key={r.key} name={r.name} detail={r.detail} amount={r.amount} href={r.href} />
                ))}
              </div>
            </>
          )}

          {d.next && (
            <div className={styles.card}>
              <Use name={d.next.name} detail={d.next.detail} amount={d.next.amount} />
            </div>
          )}

          {d.lastDays.length > 0 && (
            <>
              <h2 className={styles.section}>Last few days</h2>
              <div className={styles.card}>
                {d.lastDays.map((r) => (
                  <Use key={r.key} name={r.name} detail={r.detail} amount={r.amount} />
                ))}
              </div>
            </>
          )}

          <div className={styles.actions}>
            <Link href={withMonth(d.actions.secondary.href)} className={styles.secondary}>
              {d.actions.secondary.label}
            </Link>
            <Link href={withMonth(d.actions.primary.href)} className={styles.primary}>
              {d.actions.primary.label}
            </Link>
          </div>
          {onArchive && !d.line.legacy && (
            <button type="button" className={styles.quiet} onClick={onArchive}>
              Archive this income line
            </button>
          )}
        </>
      )}
    </div>
  );
}

function Use({ name, detail, amount, href, bar, warning }: { name: string; detail: string; amount: number; href?: string; bar?: { share: number; tone: 'primary' | 'info' | 'warning' } | null; warning?: boolean }) {
  const body = (
    <>
      <span className={styles.useTop}>
        <span className={styles.useText}>
          <span className={styles.useName} data-tone={warning ? 'warning' : undefined}>
            {name}
          </span>
          <span className={styles.useDetail}>{detail}</span>
        </span>
        <span className={styles.useAmount} data-tone={warning ? 'warning' : undefined}>
          {formatMoney(amount)}
        </span>
        {href && <ChevronRight size={18} strokeWidth={2} aria-hidden />}
      </span>
      {bar && <ShareBar share={bar.share} tone={bar.tone} />}
    </>
  );
  return href ? (
    <Link href={href} className={styles.use}>
      {body}
    </Link>
  ) : (
    <div className={styles.use}>{body}</div>
  );
}
