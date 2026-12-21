'use client';

// Full schedule on a phone (docs/screens/debts/phone D07, D07A, D07R):
// Balance over time with Shrinking or Growing, the schedule by month with
// splits and the balance after, the interest still to pay, and Add a
// one-off repayment. A payment opens a sheet (Paid from, In your budget,
// Reminder; Record it now, Edit this repayment, Skip this one or Delete).
// A folded run of equal payments opens out when tapped.

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react';
import { useLogic } from '@/src/logic/debtFullSchedule/useLogic';
import { useLogic as useOneOff } from '@/src/logic/debtSchedule/useLogic';
import { loanOptions, paidFromLabel, useIncomeLines, useLoanSources } from '@/src/logic/debtForm/planFields';
import { debtFormPageHref } from '@/src/shared/navigation/debtForms';
import { soonerWords, type ScheduleRow } from '@/src/viewmodels/debtRepayments';
import type { ScheduleEvent } from '@/src/viewmodels/debtSchedule';
import { BalanceChart } from '@/src/widgets/Debts/BalanceChart';
import d from '@/src/widgets/Debts/Debts.module.css';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';
import { Chips, DateBox, Field, OptionSheet, PickBox, TextBox, formStyles as fs } from '@/src/phone/screens/Debts/FormParts';

const TREND_WORD = { shrinking: 'Shrinking', growing: 'Growing', flat: 'Not moving' } as const;

export function DebtScheduleScreen({ debtId }: { debtId: string }) {
  const router = useRouter();
  const v = useLogic(debtId);
  const back = `/debts/${encodeURIComponent(debtId)}`;

  if (v.loading || v.error || !v.debt || !v.model) {
    return (
      <div className={styles.page}>
        <TopBar title="Full schedule" fallback={back} />
        <ScreenState loading={v.loading} error={v.error ?? (!v.loading ? 'This debt could not be found.' : null)} onRetry={() => router.refresh()} />
      </div>
    );
  }
  return <DebtScheduleView debtId={debtId} model={v.model} details={v.details} skip={v.skip} removeOneOff={v.removeOneOff} />;
}

type ScheduleLogic = ReturnType<typeof useLogic>;

/** The page from its model (also on /dev/debts/phone with sample data). */
export function DebtScheduleView({
  debtId,
  model,
  details,
  skip,
  removeOneOff,
}: {
  debtId: string;
  model: NonNullable<ScheduleLogic['model']>;
  details: ScheduleLogic['details'];
  skip: ScheduleLogic['skip'];
  removeOneOff: ScheduleLogic['removeOneOff'];
}) {
  const [open, setOpen] = useState<ScheduleEvent | null>(null);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const back = `/debts/${encodeURIComponent(debtId)}`;
  const sheet = open ? details(open) : null;

  const rowsOf = (r: ScheduleRow): ScheduleRow[] =>
    r.events.length > 1 && expanded.includes(r.key)
      ? r.events.map((e) => ({ key: e.key, date: e.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).replace('Sept', 'Sep'), line: e.toInterest > 0.005 ? `${formatMoney(Math.round(e.toPrincipal / 100) * 100)} loan, ${formatMoney(Math.round(e.toInterest / 100) * 100)} interest` : '', amount: e.amount, events: [e], oneOff: false }))
      : [r];

  return (
    <div className={styles.page}>
      <TopBar title="Full schedule" fallback={back} />

      {model.chart.plan.length > 1 || model.chart.past.length > 1 ? (
        <section className={styles.card} aria-label="Balance over time">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-md)' }}>
            <div>
              <h2 className={styles.whereTitle} style={{ margin: 0 }}>
                Balance over time
              </h2>
              {model.page.summary && <p className={styles.label}>{model.page.summary}</p>}
            </div>
            <span className={d.trendPill} data-trend={model.chart.trend}>
              {model.chart.trend === 'shrinking' ? <ArrowDown size={12} /> : model.chart.trend === 'growing' ? <ArrowUp size={12} /> : null}
              {TREND_WORD[model.chart.trend]}
            </span>
          </div>
          <BalanceChart data={model.chart} format={formatMoney} />
        </section>
      ) : null}

      {model.page.groups.length === 0 && <p className={`${styles.label} ${styles.inset}`}>Nothing is planned yet. Set a plan or add a one-off repayment.</p>}
      <div>
        {model.page.groups.map((g) => (
          <section key={g.key} aria-label={g.label}>
            <h2 className={styles.monthHead} style={{ padding: 'var(--space-md)', margin: 0, fontSize: 'var(--font-size-md)', color: 'var(--color-text-primary)', borderTop: '1px solid var(--color-border-default)' }}>
              <span>{g.label}</span>
              <span>{formatMoney(g.total)}</span>
            </h2>
            <div className={styles.band}>
              {g.rows.flatMap(rowsOf).map((r) => (
                <button
                  key={r.key}
                  type="button"
                  className={styles.row}
                  onClick={() => (r.events.length > 1 ? setExpanded((x) => [...x, r.key]) : setOpen(r.events[0]))}
                >
                  <span className={styles.rowText}>
                    <span className={styles.rowName}>
                      {r.date}
                      {r.oneOff && <span className={styles.rowUnit}> · One-off</span>}
                    </span>
                    {r.line && (
                      <span className={styles.rowLine} data-late={r.line.startsWith('Overdue') || undefined}>
                        {r.line}
                      </span>
                    )}
                  </span>
                  <span className={styles.rowAmount}>{formatMoney(r.amount)}</span>
                  <ChevronRight size={18} className={styles.chevron} />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {model.page.footer && <p className={styles.label} style={{ textAlign: 'center' }}>{model.page.footer}</p>}
      <div className={styles.inset}>
        <button type="button" className={styles.tonal} style={{ width: '100%' }} onClick={() => setAdding(true)}>
          Add a one-off repayment
        </button>
      </div>

      {open && sheet && (
        <Modal sheet title={sheet.title} onClose={() => setOpen(null)}>
          <div className={fs.sheetBody}>
            <p className={fs.lead} style={{ margin: 0 }}>
              {sheet.sub}
            </p>
            <div className={`${styles.cardFlush} ${styles.sheetDetails}`}>
              <div className={styles.detailRow} style={{ borderTop: 'none', marginTop: 0 }}>
                <span>Paid from</span>
                <span>{sheet.paidFrom}</span>
                <Link className={styles.link} href={open.scheduledId ? debtFormPageHref('schedule', debtId, { scheduled: open.scheduledId }) : debtFormPageHref('plan', debtId)}>
                  Change
                </Link>
              </div>
              {sheet.budget && (
                <div className={styles.detailRow}>
                  <span>In your budget</span>
                  <span>{sheet.budget.label}</span>
                  <Link className={styles.link} href={sheet.budget.href}>
                    Open
                  </Link>
                </div>
              )}
              <div className={styles.detailRow}>
                <span>Reminder</span>
                <span>{sheet.reminder}</span>
              </div>
            </div>
            <div className={styles.menu} style={{ padding: 0 }}>
              <Link className={styles.menuRow} href={debtFormPageHref('repay', debtId, { amount: String(open.amount), ...(open.scheduledId ? { scheduled: open.scheduledId } : {}) })}>
                <span className={styles.rowText}>
                  <span className={styles.rowName}>Record it now</span>
                  <span className={styles.rowLine}>Opens Record a repayment, filled in</span>
                </span>
                <ChevronRight size={18} className={styles.chevron} />
              </Link>
              <Link className={styles.menuRow} href={open.scheduledId ? debtFormPageHref('schedule', debtId, { scheduled: open.scheduledId }) : debtFormPageHref('plan', debtId, { next: '1' })}>
                <span className={styles.rowText}>
                  <span className={styles.rowName}>Edit this repayment</span>
                  <span className={styles.rowLine}>Amount, date or where it is paid from</span>
                </span>
                <ChevronRight size={18} className={styles.chevron} />
              </Link>
              <button
                type="button"
                className={styles.menuRow}
                onClick={() => {
                  const e = open;
                  setOpen(null);
                  void (sheet.oneOff ? removeOneOff(e) : skip(e));
                }}
              >
                <span className={styles.rowText}>
                  <span className={styles.rowName}>{sheet.oneOff ? 'Delete this one' : 'Skip this one'}</span>
                  <span className={styles.rowLine}>{sheet.oneOff ? 'It comes off the schedule' : 'The plan carries on with the next one'}</span>
                </span>
                <ChevronRight size={18} className={styles.chevron} />
              </button>
            </div>
            <button type="button" className={fs.tonal} onClick={() => setOpen(null)}>
              Close
            </button>
          </div>
        </Modal>
      )}

      {adding && <OneOffSheet debtId={debtId} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** D07A: Date, a set amount or everything left on that date, Amount, Paid from.
 * With a scheduledId it edits that one-off (the web schedule, Phase 8). */
export function OneOffSheet({ debtId, scheduledId = null, onClose }: { debtId: string; scheduledId?: string | null; onClose: () => void }) {
  const v = useOneOff(debtId, scheduledId, onClose);
  const incomeLines = useIncomeLines();
  const loans = useLoanSources(debtId);
  const [paidFromSheet, setPaidFromSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = [
    ...v.accounts.map((a) => ({ value: `account:${a.id}`, label: a.name })),
    { value: 'anyIncome', label: 'Any income' },
    ...incomeLines.map((l) => ({ value: `income:${l.bucketId}:${l.itemId}`, label: `${l.name} (income)` })),
    ...loanOptions(loans),
    { value: 'savings', label: 'Savings' },
  ];
  const sooner = v.amountMode === 'set' && v.current > 0 ? soonerWords(v.paidOffWithout, v.paidOffWith) : null;
  return (
    <Modal sheet title={scheduledId ? 'Edit this repayment' : 'Add a one-off repayment'} onClose={onClose}>
      <div className={fs.sheetBody}>
        <Field label="Date">
          <DateBox label="Date" value={v.date} onChange={v.setDate} />
        </Field>
        <Chips
          label="Amount"
          options={[
            { value: 'set' as const, label: 'A set amount' },
            { value: 'everything' as const, label: 'Everything left on that date' },
          ]}
          value={v.amountMode}
          onChange={v.setAmountMode}
        />
        {v.amountMode === 'set' ? (
          <Field label="Amount" hint={sooner} error={error ?? undefined}>
            <TextBox label="Amount" value={v.amount} onChange={v.setAmount} numeric suffix={v.currency} placeholder="0" error={Boolean(error)} />
          </Field>
        ) : (
          <p className={fs.info}>About {formatMoney(v.expected)} on that date, worked out again if anything changes before.</p>
        )}
        <Field label="Paid from">
          <PickBox value={paidFromLabel(v.paidFrom, v.accounts, incomeLines, loans)} placeholder="Choose where it comes from" onClick={() => setPaidFromSheet(true)} />
        </Field>
        {v.saveError && <p className={fs.saveError}>{v.saveError}</p>}
        <button
          type="button"
          className={fs.primary}
          disabled={v.saving}
          onClick={() => {
            if (v.amountMode === 'set' && !(Number(v.amount) > 0)) {
              setError('Enter the amount');
              return;
            }
            void v.handleSave();
          }}
        >
          {v.saving ? 'Saving…' : scheduledId ? 'Save' : 'Add to schedule'}
        </button>
        {paidFromSheet && <OptionSheet title="Paid from" options={options} value={v.paidFrom} onPick={v.setPaidFrom} onClose={() => setPaidFromSheet(false)} />}
      </div>
    </Modal>
  );
}
