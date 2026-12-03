'use client';

// A planned debt's page (brief "funding and planned debt", 3.3 and 3.4),
// the same on phone and web: PLANNED (or DID NOT HAPPEN), what is expected,
// when, into which wallet and how sure; what the money is for (the funded
// baskets and items, with "Planned uses: 450,000 of 500,000"); the planned
// repayments; and the outcomes: It came in, It came in partly, It did not
// happen, Change the date, Edit. Nothing is recorded or changed until the
// user confirms; "It came in" records through Add transaction, prefilled.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { updateDoc, serverTimestamp } from 'firebase/firestore';
import { useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { bucketLineItemRef, debtRef } from '@/src/shared/firestore/refs';
import { useAccounts } from '@/src/shared/firestore/queries';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import { changePlannedDebtDate, markPlannedDebtNotHappened, resolveFunded, type FundedChoice } from '@/src/shared/firestore/plannedDebt';
import { CONFIDENCE_LABEL, coveredByPartial } from '@/src/viewmodels/plannedDebt';
import type { FirestoreDebt, PlannedDebtConfidence } from '@/src/shared/firestore/types';
import { FundingUses } from '@/src/widgets/Funding/FundingUses';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { showToast } from '@/src/widgets/Toast/Toast';
import styles from './PlannedDebt.module.css';
import { RecordId } from '@/src/widgets/RecordId/RecordId';

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const longDay = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const money = (n: number) => Math.round(n).toLocaleString('en-US');
const PRIORITY = { Urgent: 0, High: 1, Medium: 2, Low: 3 } as Record<string, number>;

function laterMonths(from: string, n: number) {
  const [y, m] = from.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => monthOf(new Date(y, m + i, 1)));
}
const monthName = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

type Funded = { bucketId: string; itemId: string; name: string; bucketName: string; amount: number; due: Date | null; recurring: boolean };

export function PlannedDebtView({ debtId }: { debtId: string }) {
  const router = useRouter();
  const { user } = useFirebaseUser();
  const { data: debt, loading } = useFirestoreDoc<FirestoreDebt>(useMemo(() => (user ? debtRef(user.uid, debtId) : null), [user, debtId]));
  const { data: accounts } = useAccounts();
  const expected = debt?.expectedDate?.toDate() ?? null;
  const month = expected ? monthOf(expected) : monthOf(new Date());
  const f = useFundingLines(month);
  const lineId = debt?.incomeLineId ?? null;

  // What the money pays for this month, in Priorities order.
  const funded: Funded[] = useMemo(
    () =>
      f.data.budget.items
        .filter((i) => lineId && i.fundingLineId === lineId && i.type !== 'Income')
        .sort(
          (a, b) =>
            Number(b.necessity === 'MustHave') - Number(a.necessity === 'MustHave') ||
            (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity) ||
            (PRIORITY[a.priority ?? 'Medium'] ?? 2) - (PRIORITY[b.priority ?? 'Medium'] ?? 2)
        )
        .map((i) => ({ bucketId: i.bucketId, itemId: i.itemId, name: i.name, bucketName: i.bucketName, amount: i.planned, due: i.due, recurring: i.recurring })),
    [f.data.budget.items, lineId]
  );

  const [sheet, setSheet] = useState<null | 'partly' | 'not' | 'resolve' | 'date' | 'edit'>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return <ScreenState loading />;
  if (!debt) return <ScreenState error="This debt could not be found." />;
  const planned = debt.status === 'planned';
  const wallet = accounts.find((a) => a.id === debt.expectedWalletId)?.name ?? null;
  const amount = debt.expectedAmount ?? 0;
  const uid = user?.uid;

  // "It came in": Add transaction as Income, Debt financing, on the line.
  function cameInHref(received: number) {
    const params = new URLSearchParams({ type: 'income', amount: String(received), debt: debtId, note: debt!.name });
    if (debt!.incomeBucketId && lineId) params.set('bucketItem', `${debt!.incomeBucketId}:${lineId}:${month}`);
    if (debt!.expectedWalletId) params.set('from', debt!.expectedWalletId);
    // The day it is recorded: today (the user can change it).
    params.set('date', isoDay(new Date()));
    return `/add-transaction?${params.toString()}`;
  }

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    try {
      await action();
      showToast(done);
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Something went wrong. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/debts" className={styles.back} aria-label="Back to Debt">
          <ArrowLeft size={18} strokeWidth={2} />
        </Link>
        <span className={styles.chip} data-tone={planned ? 'planned' : 'muted'}>
          {planned ? 'Planned' : 'Did not happen'}
        </span>
        <h1 className={styles.name}>{debt.name}</h1>
        {debt.lender && <p className={styles.sub}>From {debt.lender}</p>}
      </header>

      <dl className={styles.facts}>
        <div>
          <dt>Expected amount</dt>
          <dd className={styles.amount}>
            {money(amount)} {debt.currency}
          </dd>
        </div>
        <div>
          <dt>{planned ? 'Expected on' : 'Was expected on'}</dt>
          <dd>{expected ? longDay(expected) : 'No date'}</dd>
        </div>
        <div>
          <dt>Arrives in</dt>
          <dd>{wallet ?? 'Choose when it arrives'}</dd>
        </div>
        <div>
          <dt>How sure</dt>
          <dd>{CONFIDENCE_LABEL[debt.confidence ?? 'likely']}</dd>
        </div>
      </dl>

      {lineId && <FundingUses lineId={lineId} month={month} title="What this money is for" words={{ lead: 'Planned uses' }} />}
      {!planned && funded.length > 0 && (
        <p className={styles.warning}>
          {funded.length} {funded.length === 1 ? 'item depended' : 'items depended'} on {debt.name} and {funded.length === 1 ? 'is' : 'are'} unfunded now.{' '}
          <button type="button" className={styles.link} onClick={() => setSheet('resolve')}>
            Choose what to do
          </button>
        </p>
      )}

      {(debt.plannedRepayments?.length ?? 0) > 0 && (
        <section className={styles.section} aria-label="Planned repayments">
          <h2 className={styles.sectionTitle}>Planned repayments</h2>
          <ul className={styles.list}>
            {debt.plannedRepayments!.map((r, i) => (
              <li key={i}>
                <span>{longDay(r.date.toDate())}</span>
                <span className={styles.amount}>{money(r.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {planned && (
        <div className={styles.actions}>
          <Link href={cameInHref(amount)} className={styles.primary}>
            It came in
          </Link>
          <button type="button" className={styles.secondary} onClick={() => setSheet('partly')}>
            It came in partly
          </button>
          <button type="button" className={styles.secondary} onClick={() => setSheet('date')}>
            Change the date
          </button>
          <button type="button" className={styles.secondary} onClick={() => setSheet('edit')}>
            Edit
          </button>
          <button type="button" className={styles.danger} onClick={() => setSheet('not')}>
            It did not happen
          </button>
        </div>
      )}

      {sheet === 'partly' && (
        <PartlySheet
          debtName={debt.name}
          expected={amount}
          funded={funded}
          month={month}
          lines={f.lines.filter((l) => l.lineId !== lineId)}
          busy={busy}
          onClose={() => setSheet(null)}
          onConfirm={async (received, choices) => {
            if (!uid) return;
            const ok = await run(() => resolveFunded(uid, month, choices), 'Saved. Now record what came in.');
            if (ok) router.push(cameInHref(received));
          }}
        />
      )}
      {sheet === 'resolve' && (
        <PartlySheet
          debtName={debt.name}
          expected={0}
          funded={funded}
          month={month}
          lines={f.lines.filter((l) => l.lineId !== lineId)}
          busy={busy}
          resolveOnly
          onClose={() => setSheet(null)}
          onConfirm={async (_received, choices) => {
            if (!uid) return;
            if (await run(() => resolveFunded(uid, month, choices), 'Done')) setSheet(null);
          }}
        />
      )}
      {sheet === 'not' && (
        <ConfirmDialog
          tone="neutral"
          title={`${debt.name} did not happen?`}
          message="It stays in your debts under Did not happen, with what was tied to it. Its income leaves the plan. Nothing tied to it is moved or retired until you choose."
          confirmLabel={busy ? 'Saving…' : 'It did not happen'}
          cancelLabel="Cancel"
          onCancel={() => !busy && setSheet(null)}
          onConfirm={async () => {
            if (!uid) return;
            if (await run(() => markPlannedDebtNotHappened(uid, debtId), `${debt.name} marked as did not happen`)) setSheet(funded.length ? 'resolve' : null);
          }}
        />
      )}
      {sheet === 'date' && (
        <DateSheet
          current={expected ?? new Date()}
          busy={busy}
          onClose={() => setSheet(null)}
          onConfirm={async (to, moveItems) => {
            if (!uid) return;
            if (await run(() => changePlannedDebtDate(uid, debtId, to, moveItems ? funded : null), 'Date changed')) setSheet(null);
          }}
        />
      )}
      {sheet === 'edit' && (
        <EditSheet
          debt={debt}
          wallets={accounts.filter((a) => !a.archived).map((a) => ({ id: a.id, name: a.name }))}
          busy={busy}
          onClose={() => setSheet(null)}
          onConfirm={async (patch) => {
            if (!uid) return;
            const ok = await run(async () => {
              await updateDoc(debtRef(uid, debtId), { ...patch, expectedWalletId: patch.expectedWalletId, accountId: patch.expectedWalletId, updatedAt: serverTimestamp() });
              if (debt.incomeBucketId && lineId) {
                await updateDoc(bucketLineItemRef(uid, debt.incomeBucketId, lineId), {
                  amount: patch.expectedAmount,
                  accountId: patch.expectedWalletId,
                  confidence: patch.confidence === 'confirmed' ? 'Confirmed' : 'Expected',
                  updatedAt: serverTimestamp(),
                });
              }
            }, 'Plan saved');
            if (ok) setSheet(null);
          }}
        />
      )}
      <RecordId value={debt.ref} />
    </div>
  );
}

/**
 * "It came in partly" (and, with resolveOnly, what to do with the items of
 * a debt that did not happen): the funded items in Priorities order with a
 * running total, ticked while what arrived covers them; for every item not
 * covered, postpone to a month, fund from another line, retire for this
 * month, or keep. Nothing changes until Confirm.
 */
function PartlySheet({
  debtName,
  expected,
  funded,
  month,
  lines,
  busy,
  resolveOnly = false,
  onClose,
  onConfirm,
}: {
  debtName: string;
  expected: number;
  funded: Funded[];
  month: string;
  lines: { lineId: string; name: string; bucketName: string }[];
  busy: boolean;
  resolveOnly?: boolean;
  onClose: () => void;
  onConfirm: (received: number, choices: { bucketId: string; itemId: string; recurring: boolean; due: Date | null; choice: FundedChoice }[]) => void;
}) {
  const [received, setReceived] = useState(resolveOnly ? '0' : '');
  const amount = Number(received) || 0;
  const auto = useMemo(() => coveredByPartial(funded.map((f) => ({ id: f.itemId, amount: f.amount })), amount), [funded, amount]);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const covered = (id: string) => (id in ticks ? ticks[id] : auto.covered.has(id));
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [all, setAll] = useState('');
  const later = laterMonths(month, 6);
  const options = [
    { value: 'keep', label: 'Leave it for now' },
    ...later.map((m) => ({ value: `postpone:${m}`, label: `Postpone to ${monthName(m)}` })),
    ...lines.map((l) => ({ value: `move:${l.lineId}`, label: `Fund from ${l.name}` })),
    { value: 'retire', label: `Retire for ${monthName(month)}` },
  ];
  // The running total of what is ticked, item by item.
  const runningOf = new Map<string, number>();
  funded.reduce((sum, f) => {
    const next = covered(f.itemId) ? sum + f.amount : sum;
    runningOf.set(f.itemId, next);
    return next;
  }, 0);
  const parse = (v: string): FundedChoice => (v.startsWith('postpone:') ? { kind: 'postpone', month: v.slice(9) } : v.startsWith('move:') ? { kind: 'move', lineId: v.slice(5) } : v === 'retire' ? { kind: 'retire' } : { kind: 'keep' });
  const uncovered = funded.filter((f) => !covered(f.itemId));

  return (
    <Modal title={resolveOnly ? `What depended on ${debtName}` : `${debtName} came in partly`} onClose={() => !busy && onClose()}>
      <div className={styles.sheet}>
        {!resolveOnly && (
          <label className={styles.field}>
            <span>Amount received</span>
            <input inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value.replace(/[^0-9.]/g, ''))} placeholder={money(expected)} autoFocus />
          </label>
        )}
        {!resolveOnly && <p className={styles.hint}>Tick what it covers, in priority order. The running total is on the right.</p>}
        <ul className={styles.items}>
          {funded.map((f) => {
            const on = covered(f.itemId);
            const running = runningOf.get(f.itemId) ?? 0;
            return (
              <li key={f.itemId}>
                {!resolveOnly && <input type="checkbox" checked={on} onChange={(e) => setTicks((t) => ({ ...t, [f.itemId]: e.target.checked }))} aria-label={`${f.name} is covered`} />}
                <span className={styles.itemName}>
                  {f.bucketName}: {f.name}
                  <small>{money(f.amount)}</small>
                </span>
                {!resolveOnly && <span className={styles.running} data-over={running > amount + 0.5 || undefined}>{on ? money(running) : ''}</span>}
                {!on && (
                  <select className={styles.select} value={choice[f.itemId] ?? all ?? 'keep'} onChange={(e) => setChoice((c) => ({ ...c, [f.itemId]: e.target.value }))} aria-label={`What to do with ${f.name}`}>
                    {options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            );
          })}
        </ul>
        {uncovered.length > 1 && (
          <label className={styles.field}>
            <span>For all of them</span>
            <select className={styles.select} value={all} onChange={(e) => (setAll(e.target.value), setChoice({}))}>
              <option value="">Choose one by one</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {!funded.length && <p className={styles.hint}>Nothing is funded by {debtName} this month.</p>}
        <div className={styles.sheetButtons}>
          <button
            type="button"
            className={styles.primary}
            disabled={busy || (!resolveOnly && !(amount > 0))}
            onClick={() =>
              onConfirm(
                amount,
                uncovered.map((f) => ({ bucketId: f.bucketId, itemId: f.itemId, recurring: f.recurring, due: f.due, choice: parse(choice[f.itemId] ?? all ?? 'keep') }))
              )
            }
          >
            {busy ? 'Saving…' : resolveOnly ? 'Confirm' : 'Confirm and record what came in'}
          </button>
          <button type="button" className={styles.secondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}

function DateSheet({ current, busy, onClose, onConfirm }: { current: Date; busy: boolean; onClose: () => void; onConfirm: (to: Date, moveItems: boolean) => void }) {
  const [value, setValue] = useState(isoDay(current));
  const [move, setMove] = useState(true);
  return (
    <Modal title="Change the date" onClose={() => !busy && onClose()}>
      <div className={styles.sheet}>
        <label className={styles.field}>
          <span>Expected date</span>
          <input type="date" value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} />
          <span>Move what it pays for to the new month too (one-off items; repeating items keep their months)</span>
        </label>
        <div className={styles.sheetButtons}>
          <button type="button" className={styles.primary} disabled={busy || !value} onClick={() => onConfirm(new Date(`${value}T00:00:00`), move)}>
            {busy ? 'Saving…' : 'Change the date'}
          </button>
          <button type="button" className={styles.secondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}

function EditSheet({
  debt,
  wallets,
  busy,
  onClose,
  onConfirm,
}: {
  debt: FirestoreDebt;
  wallets: { id: string; name: string }[];
  busy: boolean;
  onClose: () => void;
  onConfirm: (patch: { name: string; lender: string; expectedAmount: number; expectedWalletId: string | null; confidence: PlannedDebtConfidence }) => void;
}) {
  const [name, setName] = useState(debt.name);
  const [lender, setLender] = useState(debt.lender ?? '');
  const [amount, setAmount] = useState(String(debt.expectedAmount ?? ''));
  const [wallet, setWallet] = useState(debt.expectedWalletId ?? '');
  const [confidence, setConfidence] = useState<PlannedDebtConfidence>(debt.confidence ?? 'likely');
  return (
    <Modal title="Edit the plan" onClose={() => !busy && onClose()}>
      <div className={styles.sheet}>
        <label className={styles.field}>
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={styles.field}>
          <span>Lender</span>
          <input value={lender} onChange={(e) => setLender(e.target.value)} />
        </label>
        <label className={styles.field}>
          <span>Expected amount</span>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} />
        </label>
        <label className={styles.field}>
          <span>Arrives in</span>
          <select value={wallet} onChange={(e) => setWallet(e.target.value)}>
            <option value="">Choose when it arrives</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>How sure are you?</span>
          <select value={confidence} onChange={(e) => setConfidence(e.target.value as PlannedDebtConfidence)}>
            {(['confirmed', 'likely', 'uncertain'] as const).map((c) => (
              <option key={c} value={c}>
                {CONFIDENCE_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.sheetButtons}>
          <button
            type="button"
            className={styles.primary}
            disabled={busy || !(Number(amount) > 0) || !name.trim()}
            onClick={() => onConfirm({ name: name.trim(), lender: lender.trim(), expectedAmount: Number(amount), expectedWalletId: wallet || null, confidence })}
          >
            {busy ? 'Saving…' : 'Save the plan'}
          </button>
          <button type="button" className={styles.secondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}
