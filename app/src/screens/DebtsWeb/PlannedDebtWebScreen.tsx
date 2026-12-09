'use client';

// A planned debt on web and tablet (docs/screens/debts/web W3, W3A).
// Left: the hero (dashed ring with the day, It came in, Partly or did not
// happen, Change the date) and the planned repayments. Right: the tiles,
// where it goes, and "When it comes in, it pays for": the split bar, the
// basket rows with their items indented, "Assign" on Not assigned yet
// (the item selector as a popover, W3A) and the total. The steps after
// "It came in" are the phone ones in the side sheet. Logic from
// src/logic/plannedDebtDetail.

import { useMemo, useState, type ComponentType } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Pencil, Trash2, X } from 'lucide-react';
import { useLogic } from '@/src/logic/plannedDebtDetail/useLogic';
import { loadReceiptAssets } from '@/src/logic/planningBucket/receiptPdf';
import { TopBarActions, TopBarTitle } from '@/src/widgets/AppShell/TopBarSlot';
import { useBreadcrumb, useHidePageOptions } from '@/src/widgets/AppShell/breadcrumb';
import { DataTable, type Column, type Row } from '@/src/widgets/Debts/DataTable';
import { DebtRing } from '@/src/widgets/Debts/DebtRing';
import { ItemSelector } from '@/src/widgets/Debts/ItemSelector';
import { PageTabs } from '@/src/widgets/Debts/Tabs';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { ukDate } from '@/src/viewmodels/debtsPage';
import { InSheet } from './FormHosts';
import { MoreMenu } from './MoreMenu';
import widget from '@/src/widgets/Debts/Debts.module.css';
import styles from './DebtsWeb.module.css';

type Tab = 'overview' | 'repayments';
type Logic = ReturnType<typeof useLogic>;
type Received = { amount: number; date: Date; accountId: string };

/** The steps after "It came in", the date and the edit: the phone ones, handed in by src/routes. */
export interface PlannedSheets {
  ReceivedSheet: ComponentType<{ v: Logic; partly: boolean; initial: Received | null; onClose: () => void; onContinue: (r: Received) => void }>;
  CoverStep: ComponentType<{ v: Logic; received: Received; onBack: () => void; onDone: () => void }>;
  UnfundedStep: ComponentType<{ v: Logic; onBack: () => void }>;
  DateSheet: ComponentType<{ v: Logic; onClose: () => void }>;
  EditSheet: ComponentType<{ v: Logic; onClose: () => void }>;
  TransferSheet: ComponentType<{ v: Logic; onClose: () => void }>;
}
type Sheet = 'items' | 'transfer' | 'date' | 'cameIn' | 'partly' | 'not' | 'edit' | 'delete' | null;

const PAYS_COLUMNS: Column[] = [
  { key: 'name', label: 'Basket and item', width: 'minmax(0, 1fr)' },
  { key: 'due', label: 'Due', width: '90px' },
  { key: 'amount', label: 'Amount', width: '110px', amount: true },
  { key: 'remove', label: '', width: '36px', align: 'end' },
];
const short = (d: Date) => ukDate(d, { day: 'numeric', month: 'short' });

export function PlannedDebtWebScreen({ debtId, sheets }: { debtId: string; sheets: PlannedSheets }) {
  const { ReceivedSheet, CoverStep, UnfundedStep, DateSheet, EditSheet, TransferSheet } = sheets;
  const router = useRouter();
  const v = useLogic(debtId);
  const [tab, setTab] = useState<Tab>('overview');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [step, setStep] = useState<'cover' | 'unfunded' | null>(null);
  const [received, setReceived] = useState<Received | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useBreadcrumb([
    { label: 'Money', href: '/home' },
    { label: 'Debts', href: '/debts' },
    {
      label: v.debt?.name ?? 'Planned debt',
      href: `/debts/${encodeURIComponent(debtId)}`,
    },
  ]);
  // This page's own menu has Export as PDF; the shell's would repeat it.
  useHidePageOptions();

  const dueOf = useMemo(() => new Map(v.funded.map((f) => [`${f.bucketId}/${f.itemId}`, f.due])), [v.funded]);
  const names = useMemo(() => new Map(v.funded.map((f) => [`${f.bucketId}/${f.itemId}`, f.name])), [v.funded]);
  const fundedOf = useMemo(() => new Map(v.funded.map((f) => [`${f.bucketId}/${f.itemId}`, f])), [v.funded]);

  if (v.loading || v.error || !v.debt || !v.page) {
    return <ScreenState loading={v.loading} error={v.error ?? (!v.loading ? 'This debt could not be found.' : null)} onRetry={() => router.refresh()} />;
  }
  const debt = v.debt;
  const { hero, paysFor, repayments } = v.page;
  const planned = debt.plannedRepayments ?? [];
  const toRepay = planned.reduce((s, r) => s + r.amount, 0);
  const tiles = [
    ...hero.tiles,
    ...(planned.length
      ? [
          {
            label: 'To repay',
            value: formatMoney(toRepay),
            sub: new Set(planned.map((r) => r.amount)).size === 1 ? `${planned.length} payments of ${formatMoney(planned[0].amount)}` : `${planned.length} payments`,
          },
        ]
      : []),
  ];
  const share = (n: number) => (v.amount > 0 ? `${Math.round((n / v.amount) * 100)}% of the loan` : '');
  const firstRepayment = planned.length ? [...planned].sort((a, b) => a.date.toMillis() - b.date.toMillis())[0].date.toDate() : null;

  const rows: Row[] = paysFor.groups.flatMap((g) => [
    {
      key: g.bucketId,
      group: true,
      cells: {
        name: (
          <span className={styles.groupCell}>
            <span className={styles.dot} data-basket={g.tone} aria-hidden />
            <span className={styles.name}>{g.name}</span>
            <span className={styles.sub}>{share(g.total)}</span>
          </span>
        ),
        due: '',
        amount: <span className={styles.amount}>{formatMoney(g.total)}</span>,
      },
    },
    ...g.items.map((i) => {
      const due = dueOf.get(i.key);
      return {
        key: i.key,
        indent: true,
        cells: {
          name: <span className={styles.value}>{names.get(i.key) ?? i.label}</span>,
          due: <span className={styles.sub}>{due ? short(due) : ''}</span>,
          amount: <span className={styles.amountLight}>{formatMoney(i.amount)}</span>,
          remove:
            v.planned && fundedOf.get(i.key) ? (
              <button
                type="button"
                className={styles.removeButton}
                aria-label={`Remove ${names.get(i.key) ?? i.label} from this loan`}
                title="Remove from this loan"
                disabled={v.busy}
                onClick={() => void v.removeItem(fundedOf.get(i.key)!)}
              >
                <X size={16} aria-hidden />
              </button>
            ) : (
              ''
            ),
        },
      };
    }),
  ]);
  if (paysFor.notAssigned > 0) {
    rows.push({
      key: 'free',
      group: true,
      cells: {
        name: (
          <span className={styles.groupCell}>
            <span className={styles.dot} data-basket="none" aria-hidden />
            <span className={styles.name}>Not assigned yet</span>
            <span className={styles.sub}>{share(paysFor.notAssigned)}</span>
          </span>
        ),
        due: v.planned ? (
          <button type="button" className={styles.linkButton} onClick={(e) => (setAnchor(e.currentTarget), setSheet('items'))}>
            Assign ▾
          </button>
        ) : (
          ''
        ),
        amount: <span className={styles.amount}>{formatMoney(paysFor.notAssigned)}</span>,
      },
    });
  }

  return (
    <div className={styles.page}>
      <TopBarTitle>
        <div className={styles.titleBlock}>
          <div className={styles.crumbs}>
            <Link href="/debts/list?tab=planned">
              <ArrowLeft size={14} aria-hidden /> Debts
            </Link>
            <span>/</span>
            <span>{v.planned ? 'Planned' : 'Did not happen'}</span>
          </div>
          <h1>{debt.name}</h1>
        </div>
      </TopBarTitle>
      <TopBarActions>
        <div className={styles.headActions} onMouseEnter={() => void loadReceiptAssets().catch(() => undefined)}>
          <button type="button" className={styles.outline} disabled={v.busy} onClick={() => void v.exportPdf('download')}>
            Export PDF
          </button>
          <MoreMenu
            label="More for this plan"
            items={[
              ...(v.planned
                ? [
                    {
                      key: 'edit',
                      label: 'Edit plan',
                      icon: <Pencil size={16} aria-hidden />,
                      onClick: () => setSheet('edit'),
                    },
                  ]
                : []),
              {
                key: 'delete',
                label: 'Delete plan',
                icon: <Trash2 size={16} aria-hidden />,
                danger: true,
                onClick: () => setSheet('delete'),
              },
            ]}
          />
        </div>
      </TopBarActions>
      <div className={styles.head}>
        <PageTabs
          options={[
            { value: 'overview', label: 'Overview' },
            { value: 'repayments', label: 'Planned repayments' },
          ]}
          value={tab}
          onChange={setTab}
          label="Planned debt"
        />
      </div>

      {tab === 'overview' ? (
        <div className={styles.plannedGrid}>
          <div className={styles.main}>
            <section className={`${styles.card} ${styles.hero}`} aria-label="Planned">
              <DebtRing size={168} share={0} state="planned" label={`${hero.day} ${hero.dayWord}`}>
                <span className={styles.heroCentre}>
                  <strong>{hero.day}</strong>
                  <span>{hero.dayWord}</span>
                </span>
              </DebtRing>
              <p className={styles.heroHeadline}>
                <span className={styles.heroAmount}>{hero.amount}</span>
              </p>
              <p className={styles.heroSub}>{v.planned ? 'Nothing counts as received until it comes in.' : 'It did not happen. Its history is kept.'}</p>
              {v.planned ? (
                <div className={styles.heroActions}>
                  <button type="button" className={widget.buttonPrimary} onClick={() => setSheet('cameIn')}>
                    It came in
                  </button>
                  <MoreMenu
                    label="Partly, or did not happen"
                    button={{
                      text: 'Partly, or did not happen',
                      className: widget.buttonTonal,
                    }}
                    items={[
                      {
                        key: 'partly',
                        label: 'It came in partly',
                        icon: null,
                        onClick: () => setSheet('partly'),
                      },
                      {
                        key: 'not',
                        label: 'It did not happen',
                        icon: null,
                        onClick: () => setSheet('not'),
                      },
                    ]}
                  />
                  <button type="button" className={styles.linkButton} onClick={() => setSheet('date')}>
                    Change the date
                  </button>
                </div>
              ) : (
                v.funded.length > 0 && (
                  <div className={styles.heroActions}>
                    <button type="button" className={widget.buttonTonal} onClick={() => setStep('unfunded')}>
                      Choose what happens to {v.funded.length === 1 ? 'its item' : `its ${v.funded.length} items`}
                    </button>
                  </div>
                )
              )}
            </section>
            <RepaymentsCard rows={repayments} total={toRepay} onEdit={v.planned ? () => setSheet('edit') : undefined} />
          </div>

          <div className={styles.main}>
            <div className={styles.tiles}>
              {tiles.map((t) => (
                <div key={t.label} className={`${styles.card} ${styles.tile}`}>
                  <span className={styles.summaryLabel}>{t.label}</span>
                  <span className={styles.tileValue}>{t.value}</span>
                  <span className={styles.sub}>{t.sub}</span>
                </div>
              ))}
            </div>
            <p className={styles.whereNote}>
              {[v.wallet ? `Goes into ${v.wallet}.` : 'No wallet chosen yet.', firstRepayment ? `Repayments start on ${short(firstRepayment)}.` : null].filter(Boolean).join(' ')}
            </p>
            <section className={`${styles.card} ${styles.paysCard}`} aria-label="When it comes in, it pays for">
              <div className={styles.cardHead}>
                <span className={styles.two}>
                  <h2>When it comes in, it pays for</h2>
                  <span className={styles.sub}>{paysFor.line} to basket items</span>
                </span>
                {v.planned && (
                  <span className={styles.headActions}>
                    <button type="button" className={widget.buttonGhost} onClick={() => setSheet('transfer')}>
                      Plan a transfer
                    </button>
                    <button type="button" className={widget.buttonTonal} onClick={(e) => (setAnchor(e.currentTarget), setSheet('items'))}>
                      Add items
                    </button>
                  </span>
                )}
              </div>
              <div className={styles.splitBar} aria-hidden>
                {paysFor.segments.map((s) => (
                  <span key={s.bucketId} data-basket={s.tone} style={{ width: `${s.share * 100}%` }} />
                ))}
              </div>
              {rows.length > 0 ? (
                <DataTable
                  label="What it pays for"
                  columns={PAYS_COLUMNS}
                  rows={rows}
                  total={{
                    name: 'Total planned',
                    due: '',
                    amount: formatMoney(v.amount),
                  }}
                />
              ) : (
                <p className={styles.empty}>Nothing tied to it yet.</p>
              )}
            </section>
          </div>
        </div>
      ) : (
        <div className={styles.columns} data-wide>
          <RepaymentsCard rows={repayments} total={toRepay} onEdit={v.planned ? () => setSheet('edit') : undefined} />
        </div>
      )}

      {sheet === 'items' && (
        <ItemSelector
          presentation="popover"
          anchor={anchor}
          title={`Assign ${formatMoney(paysFor.notAssigned)} to basket items`}
          description={v.expected ? `Only items due on or after ${short(v.expected)} are shown, so the money is there in time.` : 'Pick items from your baskets.'}
          items={v.selectable}
          amount={paysFor.notAssigned}
          dueFrom={v.expected}
          format={formatMoney}
          confirmLabel={(n) => (n === 0 ? 'Assign' : `Assign ${n} ${n === 1 ? 'item' : 'items'}`)}
          onConfirm={async (ids) => {
            if (await v.addItems(ids)) setSheet(null);
          }}
          onCancel={() => setSheet(null)}
        />
      )}
      {sheet === 'transfer' && <TransferSheet v={v} onClose={() => setSheet(null)} />}
      {sheet === 'date' && <DateSheet v={v} onClose={() => setSheet(null)} />}
      {sheet === 'edit' && <EditSheet v={v} onClose={() => setSheet(null)} />}
      {(sheet === 'cameIn' || sheet === 'partly') && (
        <ReceivedSheet
          v={v}
          partly={sheet === 'partly'}
          initial={received}
          onClose={() => setSheet(null)}
          onContinue={(r) => {
            setReceived(r);
            setSheet(null);
            setStep('cover');
          }}
        />
      )}
      {step === 'cover' && received && (
        <InSheet>
          <CoverStep v={v} received={received} onBack={() => (setStep(null), setSheet('partly'))} onDone={() => setStep(null)} />
        </InSheet>
      )}
      {step === 'unfunded' && (
        <InSheet>
          <UnfundedStep v={v} onBack={() => setStep(null)} />
        </InSheet>
      )}
      {sheet === 'not' && (
        <ConfirmDialog
          title="Mark as did not happen?"
          message={`${debt.name} moves to Did not happen and stops counting in your forecast. Its history is kept.`}
          confirmLabel={v.busy ? 'Saving…' : 'Continue'}
          cancelLabel="Keep planned"
          tone="neutral"
          onCancel={() => setSheet(null)}
          onConfirm={async () => {
            if (await v.notHappened()) {
              setSheet(null);
              if (v.funded.length) setStep('unfunded');
            }
          }}
        />
      )}
      {sheet === 'delete' && (
        <ConfirmDialog
          title={`Delete ${debt.name}?`}
          message="The plan and its income line are removed. The items it paid for stay in their baskets, unfunded."
          confirmLabel={v.busy ? 'Deleting…' : 'Delete plan'}
          cancelLabel="Keep it"
          tone="danger"
          onCancel={() => setSheet(null)}
          onConfirm={async () => {
            if (await v.deletePlan()) setSheet(null);
          }}
        />
      )}
    </div>
  );
}

function RepaymentsCard({ rows, total, onEdit }: { rows: { key: string; date: string; sub: string; amount: number }[]; total: number; onEdit?: () => void }) {
  return (
    <section className={`${styles.card} ${styles.listCard}`} aria-label="Planned repayments">
      <div className={styles.cardHead}>
        <h2>Planned repayments</h2>
        {onEdit && (
          <button type="button" className={styles.linkButton} onClick={onEdit}>
            Edit
          </button>
        )}
      </div>
      {rows.length === 0 && <p className={styles.empty}>No repayments planned yet.</p>}
      {rows.map((r) => (
        <div key={r.key} className={styles.upRow}>
          <span className={styles.two}>
            <span className={styles.value}>{r.date}</span>
            <span className={styles.sub}>{r.sub}</span>
          </span>
          <span className={styles.amount}>{formatMoney(r.amount)}</span>
        </div>
      ))}
      {rows.length > 0 && (
        <div className={styles.upTotal}>
          <strong className={styles.value}>You will repay</strong>
          <span className={styles.amount}>{formatMoney(total)}</span>
        </div>
      )}
    </section>
  );
}
