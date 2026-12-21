'use client';

// A debt on web and tablet (docs/screens/debts/web W2, W2b, W2c; tablet
// T2). The back link "Debts / You owe", the title and where it came
// from, Export PDF and the menu; tabs Overview, Schedule and Repayments
// (?tab=). Overview: the hero card beside four tiles, the where-it-went
// note and the balance chart, then Coming up and Recent repayments.
// Schedule: the full table with the next payment highlighted and the
// total, beside The plan. Repayments: the table with the total, beside
// where the money went. Logic from src/logic/debtDetail, debtFullSchedule
// and debtRepayments; tables from src/viewmodels/debtWebDetail.ts.

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Archive, ArchiveRestore, ArrowDown, ArrowLeft, ArrowLeftRight, ArrowUp, ChevronRight, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import { useLogic } from '@/src/logic/debtDetail/useLogic';
import { LoanUseCard } from '@/src/widgets/Debts/LoanUse';
import { useLogic as useScheduleLogic } from '@/src/logic/debtFullSchedule/useLogic';
import { useLogic as useRepaymentsLogic } from '@/src/logic/debtRepayments/useLogic';
import { useDebtStatementExport } from '@/src/logic/debtStatement/exportPdf';
import { debtFormPageHref } from '@/src/shared/navigation/debtForms';
import { planLikeOf } from '@/src/shared/firestore/debtSchedule';
import { TopBarActions, TopBarTitle } from '@/src/widgets/AppShell/TopBarSlot';
import { useBreadcrumb, useHidePageOptions } from '@/src/widgets/AppShell/breadcrumb';
import { BalanceChart } from '@/src/widgets/Debts/BalanceChart';
import { DataTable, type Column } from '@/src/widgets/Debts/DataTable';
import { DebtRing } from '@/src/widgets/Debts/DebtRing';
import { SideSheet } from '@/src/widgets/Debts/Overlays';
import { PageTabs } from '@/src/widgets/Debts/Tabs';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { useSettleDebt } from '@/src/widgets/SettleDebt/SettleDebt';
import { planCard, repaymentsTable, scheduleTable } from '@/src/viewmodels/debtWebDetail';
import { ukDate } from '@/src/viewmodels/debtsPage';
import type { RepaymentLike } from '@/src/viewmodels/debtRepayments';
import type { ScheduleEvent } from '@/src/viewmodels/debtSchedule';
import { MoreMenu, type MenuItem } from './MoreMenu';
import widget from '@/src/widgets/Debts/Debts.module.css';
import styles from './DebtsWeb.module.css';

export type DetailTab = 'overview' | 'schedule' | 'repayments';

const TABS: { value: DetailTab; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'schedule', label: 'Schedule' },
  { value: 'repayments', label: 'Repayments' },
];
const TREND_WORD = {
  shrinking: 'Shrinking',
  growing: 'Growing',
  flat: 'Not moving',
} as const;
const long = (d: Date) => ukDate(d, { day: 'numeric', month: 'short', year: 'numeric' });

const SCHEDULE_COLUMNS: Column[] = [
  { key: 'due', label: 'Due', width: 'minmax(0, 1fr)' },
  { key: 'interest', label: 'To interest', width: '110px', amount: true },
  { key: 'loan', label: 'Off the loan', width: '110px', amount: true },
  { key: 'after', label: 'Left after', width: '110px', amount: true },
  { key: 'payment', label: 'Payment', width: '110px', amount: true },
];
const REPAYMENT_COLUMNS: Column[] = [
  { key: 'date', label: 'Paid on', width: 'minmax(0, 1fr)' },
  { key: 'interest', label: 'To interest', width: '100px', amount: true },
  { key: 'loan', label: 'Off the loan', width: '110px', amount: true },
  { key: 'amount', label: 'Amount', width: '110px', amount: true },
];

const mono = (n: number) => <span className={styles.amount}>{formatMoney(n)}</span>;
const twoLines = (value: string, sub?: string | null, tone?: string) => (
  <span className={styles.two}>
    <span className={styles.value} data-tone={tone}>
      {value}
    </span>
    {sub && <span className={styles.sub}>{sub}</span>}
  </span>
);

/** Forgive or cancel (D13) and Change how it affects your wallets (D15): the
 * same sheets as on a phone, handed in by src/routes. */
export interface OutcomeSheets {
  settle: (s: ReturnType<typeof useSettleDebt>, debtName: string, amount: number) => ReactNode;
  wallet: (debtId: string, onClose: () => void) => ReactNode;
  /** Add a one-off repayment, or edit one (scheduledId). */
  oneOff: (debtId: string, scheduledId: string | null, onClose: () => void) => ReactNode;
  /** Change only the next payment of the plan: its amount and date. */
  nextPayment: (debtId: string, onClose: () => void) => ReactNode;
}

export function DebtsWebDetailScreen({
  debtId,
  tab: initialTab = 'overview',
  initialWallet = false,
  sheets,
}: {
  debtId: string;
  tab?: DetailTab;
  /** /debts/[id]/wallet: the wallet sheet open. */
  initialWallet?: boolean;
  sheets: OutcomeSheets;
}) {
  const router = useRouter();
  const logic = useLogic(debtId);
  const sched = useScheduleLogic(debtId);
  const reps = useRepaymentsLogic(debtId);
  const statement = useDebtStatementExport(debtId, 'download');
  const { debt, page } = logic;
  const settle = useSettleDebt(debt ?? null);
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const [wallet, setWallet] = useState(initialWallet);
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const [openRep, setOpenRep] = useState<RepaymentLike | null>(null);
  const [openPayment, setOpenPayment] = useState<ScheduleEvent | null>(null);
  const [editing, setEditing] = useState<{ kind: 'oneOff'; scheduledId: string | null } | { kind: 'next' } | null>(null);
  const owed = debt?.direction === 'owed';
  const id = encodeURIComponent(debtId);
  const href = (kind: Parameters<typeof debtFormPageHref>[0], params?: Record<string, string>) => debtFormPageHref(kind, debtId, params);
  useBreadcrumb([
    { label: 'Money', href: '/home' },
    { label: 'Debts', href: '/debts' },
    { label: debt?.name ?? 'Debt', href: `/debts/${id}` },
  ]);
  // This page's own menu has Export as PDF; the shell's would repeat it.
  useHidePageOptions();

  const table = useMemo(() => (sched.model ? scheduleTable(sched.model.schedule, sched.today) : null), [sched.model, sched.today]);
  const plan = useMemo(() => {
    if (!debt || !sched.model) return null;
    const recurring = debt.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
    const first = sched.model.schedule.events.find((e) => e.kind === 'repeating');
    const from = first ? (sched.details(first)?.paidFrom ?? null) : recurring ? 'Not chosen' : null;
    return planCard(planLikeOf(debt), sched.model.schedule, from, owed, formatMoney);
  }, [debt, sched, owed]);
  const repTable = useMemo(() => repaymentsTable(reps.page.groups.length ? allReps(reps) : [], owed), [reps, owed]);

  function switchTab(t: DetailTab) {
    setTab(t);
    const base = `/debts/${id}`;
    router.replace(t === 'overview' ? base : `${base}?tab=${t}`, {
      scroll: false,
    });
  }

  if (logic.loading || logic.error || !debt || !page) {
    return (
      <div className={styles.page}>
        <ScreenState loading={logic.loading} error={logic.error ? 'Could not load this debt.' : !logic.loading ? 'This debt could not be found.' : null} onRetry={() => router.refresh()} />
      </div>
    );
  }

  const settled = page.state === 'settled' || page.state === 'paidOff';

  const menu: MenuItem[] = [
    {
      key: 'edit',
      label: 'Edit debt',
      icon: <Pencil size={16} aria-hidden />,
      href: href('edit'),
    },
    {
      key: 'wallet',
      label: 'Change how it affects your wallets',
      icon: <ArrowLeftRight size={16} aria-hidden />,
      onClick: () => setWallet(true),
    },
    ...(settle.canSettle
      ? [
          {
            key: 'settle',
            label: owed ? 'Forgive what is left' : 'Cancelled by the lender',
            icon: <X size={16} aria-hidden />,
            onClick: settle.start,
          },
        ]
      : []),
    ...(page.actions.secondary.action === 'reopen'
      ? [
          {
            key: 'reopen',
            label: 'Reopen',
            icon: <RotateCcw size={16} aria-hidden />,
            onClick: () => void logic.reopen(),
          },
        ]
      : []),
    logic.archived
      ? {
          key: 'restore',
          label: 'Restore from the archive',
          icon: <ArchiveRestore size={16} aria-hidden />,
          onClick: () => void logic.restore(),
        }
      : {
          key: 'archive',
          label: 'Archive',
          icon: <Archive size={16} aria-hidden />,
          onClick: () => setConfirm('archive'),
        },
    ...(logic.canDelete
      ? [
          {
            key: 'delete',
            label: 'Delete debt',
            icon: <Trash2 size={16} aria-hidden />,
            danger: true,
            onClick: () => setConfirm('delete'),
          },
        ]
      : []),
  ];

  const tileHref = (to: 'interest' | 'schedule' | 'plan' | null) => (to === 'interest' ? href('edit') : to === 'schedule' ? null : to ? href('plan') : null);

  return (
    <div className={styles.page}>
      <TopBarTitle>
        <div className={styles.titleBlock}>
          <div className={styles.crumbs}>
            <Link href={`/debts${owed ? '/list?tab=owed' : ''}`}>
              <ArrowLeft size={14} aria-hidden /> Debts
            </Link>
            <span>/</span>
            <span>{settled ? 'Closed' : owed ? 'Owed to you' : 'You owe'}</span>
          </div>
          <h1>{debt.name}</h1>
        </div>
      </TopBarTitle>
      <TopBarActions>
        <div className={styles.headActions}>
          <button type="button" className={styles.outline} disabled={!statement.ready || statement.busy} onClick={() => void statement.exportPdf()}>
            {statement.busy ? 'Exporting…' : 'Export PDF'}
          </button>
          <MoreMenu items={menu} label="More for this debt" />
        </div>
      </TopBarActions>
      <div className={styles.head}>
        <PageTabs options={TABS} value={tab} onChange={switchTab} label="Debt" />
      </div>

      {page.callout && (
        <section className={`${styles.note} ${styles.callout}`} role="status">
          <span>{page.callout.text}</span>
          <Link href={href('repay', { amount: String(page.callout.amount) })}>Record it</Link>
        </section>
      )}

      {tab === 'overview' && (
        <>
          <div className={styles.overview}>
            <section className={`${styles.card} ${styles.hero}`} aria-label="Where it stands">
              <DebtRing size={200} share={page.hero.share} state={page.hero.ring} label={page.hero.percent}>
                <span className={styles.heroCentre}>
                  <strong>{page.hero.percent}</strong>
                  <span>{page.hero.centre}</span>
                </span>
              </DebtRing>
              <p className={styles.heroHeadline}>
                {page.hero.headlineAmount !== null ? (
                  <>
                    <span className={styles.heroAmount}>{formatMoney(page.hero.headlineAmount)}</span> {page.hero.headlineUnit}
                  </>
                ) : (
                  page.hero.headline
                )}
              </p>
              <p className={styles.heroSub}>{page.hero.sub}</p>
              <div className={styles.heroActions}>
                {page.actions.primary &&
                  (page.actions.primary.action === 'repay' ? (
                    <Link href={href('repay')} className={widget.buttonPrimary}>
                      {page.actions.primary.label}
                    </Link>
                  ) : (
                    <button type="button" className={widget.buttonPrimary} onClick={() => switchTab('repayments')}>
                      {page.actions.primary.label}
                    </button>
                  ))}
                {page.actions.secondary.action === 'plan' ? (
                  <Link href={href('plan')} className={widget.buttonTonal}>
                    {page.actions.secondary.label}
                  </Link>
                ) : page.actions.secondary.action === 'reopen' ? (
                  <button type="button" className={widget.buttonTonal} onClick={() => void logic.reopen()}>
                    {page.actions.secondary.label}
                  </button>
                ) : (
                  <button type="button" className={widget.buttonTonal} onClick={() => setConfirm('archive')}>
                    {page.actions.secondary.label}
                  </button>
                )}
              </div>
            </section>

            <div className={styles.overviewSide}>
              {page.tiles && (
                <div className={styles.tiles}>
                  {page.tiles.map((t) => {
                    const to = tileHref(t.to);
                    const body = (
                      <>
                        <span className={styles.summaryLabel}>{t.label}</span>
                        <span className={t.amount ? styles.tileAmount : styles.tileValue} data-tone={t.late ? 'late' : undefined}>
                          {t.value}
                        </span>
                        <span className={styles.sub} data-tone={t.late ? 'late' : undefined}>
                          {t.sub}
                        </span>
                      </>
                    );
                    return to ? (
                      <Link key={t.label} href={to} className={`${styles.card} ${styles.tile}`}>
                        {body}
                      </Link>
                    ) : t.to === 'schedule' ? (
                      <button key={t.label} type="button" className={`${styles.card} ${styles.tile}`} onClick={() => switchTab('schedule')}>
                        {body}
                      </button>
                    ) : (
                      <div key={t.label} className={`${styles.card} ${styles.tile}`}>
                        {body}
                      </div>
                    );
                  })}
                </div>
              )}
              {page.where && (
                <p className={styles.whereNote}>
                  {page.where.title}:{' '}
                  {page.where.lines.map((l, i) => (
                    <span key={l.label}>
                      {i > 0 && ', '}
                      {formatMoney(l.amount)} {l.label.toLowerCase()}
                    </span>
                  ))}
                  .
                </p>
              )}
              {page.toGoals && (
                <p className={styles.whereNote}>
                  {page.toGoals.title}:{' '}
                  {page.toGoals.lines.map((l, i) => (
                    <span key={l.goalId}>
                      {i > 0 && ', '}
                      {formatMoney(l.amount)} to <Link href={`/budget/savings/${l.goalId}`}>{l.name}</Link>
                    </span>
                  ))}
                  .
                </p>
              )}
              {page.noPlan && !settled && (
                <div className={styles.note}>
                  <span>
                    <strong>No plan yet</strong>
                    Set how much and how often to see when it is paid off.
                  </span>
                  <Link href={href('plan')}>Set a plan</Link>
                </div>
              )}
              {sched.model && sched.model.chart.plan.length + sched.model.chart.past.length > 1 && (
                <section className={`${styles.card} ${styles.chartCard}`} aria-label="Balance over time">
                  <div className={styles.sectionHead}>
                    <span className={styles.two}>
                      <span className={styles.name}>Balance over time</span>
                      {sched.model.page.summary && <span className={styles.sub}>{sched.model.page.summary}</span>}
                    </span>
                    <span className={widget.trendPill} data-trend={sched.model.chart.trend}>
                      {sched.model.chart.trend === 'shrinking' ? <ArrowDown size={12} /> : sched.model.chart.trend === 'growing' ? <ArrowUp size={12} /> : null}
                      {TREND_WORD[sched.model.chart.trend]}
                    </span>
                  </div>
                  <BalanceChart data={sched.model.chart} format={formatMoney} />
                </section>
              )}
            </div>
          </div>

          {logic.loanUse && <LoanUseCard use={logic.loanUse} />}

          <div className={styles.pair}>
            {page.comingUp.length > 0 && (
              <section className={`${styles.card} ${styles.listCard}`} aria-label="Coming up">
                <div className={styles.cardHead}>
                  <h2>Coming up</h2>
                  <button type="button" className={styles.linkButton} onClick={() => switchTab('schedule')}>
                    Full schedule
                  </button>
                </div>
                {page.comingUp.slice(0, 3).map((c) => (
                  <Link
                    key={c.key}
                    href={
                      c.late
                        ? href('repay', {
                            amount: String(c.amount),
                            ...(c.scheduledId ? { scheduled: c.scheduledId } : {}),
                          })
                        : `/debts/${id}?tab=schedule`
                    }
                    onClick={c.late ? undefined : (e) => (e.preventDefault(), switchTab('schedule'))}
                    className={styles.upRow}
                  >
                    <span className={styles.two}>
                      <span className={styles.value} data-tone={c.late ? 'late' : undefined}>
                        {c.date}
                      </span>
                      {c.line && <span className={styles.sub}>{c.line}</span>}
                    </span>
                    <span className={styles.amount}>{formatMoney(c.amount)}</span>
                    <ChevronRight size={16} className={styles.chevron} aria-hidden />
                  </Link>
                ))}
              </section>
            )}
            {page.recent.length > 0 && (
              <section className={`${styles.card} ${styles.listCard}`} aria-label={owed ? 'Recent payments back' : 'Recent repayments'}>
                <div className={styles.cardHead}>
                  <h2>{owed ? 'Recent payments back' : 'Recent repayments'}</h2>
                  <button type="button" className={styles.linkButton} onClick={() => switchTab('repayments')}>
                    See all
                  </button>
                </div>
                {page.recent.slice(0, 3).map((r) => (
                  <button key={r.id} type="button" className={styles.upRow} onClick={() => setOpenRep(reps.find(r.id))}>
                    <span className={styles.two}>
                      <span className={styles.value}>{r.date}</span>
                      <span className={styles.sub}>{r.line}</span>
                    </span>
                    <span className={styles.amount}>{formatMoney(r.amount)}</span>
                    <ChevronRight size={16} className={styles.chevron} aria-hidden />
                  </button>
                ))}
              </section>
            )}
          </div>
        </>
      )}

      {tab === 'schedule' && (
        <div className={styles.columns} data-wide>
          <section className={styles.main} aria-label="Schedule">
            {!table || table.rows.length === 0 ? (
              <div className={`${styles.card} ${styles.empty}`}>{settled ? 'Nothing left to pay.' : 'Nothing is planned yet. Set a plan or add a one-off repayment.'}</div>
            ) : (
              <DataTable
                label="Schedule"
                columns={SCHEDULE_COLUMNS}
                chevron
                rows={table.rows.map((r) => ({
                  key: r.key,
                  highlight: r.highlight,
                  onClick: () => setOpenPayment(sched.model?.schedule.events.find((e) => e.key === r.key) ?? null),
                  cells: {
                    due: twoLines(r.due, r.tag, r.late ? 'late' : undefined),
                    interest: mono(r.toInterest),
                    loan: mono(r.offLoan),
                    after: mono(r.leftAfter),
                    payment: mono(r.payment),
                  },
                }))}
                total={
                  table.total && {
                    due: table.total.label,
                    interest: formatMoney(table.total.toInterest),
                    loan: formatMoney(table.total.offLoan),
                    after: '',
                    payment: formatMoney(table.total.payment),
                  }
                }
              />
            )}
          </section>
          <aside className={styles.side} data-tablet="row">
            <section className={`${styles.card} ${styles.planCard}`} aria-label="The plan">
              <h2>The plan</h2>
              {plan ? (
                <dl className={styles.facts}>
                  {plan.map((p) => (
                    <div key={p.label}>
                      <dt>{p.label}</dt>
                      <dd className={p.amount ? styles.amount : undefined}>{p.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className={styles.sub}>{settled ? 'This debt is closed.' : 'No repeating plan. Set one to see when it is paid off.'}</p>
              )}
              {!settled && (
                <div className={styles.stack}>
                  <Link href={href('plan')} className={widget.buttonPrimary}>
                    {plan ? 'Change the plan' : 'Set a plan'}
                  </Link>
                  <button type="button" className={widget.buttonTonal} onClick={() => setEditing({ kind: 'oneOff', scheduledId: null })}>
                    Add a one-off repayment
                  </button>
                </div>
              )}
            </section>
            {!owed && (
              <p className={styles.note}>
                <span>Each payment is set aside in your Debt repayments basket for its month, so your budget knows it is coming.</span>
              </p>
            )}
          </aside>
        </div>
      )}

      {tab === 'repayments' && (
        <div className={styles.columns} data-wide>
          <section className={styles.main} aria-label="Repayments">
            {repTable.rows.length === 0 ? (
              <div className={`${styles.card} ${styles.empty}`}>{owed ? 'Nothing paid back yet.' : 'No repayments yet.'}</div>
            ) : (
              <DataTable
                label="Repayments"
                chevron
                columns={REPAYMENT_COLUMNS}
                rows={repTable.rows.map((r) => ({
                  key: r.id,
                  onClick: () => setOpenRep(reps.find(r.id)),
                  cells: {
                    date: twoLines(r.date, r.sub),
                    interest: mono(r.toInterest),
                    loan: mono(r.offLoan),
                    amount: mono(r.amount),
                  },
                }))}
                total={
                  repTable.total && {
                    date: twoLines(repTable.total.label, repTable.total.sub),
                    interest: formatMoney(repTable.total.toInterest),
                    loan: formatMoney(repTable.total.offLoan),
                    amount: formatMoney(repTable.total.amount),
                  }
                }
              />
            )}
          </section>
          <aside className={styles.side} data-tablet="row">
            <section className={`${styles.card} ${styles.planCard}`} aria-label="Where the money went">
              <h2>Where your {formatMoney(repTable.where.total)} went</h2>
              <dl className={styles.facts}>
                <div>
                  <dt>
                    <span className={styles.dot} data-tone="loan" /> Off the loan
                  </dt>
                  <dd className={styles.amount}>{formatMoney(repTable.where.loan)}</dd>
                </div>
                <div>
                  <dt>
                    <span className={styles.dot} data-tone="interest" /> Interest
                  </dt>
                  <dd className={styles.amount}>{formatMoney(repTable.where.interest)}</dd>
                </div>
              </dl>
              <p className={styles.sub} style={{ whiteSpace: 'normal' }}>
                Each repayment pays the interest due first. The rest comes off the loan.
              </p>
              {!settled && (
                <Link href={href('repay')} className={widget.buttonPrimary}>
                  {owed ? 'Record a payment back' : 'Record a repayment'}
                </Link>
              )}
            </section>
            <p className={styles.note}>
              <span>Click a repayment to see it, edit its note, or delete it.</span>
            </p>
          </aside>
        </div>
      )}

      {openRep && <RepaymentSheet r={openRep} reps={reps} onClose={() => setOpenRep(null)} />}
      {openPayment && sched.model && (
        <PaymentSheet
          e={openPayment}
          first={sched.model.schedule.events.find((x) => x.kind === 'repeating')?.key === openPayment.key}
          details={sched.details(openPayment)}
          repayHref={href('repay', { amount: String(Math.round(openPayment.amount)), ...(openPayment.scheduledId ? { scheduled: openPayment.scheduledId } : {}) })}
          planHref={href('plan')}
          onEdit={() => {
            const e = openPayment;
            setOpenPayment(null);
            setEditing(e.kind === 'scheduled' ? { kind: 'oneOff', scheduledId: e.scheduledId } : { kind: 'next' });
          }}
          onSkip={() => {
            const e = openPayment;
            setOpenPayment(null);
            void sched.skip(e);
          }}
          onDelete={() => {
            const e = openPayment;
            setOpenPayment(null);
            void sched.removeOneOff(e);
          }}
          onClose={() => setOpenPayment(null)}
        />
      )}
      {editing?.kind === 'oneOff' && sheets.oneOff(debtId, editing.scheduledId, () => setEditing(null))}
      {editing?.kind === 'next' && sheets.nextPayment(debtId, () => setEditing(null))}
      {sheets.settle(settle, debt.name, page.hero.headlineAmount ?? 0)}
      {wallet &&
        sheets.wallet(debtId, () => {
          setWallet(false);
          if (initialWallet) router.replace(`/debts/${id}`);
        })}
      {confirm === 'archive' && (
        <ConfirmDialog
          title={`Archive ${debt.name}?`}
          message="It leaves your lists. Its history stays in Insights, and you can bring it back from Archived on the Debts page."
          confirmLabel="Archive"
          cancelLabel="Cancel"
          tone="neutral"
          onConfirm={async () => {
            setConfirm(null);
            await logic.archive();
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'delete' && (
        <ConfirmDialog
          title={`Delete ${debt.name}?`}
          message="It has no repayments. This cannot be undone."
          confirmLabel="Delete"
          cancelLabel="Keep it"
          tone="danger"
          onConfirm={async () => {
            setConfirm(null);
            await logic.remove();
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

type Reps = ReturnType<typeof useRepaymentsLogic>;

/** A payment in the schedule (W2b): when, how it splits, where it comes from, and what you can do with it. */
function PaymentSheet({
  e,
  first,
  details,
  repayHref,
  planHref,
  onEdit,
  onSkip,
  onDelete,
  onClose,
}: {
  e: ScheduleEvent;
  /** The plan's next payment: only that one can be changed or skipped on its own. */
  first: boolean;
  details: { title: string; sub: string; paidFrom: string | null; budget: { label: string; href: string } | null; reminder: string; oneOff: boolean } | null;
  repayHref: string;
  planHref: string;
  onEdit: () => void;
  onSkip: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const oneOff = e.kind === 'scheduled';
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <SideSheet
        title={details?.title ?? long(e.date)}
        onClose={onClose}
        footer={
          <Link href={repayHref} className={widget.buttonPrimary}>
            Record it now
          </Link>
        }
      >
        {details?.sub && (
          <p className={styles.sub} style={{ whiteSpace: 'normal' }}>
            {details.sub}
          </p>
        )}
        <dl className={styles.facts}>
          <div>
            <dt>Due</dt>
            <dd>{long(e.date)}</dd>
          </div>
          <div>
            <dt>Payment</dt>
            <dd className={styles.amount}>{formatMoney(Math.round(e.amount))}</dd>
          </div>
          {e.toInterest > 0.5 && (
            <div>
              <dt>To interest</dt>
              <dd className={styles.amount}>{formatMoney(Math.round(e.toInterest / 100) * 100)}</dd>
            </div>
          )}
          <div>
            <dt>Off the loan</dt>
            <dd className={styles.amount}>{formatMoney(Math.round(e.amount) - (e.toInterest > 0.5 ? Math.round(e.toInterest / 100) * 100 : 0))}</dd>
          </div>
          {details && (
            <>
              <div>
                <dt>Paid from</dt>
                <dd>{details.paidFrom ?? 'Not chosen'}</dd>
              </div>
              {details.budget && (
                <div>
                  <dt>In your budget</dt>
                  <dd>
                    <Link href={details.budget.href} className={styles.linkButton}>
                      {details.budget.label}
                    </Link>
                  </dd>
                </div>
              )}
              <div>
                <dt>Reminder</dt>
                <dd>{details.reminder}</dd>
              </div>
            </>
          )}
        </dl>
        {oneOff || first ? (
          <div className={styles.stack}>
            <button type="button" className={widget.buttonTonal} onClick={onEdit}>
              Edit this repayment
            </button>
            {oneOff ? (
              <button type="button" className={styles.dangerButton} onClick={() => setDeleting(true)}>
                Delete this one
              </button>
            ) : (
              <button type="button" className={widget.buttonGhost} onClick={onSkip}>
                Skip this one
              </button>
            )}
          </div>
        ) : (
          <div className={styles.stack}>
            <p className={styles.sub} style={{ whiteSpace: 'normal' }}>
              This payment follows your plan. Change the plan to move it, or add a one-off repayment for a different date.
            </p>
            <Link href={planHref} className={widget.buttonTonal}>
              Change the plan
            </Link>
          </div>
        )}
      </SideSheet>
      {deleting && (
        <ConfirmDialog
          title="Delete this repayment?"
          message={`The ${formatMoney(Math.round(e.amount))} on ${long(e.date)} comes off the schedule.`}
          confirmLabel="Delete"
          cancelLabel="Keep it"
          tone="danger"
          onConfirm={() => {
            setDeleting(false);
            onDelete();
          }}
          onCancel={() => setDeleting(false)}
        />
      )}
    </>
  );
}

/** Every repayment, from the page's groups (newest first). */
function allReps(reps: Reps): RepaymentLike[] {
  const ids = reps.page.groups.flatMap((g) => g.rows.flatMap((r) => r.ids));
  return ids.map((i) => reps.find(i)).filter((r): r is RepaymentLike => r !== null);
}

/** A repayment in the side sheet: its split, Open the transaction, the note, Delete. */
function RepaymentSheet({ r, reps, onClose }: { r: RepaymentLike; reps: Reps; onClose: () => void }) {
  const w = reps.words(r);
  const [note, setNote] = useState(r.note);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <SideSheet
        title={w.title}
        onClose={onClose}
        footer={
          <>
            <button
              type="button"
              className={widget.buttonPrimary}
              disabled={busy || note === r.note}
              onClick={async () => {
                setBusy(true);
                await reps.saveNote(r, note.trim());
                setBusy(false);
                onClose();
              }}
            >
              {busy ? 'Saving…' : 'Save note'}
            </button>
            <button type="button" className={styles.dangerButton} onClick={() => setDeleting(true)}>
              Delete repayment
            </button>
          </>
        }
      >
        <p className={styles.sub} style={{ whiteSpace: 'normal' }}>
          {w.sub}
        </p>
        <dl className={styles.facts}>
          <div>
            <dt>Amount</dt>
            <dd className={styles.amount}>{formatMoney(r.amount)}</dd>
          </div>
          <div>
            <dt>To interest</dt>
            <dd className={styles.amount}>{formatMoney(Math.round(r.toInterest))}</dd>
          </div>
          <div>
            <dt>Off the loan</dt>
            <dd className={styles.amount}>{formatMoney(Math.round(r.toPrincipal))}</dd>
          </div>
          <div>
            <dt>{reps.owed ? 'Into' : 'From'}</dt>
            <dd>{r.wallet ?? 'Record only'}</dd>
          </div>
        </dl>
        {r.transactionId && (
          <Link href={`/transactions/${encodeURIComponent(r.transactionId)}`} className={widget.buttonTonal}>
            Open the transaction
          </Link>
        )}
        <label className={styles.field}>
          <span>Note</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Add a note" />
        </label>
      </SideSheet>
      {deleting && (
        <ConfirmDialog
          title="Delete this repayment?"
          message={w.deleteLine}
          confirmLabel="Delete"
          cancelLabel="Keep it"
          tone="danger"
          onConfirm={async () => {
            setDeleting(false);
            if (await reps.remove(r)) onClose();
          }}
          onCancel={() => setDeleting(false)}
        />
      )}
    </>
  );
}
