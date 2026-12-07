'use client';

// "Plan a debt" (brief "funding and planned debt", 3.2), on the form
// standard: a full page on a phone, its own page on wide screens. Labels
// above each control. Order: name and lender, amount and date, the wallet
// it should arrive in, how sure, the income basket (only with more than
// one), an optional repayment plan, then "What is this money for?".

import { useRouter } from 'next/navigation';
import { Plus, X } from 'lucide-react';
import { usePlanDebt, type PurposeKind } from '@/src/logic/plannedDebt/usePlanDebt';
import { FieldCard, FieldRow, FormFrame, MoreOptions, SegmentedField, SelectField, formFrameStyles as ff, useFormExits } from '@/src/widgets/FormFrame/FormFrame';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import type { PlannedDebtConfidence } from '@/src/shared/firestore/types';
import { monthTitle } from '@/src/viewmodels/planning';
import styles from './PlanDebtForm.module.css';

const CONFIDENCE_HINT: Record<PlannedDebtConfidence, string> = {
  confirmed: 'Agreed and dated. Every forecast counts it.',
  likely: 'Expected, not signed yet. The Expected and Optimistic forecasts count it.',
  uncertain: 'Might happen. Only the Optimistic forecast counts it.',
};

const PURPOSE_HINT: Record<PurposeKind, string> = {
  link: 'Tick the items it pays for.',
  create: 'A new expense basket named after the loan. Its new items are paid from it. Add them next.',
  later: 'Link items to it later, from the debt or any item.',
};

export function PlanDebtForm() {
  const router = useRouter();
  const v = usePlanDebt();
  const exits = useFormExits({ close: () => router.replace('/debts') });
  const amount = Number(v.amount) || 0;
  const impact =
    amount > 0 && v.lineName
      ? `Plans ${amount.toLocaleString('en-US')} ${v.currency} from ${v.lineName} as expected income on ${new Date(`${v.date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Nothing is recorded until it comes in.`
      : null;

  return (
    <FormFrame
      title="Plan a debt"
      context="A loan you have not received yet"
      onClose={exits.close}
      impact={impact}
      primary={{ label: 'Plan this debt', disabled: !v.canSave, busy: v.saving }}
      onSubmit={() => v.save()}
      error={v.error ?? (v.noCategory ? 'Add an income category first: the planned money needs one.' : null)}
    >
      {v.loading ? (
        <ScreenState loading />
      ) : (
        <>
          <FieldRow>
            <FieldCard label="Lender">
              <input className={ff.input} value={v.lender} onChange={(e) => v.setLender(e.target.value)} placeholder="SGC" autoFocus />
            </FieldCard>
            <FieldCard label="Name">
              <input className={ff.input} value={v.name} onChange={(e) => v.setName(e.target.value)} placeholder={v.lender ? `Loan from ${v.lender}` : 'Loan from SGC'} />
            </FieldCard>
          </FieldRow>
          <FieldRow>
            <FieldCard label={`Expected amount (${v.currency})`}>
              <input className={ff.input} inputMode="decimal" value={v.amount} onChange={(e) => v.setAmount(e.target.value)} placeholder="0" />
            </FieldCard>
            <FieldCard label="Expected date">
              <input type="date" className={ff.input} value={v.date} onChange={(e) => v.setDate(e.target.value)} />
            </FieldCard>
          </FieldRow>
          <SelectField label="Arrives in" value={v.walletId} onChange={v.setWalletId} options={v.wallets.map((w) => ({ value: w.id, label: w.name }))} placeholder="Choose when it arrives" />
          <SegmentedField
            label="How sure are you?"
            value={v.confidence}
            onChange={(next) => v.setConfidence(next as PlannedDebtConfidence)}
            options={[
              { value: 'confirmed', label: 'Confirmed' },
              { value: 'likely', label: 'Likely' },
              { value: 'uncertain', label: 'Uncertain' },
            ]}
            hint={CONFIDENCE_HINT[v.confidence]}
          />
          {v.incomeBaskets.length > 1 && (
            <SelectField label="Income basket" value={v.incomeBucketId} onChange={v.setIncomeBucketId} options={v.incomeBaskets.map((b) => ({ value: b.id, label: b.name }))} />
          )}

          <MoreOptions label="Repayment plan (optional)" defaultOpen={v.repayments.length > 0}>
            <p className={ff.hint}>Repayments you already expect. They count in the forecast with the loan, and become its plan when it comes in.</p>
            {v.repayments.map((r, i) => (
              <div key={i} className={styles.repayRow}>
                <FieldCard label="Date">
                  <input type="date" className={ff.input} value={r.date} onChange={(e) => v.setRepayment(i, { date: e.target.value })} />
                </FieldCard>
                <FieldCard label="Amount">
                  <input className={ff.input} inputMode="decimal" value={r.amount} onChange={(e) => v.setRepayment(i, { amount: e.target.value })} placeholder="0" />
                </FieldCard>
                <button type="button" className={styles.remove} onClick={() => v.removeRepayment(i)} aria-label="Remove this repayment">
                  <X size={16} strokeWidth={2.25} />
                </button>
              </div>
            ))}
            <button type="button" className={styles.add} onClick={v.addRepayment}>
              <Plus size={16} strokeWidth={2.25} aria-hidden /> Add a repayment
            </button>
            <FieldCard label="Notes">
              <textarea className={ff.input} rows={3} value={v.notes} onChange={(e) => v.setNotes(e.target.value)} placeholder="Terms, contact, anything to remember" />
            </FieldCard>
          </MoreOptions>

          <fieldset className={styles.baskets}>
            <legend className={styles.legend}>What will this pay for?</legend>
            {v.purpose === 'link' ? (
              <>
                <p className={ff.hint}>Tick the items this money pays for in {monthTitle(v.month)}, in any basket. They are linked to it for that month only. {Math.round(Math.max(0, v.leftUnplanned)).toLocaleString('en-US')} left unplanned.</p>
                {v.pickable.map((p, idx) => (
                  <div key={p.key}>
                    {(idx === 0 || v.pickable[idx - 1].bucketName !== p.bucketName) && <p className={styles.legend}>{p.bucketName}</p>}
                    <label className={styles.basket}>
                      <input type="checkbox" checked={v.tied.includes(p.key)} disabled={!v.tied.includes(p.key) && p.amount > v.leftUnplanned + 0.5} onChange={() => v.toggleTied(p.key)} />
                      <span>
                        {p.name} · {Math.round(p.amount).toLocaleString('en-US')}
                        {p.linkedTo.length > 0 && <span className={ff.hint}> · Paid from {p.linkedTo.map((id) => v.lineNames.get(id) ?? 'an income').join(' and ')}, moves here</span>}
                      </span>
                    </label>
                  </div>
                ))}
                {!v.pickable.length && <p className={ff.hint}>Nothing is planned that month yet.</p>}
              </>
            ) : (
              <p className={ff.hint}>{PURPOSE_HINT[v.purpose]}</p>
            )}
          </fieldset>
          <SegmentedField
            label="Or"
            value={v.purpose}
            onChange={(next) => v.setPurpose(next as PurposeKind)}
            options={[
              { value: 'link', label: 'Link items' },
              { value: 'create', label: 'Create a new basket for it' },
              { value: 'later', label: 'Decide later' },
            ]}
          />
        </>
      )}
    </FormFrame>
  );
}
