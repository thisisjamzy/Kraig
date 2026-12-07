'use client';

// The item panel's "Paid from" (brief "income links", 7 Dec 2026, 2.1 and
// 6.3): which income lines pay for the item this month, editable in place
// (the change asks "From <month> onwards" or "Just <month>"), and, when it
// differs from the plan, which income actually paid for it.

import { useState } from 'react';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import { useIncomeLedger } from '@/src/shared/hooks/useIncomeLedger';
import { fundingOverLine, storedFundingIn, type LinkScope } from '@/src/shared/budget/funding';
import { isItemActiveIn } from '@/src/shared/budget/itemLife';
import { setItemFunding } from '@/src/shared/firestore/funding';
import { formatAmountValue } from '@/src/widgets/Database/format';
import { showToast } from '@/src/widgets/Toast/Toast';
import { monthTitle } from '@/src/viewmodels/planning';
import type { FundingEntry } from '@/src/shared/firestore/types';
import { PaidFromField } from './PaidFromField';
import styles from './Funding.module.css';

export function usePaidFrom(line: { bucketId: string; itemId: string; month: string }) {
  const f = useFundingLines(line.month);
  const entry = f.data.budget.items.find((i) => i.itemId === line.itemId && i.bucketId === line.bucketId) ?? null;
  return { f, entry };
}

/** The property's value: "Salary", "Salary 100,000 · Loan 50,000", "Whatever is left of Salary", or Not linked. */
export function PaidFromSummary({ line }: { line: { bucketId: string; itemId: string; month: string } }) {
  const { f, entry } = usePaidFrom(line);
  const { ledger } = useIncomeLedger(line.month);
  if (!entry) return <span className={styles.muted}>Not linked</span>;
  const fmt = (n: number) => formatAmountValue(n);
  const shares = entry.funding;
  // A planned debt that did not happen: its line no longer applies this month.
  const dead = shares
    .map((s) => f.itemsById.get(s.lineId) as { name?: string; plannedDebtId?: string | null; activeFrom?: string | null; retiredAfter?: string | null } | undefined)
    .find((l) => l?.plannedDebtId && !isItemActiveIn(l, line.month));
  const actual = ledger.deviations.filter((d) => d.kind === 'other_income' && d.itemIds.includes(line.itemId));
  return (
    <span>
      {dead ? (
        <span className={styles.unfunded}>
          Unfunded
          <small>Depended on {dead.name}</small>
        </span>
      ) : !shares.length ? (
        <span className={styles.muted}>Not linked</span>
      ) : entry.remainderOf ? (
        <>
          {f.nameOf(entry.remainderOf)} <span className={styles.tag}>Whatever is left</span>
        </>
      ) : shares.length === 1 && Math.abs(shares[0].amount - entry.planned) < 0.5 ? (
        f.nameOf(shares[0].lineId)
      ) : (
        shares.map((s) => `${f.nameOf(s.lineId)} ${fmt(s.amount)}`).join(' · ')
      )}
      {actual.map((d, i) => (
        <small key={i} className={styles.note} style={{ display: 'block' }}>
          {d.text}
        </small>
      ))}
    </span>
  );
}

/** The editor under the properties: the picker, then the scope question. */
export function PaidFromEditor({ line, recurring, accountId, onClose }: { line: { bucketId: string; itemId: string; month: string; planned: number }; recurring: boolean; accountId: string | null; onClose: () => void }) {
  const { user } = useFirebaseUser();
  const { f, entry } = usePaidFrom(line);
  const raw = f.itemsById.get(line.itemId);
  const [value, setValue] = useState<FundingEntry[]>(() => (raw ? storedFundingIn(raw, line.month, f.bucketsById.get(line.bucketId)) : []));
  const [busy, setBusy] = useState(false);

  async function save(scope: LinkScope) {
    if (!user) return;
    setBusy(true);
    try {
      await setItemFunding(user.uid, line.bucketId, line.itemId, line.month, value.filter((e) => e.lineId), scope, recurring);
      showToast('Saved');
      onClose();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not change that.');
    } finally {
      setBusy(false);
    }
  }

  if (f.loading) return null;
  const current = entry?.funding ?? [];
  const exempt = Boolean(entry?.remainderOf);
  const over = exempt ? null : fundingOverLine(value, line.planned, f.lines, current);
  return (
    <div className={styles.section}>
      <PaidFromField value={value} onChange={setValue} lines={f.lines} walletName={f.walletName} accountId={accountId} planned={line.planned} current={current} exempt={exempt} />
      <div className={styles.actionsRow}>
        {recurring ? (
          <>
            <button type="button" className={styles.button} data-primary disabled={busy || Boolean(over)} onClick={() => void save('future')}>
              From {monthTitle(line.month)} onwards
            </button>
            <button type="button" className={styles.button} disabled={busy || Boolean(over)} onClick={() => void save('month')}>
              Just {monthTitle(line.month)}
            </button>
          </>
        ) : (
          <button type="button" className={styles.button} data-primary disabled={busy || Boolean(over)} onClick={() => void save('future')}>
            Save
          </button>
        )}
        <button type="button" className={styles.button} disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
