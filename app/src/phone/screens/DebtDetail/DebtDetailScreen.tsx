'use client';

// The phone debt page (docs/screens/debts/phone D03, D03b to D03f, D03O,
// D03M): the hero ring, the overdue callout, three tiles, where the money
// went, Coming up, Recent repayments and Details, with the ... menu.
// Words per state come from src/viewmodels/debtDetailPage.ts through the
// shared logic (src/logic/debtDetail/useLogic.ts).

import { loadReceiptAssets } from '@/src/logic/planningBucket/receiptPdf';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Archive, ArchiveRestore, ArrowLeftRight, ChevronDown, ChevronRight, Download, MoreHorizontal, Pencil, X } from 'lucide-react';
import { useDebtStatementExport } from '@/src/logic/debtStatement/exportPdf';
import { useLogic } from '@/src/logic/debtDetail/useLogic';
import { LoanUseCard } from '@/src/widgets/Debts/LoanUse';
import type { LoanUse } from '@/src/viewmodels/loanUse';
import { DebtRing } from '@/src/widgets/Debts/DebtRing';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { useSettleDebt } from '@/src/widgets/SettleDebt/SettleDebt';
import { SettleSheet, WalletSheet } from '@/src/phone/screens/Debts/OutcomeSheets';
import { formatMoney } from '@/src/widgets/Money/Money';
import { MenuRow, TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';
import type { DetailPage } from '@/src/viewmodels/debtDetailPage';
import type { DebtFormKind } from '@/src/shared/navigation/debtForms';

export function DebtDetailScreen({ debtId, initialWallet = false }: { debtId: string; /** /debts/[id]/wallet on a phone: D15 open. */ initialWallet?: boolean }) {
  const router = useRouter();
  const logic = useLogic(debtId);
  const { debt, page, loading, error, formHref } = logic;
  const settle = useSettleDebt(debt ?? null);
  const [wallet, setWallet] = useState(initialWallet);
  const statement = useDebtStatementExport(debtId, 'share');

  if (loading || error || !debt || !page) {
    return (
      <div className={styles.page}>
        <TopBar title={debt?.name ?? 'Debt'} fallback="/debts" />
        <ScreenState loading={loading} error={error ? 'Could not load this debt.' : !loading ? 'This debt could not be found.' : null} onRetry={() => router.refresh()} />
      </div>
    );
  }

  return (
    <>
      <DebtDetailView
        debtId={debtId}
        name={debt.name}
        page={page}
        formHref={formHref}
        canSettle={settle.canSettle}
        onSettle={settle.start}
        onReopen={logic.reopen}
        onArchive={logic.archive}
        archived={logic.archived}
        onRestore={logic.restore}
        onWallet={() => setWallet(true)}
        onExport={statement.ready ? statement.exportPdf : undefined}
        loanUse={logic.loanUse}
      />
      <SettleSheet s={settle} debtName={debt.name} amount={page.hero.headlineAmount ?? 0} />
      {wallet && (
        <WalletSheet
          debtId={debtId}
          onClose={() => {
            setWallet(false);
            if (initialWallet) router.replace(`/debts/${encodeURIComponent(debtId)}`);
          }}
        />
      )}
    </>
  );
}

/** The page itself, from its page model (also on /dev/debts with sample data). */
export function DebtDetailView({
  debtId,
  name,
  page,
  formHref,
  canSettle,
  onSettle,
  onReopen,
  onArchive,
  archived = false,
  onRestore,
  onWallet,
  onExport,
  loanUse = null,
  initialDetails = false,
  initialMenu = false,
}: {
  debtId: string;
  name: string;
  page: DetailPage;
  formHref: (kind: DebtFormKind, debtId?: string | null, params?: Record<string, string>) => string;
  canSettle: boolean;
  onSettle: () => void;
  onReopen: () => Promise<void>;
  onArchive: () => Promise<void>;
  /** Archived: the menu offers Restore in place of Archive. */
  archived?: boolean;
  onRestore?: () => Promise<void>;
  /** D15 opens as a sheet; without it the row links to the wallet page. */
  onWallet?: () => void;
  /** D03M Export as PDF (P1). */
  onExport?: () => void;
  /** A planned loan after it came in: planned against spent. */
  loanUse?: LoanUse | null;
  initialDetails?: boolean;
  initialMenu?: boolean;
}) {
  const [menu, setMenu] = useState(initialMenu);
  const [archiving, setArchiving] = useState(false);
  const [details, setDetails] = useState(initialDetails);
  const [busy, setBusy] = useState(false);
  const debt = { name };

  const more = (
    <button
      type="button"
      className={styles.circle}
      onClick={() => {
        setMenu(true);
        // The PDF's fonts and logo, ahead of Export as PDF (the share sheet needs the tap).
        void loadReceiptAssets().catch(() => undefined);
      }}
      aria-label="More"
    >
      <MoreHorizontal size={20} />
    </button>
  );

  const { hero, actions, tiles, where, comingUp, recent, callout } = page;
  const tileHref = (to: 'interest' | 'schedule' | 'plan' | null) => (to === 'interest' ? formHref('edit', debtId) : to ? formHref('plan', debtId) : null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <TopBar title={debt.name} fallback="/debts" right={more} />

      {callout && (
        <section className={styles.callout} role="status">
          <p>{callout.text}</p>
          <div className={styles.calloutActions}>
            <Link href={formHref('repay', debtId, { amount: String(callout.amount) })} className={styles.primary}>
              Record it
            </Link>
            <Link href={formHref('plan', debtId)} className={styles.amberLink}>
              Move the date
            </Link>
          </div>
        </section>
      )}

      <section className={styles.hero} aria-label="Progress">
        <DebtRing size={168} share={hero.share} state={hero.ring} label={`${hero.percent} ${hero.centre}`}>
          <span className={styles.heroPercent}>{hero.percent}</span>
          <span className={styles.heroCentre}>{hero.centre}</span>
        </DebtRing>
        <p className={styles.heroHeadline}>{hero.headlineAmount !== null ? `${formatMoney(hero.headlineAmount)} ${hero.headlineUnit}` : hero.headline}</p>
        <p className={styles.heroSub}>{hero.sub}</p>
        <div className={styles.buttons} data-one={actions.primary ? undefined : true}>
          {actions.primary?.action === 'repay' && (
            <Link href={formHref('repay', debtId)} className={styles.primary}>
              {actions.primary.label}
            </Link>
          )}
          {actions.primary?.action === 'repayments' && (
            <Link href={`/debts/${encodeURIComponent(debtId)}/repayments`} className={styles.primary}>
              {actions.primary.label}
            </Link>
          )}
          {actions.secondary.action === 'plan' && (
            <Link href={formHref('plan', debtId)} className={styles.tonal}>
              {actions.secondary.label}
            </Link>
          )}
          {actions.secondary.action === 'archive' && (
            <button type="button" className={styles.tonal} onClick={() => setArchiving(true)}>
              {actions.secondary.label}
            </button>
          )}
          {actions.secondary.action === 'reopen' && (
            <button type="button" className={styles.tonal} disabled={busy} onClick={() => run(onReopen)}>
              {busy ? 'Reopening…' : actions.secondary.label}
            </button>
          )}
        </div>
      </section>

      {tiles && (
        <div className={styles.tiles}>
          {tiles.map((t) => {
            const body = (
              <>
                <span className={styles.tileLabel}>{t.label}</span>
                <span className={styles.tileValue} data-amount={t.amount || undefined}>
                  {t.value}
                </span>
                <span className={styles.tileSub} data-late={t.late || undefined}>
                  {t.sub}
                </span>
              </>
            );
            const href = tileHref(t.to);
            return href ? (
              <Link key={t.label} href={href} className={styles.tile}>
                {body}
              </Link>
            ) : (
              <div key={t.label} className={styles.tile}>
                {body}
              </div>
            );
          })}
        </div>
      )}

      {loanUse && <LoanUseCard use={loanUse} variant="phone" />}

      {where && (
        <section className={styles.card} aria-label="Where the money went">
          <h2 className={styles.whereTitle}>{where.title}</h2>
          {where.lines.map((l) => (
            <div key={l.label} className={styles.dotRow}>
              <span className={styles.dot} data-tone={l.tone} aria-hidden />
              <span>{l.label}</span>
              <span>{formatMoney(l.amount)}</span>
            </div>
          ))}
        </section>
      )}

      {page.toGoals && (
        <section className={styles.card} aria-label="Moved to goals">
          <h2 className={styles.whereTitle}>{page.toGoals.title}</h2>
          {page.toGoals.lines.map((l) => (
            <Link key={l.goalId} href={`/budget/savings/${l.goalId}`} className={styles.dotRow}>
              <span className={styles.dot} data-tone="loan" aria-hidden />
              <span>{l.label}</span>
              <span>{formatMoney(l.amount)}</span>
            </Link>
          ))}
        </section>
      )}

      {page.noPlan && (
        <section className={styles.noPlan}>
          <h3>No plan yet</h3>
          <p className={styles.label}>Set one up to see when this is paid off and what is coming.</p>
          <Link href={formHref('plan', debtId)} className={styles.tonal}>
            Set a plan
          </Link>
        </section>
      )}

      {comingUp.length > 0 && (
        <section aria-label="Coming up">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>Coming up</h2>
            <Link href={`/debts/${encodeURIComponent(debtId)}/full-schedule`} className={styles.link}>
              Full schedule
            </Link>
          </div>
          <div className={styles.band} style={{ marginTop: 'var(--space-md)' }}>
            {comingUp.map((c) => (
              <Link
                key={c.key}
                href={c.late ? formHref('repay', debtId, { amount: String(c.amount), ...(c.scheduledId ? { scheduled: c.scheduledId } : {}) }) : `/debts/${encodeURIComponent(debtId)}/full-schedule`}
                className={styles.row}
              >
                <span className={styles.rowText}>
                  <span className={styles.rowName}>{c.date}</span>
                  {c.line && (
                    <span className={styles.rowLine} data-late={c.late || undefined}>
                      {c.line}
                    </span>
                  )}
                </span>
                <span className={styles.rowAmount}>{formatMoney(c.amount)}</span>
                <ChevronRight size={18} className={styles.chevron} />
              </Link>
            ))}
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section id="recent" aria-label="Recent repayments">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>{page.owed ? 'Recent money received' : 'Recent repayments'}</h2>
            <Link href={`/debts/${encodeURIComponent(debtId)}/repayments`} className={styles.link}>
              {page.owed ? 'All of it' : 'All repayments'}
            </Link>
          </div>
          <div className={styles.band} style={{ marginTop: 'var(--space-md)' }}>
            {recent.map((r) => (
              <Link key={r.id} href={`/debts/${encodeURIComponent(debtId)}/repayments?open=${encodeURIComponent(r.id)}`} className={styles.row}>
                <span className={styles.rowText}>
                  <span className={styles.rowName}>{r.date}</span>
                  <span className={styles.rowLine}>{r.line}</span>
                </span>
                <span className={styles.rowAmount}>{formatMoney(r.amount)}</span>
                <ChevronRight size={18} className={styles.chevron} />
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className={styles.details}>
        <button type="button" className={styles.detailsHead} aria-expanded={details} onClick={() => setDetails((v) => !v)}>
          <span>
            <strong>Details</strong>
            {!details && <span className={styles.label}>{page.owed ? 'Who, wallet, dates, notes' : 'Lender, wallet, dates, notes'}</span>}
          </span>
          <ChevronDown size={20} style={{ transform: details ? 'rotate(180deg)' : undefined }} />
        </button>
        {details &&
          page.details.map((d) => (
            <div key={d.label} className={styles.detailRow} data-block={d.block || undefined}>
              <span>{d.label}</span>
              <span className={d.mono ? styles.mono : undefined}>{d.value}</span>
              {d.change && (
                <Link href={formHref('wallet', debtId)} className={styles.link}>
                  Change
                </Link>
              )}
            </div>
          ))}
      </section>

      {menu && (
        <Modal sheet title={debt.name} onClose={() => setMenu(false)}>
          <div className={styles.menu}>
            <MenuRow href={formHref('edit', debtId)} icon={<Pencil size={18} />} tone="purple" title="Edit debt" sub={page.owed ? 'Name, amount, interest, who, notes' : 'Name, amount, interest, lender, notes'} />
            <MenuRow
              href={onWallet ? undefined : formHref('wallet', debtId)}
              onClick={
                onWallet
                  ? () => {
                      setMenu(false);
                      onWallet();
                    }
                  : undefined
              }
              icon={<ArrowLeftRight size={18} />} tone="blue" title="Change how it affects your wallets" sub={page.owed ? 'Left a wallet, or record only' : 'Came into a wallet, or record only'} />
            {canSettle && (
              <MenuRow
                icon={<X size={18} />}
                tone="amber"
                title={page.owed ? 'Forgive what is left' : 'Cancelled by the lender'}
                sub="Write off what is left. No money moves."
                onClick={() => {
                  setMenu(false);
                  onSettle();
                }}
              />
            )}
            {onExport && (
              <MenuRow
                icon={<Download size={18} />}
                tone="blue"
                title="Export as PDF"
                sub="Key figures, the schedule and repayments so far"
                onClick={() => {
                  setMenu(false);
                  onExport();
                }}
              />
            )}
            {archived && onRestore ? (
              <MenuRow
                icon={<ArchiveRestore size={18} />}
                tone="grey"
                title="Restore"
                sub="Bring it back into your lists."
                onClick={() => {
                  setMenu(false);
                  void onRestore();
                }}
              />
            ) : (
              <MenuRow
                icon={<Archive size={18} />}
                tone="grey"
                title="Archive"
                sub="Hide it from your lists. History stays."
                onClick={() => {
                  setMenu(false);
                  setArchiving(true);
                }}
              />
            )}
            <button type="button" className={styles.cancel} onClick={() => setMenu(false)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}

      {archiving && (
        <ConfirmDialog
          title={`Archive ${debt.name}?`}
          message="It leaves your lists. Its history stays in Insights, and you can bring it back from Archived on the Debts page."
          confirmLabel="Archive"
          cancelLabel="Cancel"
          tone="neutral"
          onConfirm={async () => {
            setArchiving(false);
            await onArchive();
          }}
          onCancel={() => setArchiving(false)}
        />
      )}
    </div>
  );
}
