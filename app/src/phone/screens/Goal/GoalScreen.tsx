'use client';

// A savings goal on a phone (money planning brief, revision 4, 4.3): B7
// Plan and B7b History, switched by a segmented control at the top of the
// content (1.2; the view is kept in the URL), and B14 Add money as a sheet.
// The hero is a white card (decision 8).

import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useGoal, type GoalView } from '@/src/logic/goal/useLogic';
import { Callout, MoneyList, MoneyRing, MoneyRow, SegmentedControl } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { ringShare } from '@/src/viewmodels/budgetCard';
import type { GoalDetail } from '@/src/viewmodels/goalDetail';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

const VIEWS: { value: GoalView; label: string }[] = [
  { value: 'plan', label: 'Plan' },
  { value: 'history', label: 'History' },
];

export type AddMoneyState = ReturnType<typeof useGoal>['add'];

export function GoalScreen({ goalId }: { goalId: string }) {
  const g = useGoal(goalId);
  return <GoalLayout detail={g.detail} loading={g.loading} view={g.view} onView={g.setView} editHref={`/budget/savings/${encodeURIComponent(goalId)}/edit`} onArchive={g.archive} add={g.add} />;
}

/** Presentational: the dev preview renders it with the sample month. */
export function GoalLayout({ detail: d, loading, view, onView, editHref, onArchive, add }: { detail: GoalDetail | null; loading: boolean; view: GoalView; onView: (v: GoalView) => void; editHref: string; onArchive: () => void; add: AddMoneyState }) {
  const g = { loading, view, setView: onView, add };
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href="/budget/savings" className={styles.back} aria-label="Back to Savings">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>{d?.title ?? 'Goal'}</h1>
      </header>
      <ScreenState loading={g.loading} />
      {!g.loading && !d && <p className={styles.missing}>This goal is not there any more.</p>}
      {!g.loading && d && (
        <>
          <SegmentedControl options={VIEWS} value={g.view} onChange={g.setView} label="Goal view" />
          <GoalHero d={d} />
          {g.view === 'plan' ? <PlanView d={d} editHref={editHref} onAdd={add.openAdd} onArchive={onArchive} /> : <HistoryView d={d} onAdd={g.add.openAdd} />}
        </>
      )}
      {g.add.open && d && (
        <Modal sheet title={`Add money to ${d.title}`} onClose={g.add.close}>
          <form
            className={styles.sheet}
            onSubmit={(e) => {
              e.preventDefault();
              void g.add.submit();
            }}
          >
            <label className={styles.field}>
              <span className={styles.label}>Amount</span>
              <span className={styles.input}>
                <input inputMode="decimal" value={g.add.amount} onChange={(e) => g.add.setAmount(e.target.value)} placeholder="0" autoFocus />
              </span>
              {g.add.hint && <span className={styles.hint}>{g.add.hint}</span>}
            </label>
            <div className={styles.field} role="radiogroup" aria-label="Where it comes from">
              <span className={styles.label}>Where it comes from</span>
              {g.add.options.map((o) => (
                <button key={o.key} type="button" role="radio" aria-checked={g.add.picked === o.key} className={styles.option} onClick={() => g.add.setChoice(o.key)}>
                  <span>
                    <strong>
                      {o.name}
                      {o.cheapest && <span className={styles.tag}>Cheapest</span>}
                    </strong>
                    <span className={styles.hint}>{o.detail}</span>
                  </span>
                  <span className={styles.fee}>{o.fee === null ? 'Fee not known' : o.fee > 0.004 ? `Fee ${formatMoney(o.fee)}` : 'No fee'}</span>
                </button>
              ))}
            </div>
            {g.add.picked === 'loan' && (
              <label className={styles.field}>
                <span className={styles.label}>Which loan</span>
                <span className={styles.input}>
                  <select value={g.add.loanId ?? ''} onChange={(e) => g.add.setLoanId(e.target.value || null)}>
                    <option value="">{g.add.loans.length ? 'Pick a loan' : 'No active loans with a wallet'}</option>
                    {g.add.loans.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </span>
              </label>
            )}
            <button type="submit" className={styles.submit} disabled={g.add.saving}>
              {g.add.saving ? 'Adding…' : g.add.label}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function GoalHero({ d }: { d: GoalDetail }) {
  return (
    <section className={styles.goalHero} aria-label={d.hero.label}>
      <div className={styles.goalTop}>
        <span className={styles.goalRing}>
          <MoneyRing size={72} share={ringShare(d.hero.figure, d.hero.figure + d.plan.left)} label={`${d.hero.percent}% saved`} />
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
  );
}

function PlanView({ d, editHref, onAdd, onArchive }: { d: GoalDetail; editHref: string; onAdd: () => void; onArchive: () => void }) {
  return (
    <>
      <div className={styles.card}>
        {d.planRows.map((r) => {
          const body = (
            <span className={styles.useTop}>
              <span className={styles.useText}>
                <span className={styles.useName}>{r.name}</span>
                <span className={styles.useDetail}>{r.detail}</span>
              </span>
              {r.amount !== null ? <span className={styles.useAmount}>{formatMoney(r.amount)}</span> : r.caption ? <span className={styles.useAmount}>{r.caption}</span> : null}
              {r.href && <ChevronRight size={18} strokeWidth={2} aria-hidden />}
            </span>
          );
          return r.href ? (
            <Link key={r.key} href={r.href} className={styles.use}>
              {body}
            </Link>
          ) : (
            <div key={r.key} className={styles.use}>
              {body}
            </div>
          );
        })}
      </div>
      {d.callout.action ? (
        <Callout tone={d.callout.tone} title={d.callout.title} text={d.callout.text} action={d.callout.action} />
      ) : (
        <aside className={styles.callout} data-tone={d.callout.tone}>
          <strong>{d.callout.title}</strong>
          <span>{d.callout.text}</span>
        </aside>
      )}
      <div className={styles.actions}>
        <Link href={editHref} className={styles.secondary}>
          Edit goal
        </Link>
        <button type="button" className={styles.primary} onClick={onAdd}>
          Add money
        </button>
      </div>
      <button type="button" className={styles.quiet} onClick={onArchive}>
        Archive this goal
      </button>
    </>
  );
}

function HistoryView({ d, onAdd }: { d: GoalDetail; onAdd: () => void }) {
  return (
    <>
      <div className={styles.listHead}>
        <h2>
          Added so far <span>{d.history.length}</span>
        </h2>
        <button type="button" className={styles.linkButton} onClick={onAdd}>
          Add money
        </button>
      </div>
      <div className={styles.bleed}>
        {d.history.length === 0 ? (
          <p className={styles.emptyRow}>Nothing added yet.</p>
        ) : (
          <MoneyList>
            {d.history.map((r) => (
              <MoneyRow key={r.key} name={r.name} detail={r.detail} amount={formatMoney(r.amount ?? 0)} caption={r.caption} captionTone={r.captionTone} ring={r.ring} href={r.href} />
            ))}
          </MoneyList>
        )}
      </div>
    </>
  );
}
