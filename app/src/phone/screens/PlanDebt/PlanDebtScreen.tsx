'use client';

// Plan a debt on a phone (docs/screens/debts/phone D04P-1 to D04P-4):
// four steps (the basics, how sure, interest, what it is for). Step 4
// ticks basket items (never whole baskets) to link to the debt's Debt
// financing line, or "Decide later"; it never creates a basket. Saving
// lands on the planned debt with "Planned debt saved". The fields and
// save are the existing planned debt logic (src/logic/plannedDebt).

import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { usePlanDebt } from '@/src/logic/plannedDebt/usePlanDebt';
import { selectorView, toggleSelected, itemLabel } from '@/src/viewmodels/itemSelector';
import type { FieldErrors } from '@/src/viewmodels/debtFormWords';
import type { PlannedDebtConfidence } from '@/src/shared/firestore/types';
import { formatMoney } from '@/src/widgets/Money/Money';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import { Choice, DateBox, Field, FormFrame, InterestFieldsBlock, OptionSheet, PickBox, TextBox, formStyles as styles, scrollToFirstError } from '@/src/phone/screens/Debts/FormParts';

const STEP_NAMES = ['The basics', 'How sure', 'Interest', 'What it is for'];
const SURE: { value: PlannedDebtConfidence; title: string; sub: string }[] = [
  { value: 'confirmed', title: 'Confirmed', sub: 'Signed or agreed. Counts in every forecast.' },
  { value: 'likely', title: 'Likely', sub: 'Counts in your Expected and Optimistic forecasts' },
  { value: 'uncertain', title: 'Uncertain', sub: 'Counts only in your Optimistic forecast' },
];

export function PlanDebtScreen({ initialStep = 1 }: { /** The dev preview opens later steps. */ initialStep?: 1 | 2 | 3 | 4 } = {}) {
  const goBack = useGoBack();
  const v = usePlanDebt();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(initialStep);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [walletSheet, setWalletSheet] = useState(false);
  const amount = Number(v.amount) || 0;
  const view = useMemo(() => selectorView(v.selectable, { amount, selected: v.tied }, formatMoney), [v.selectable, amount, v.tied]);

  function next() {
    const e = v.errorsFor(step);
    setErrors(e);
    if (Object.keys(e).length) {
      scrollToFirstError(e);
      return;
    }
    if (step < 4) {
      setStep((step + 1) as 2 | 3 | 4);
      window.scrollTo({ top: 0 });
    } else void v.save('link');
  }

  if (v.loading) return <ScreenState loading />;
  const wallet = v.wallets.find((w) => w.id === v.walletId)?.name ?? null;

  return (
    <FormFrame
      title="Plan a debt"
      steps={{ at: step, total: 4, name: STEP_NAMES[step - 1], names: STEP_NAMES }}
      dirty={v.dirty}
      discardTitle="Discard this plan?"
      onClose={() => goBack('/debts')}
      onBack={step > 1 ? () => setStep((step - 1) as 1 | 2 | 3) : undefined}
      primary={{ label: step < 4 ? 'Continue' : 'Save plan', busy: v.saving, onClick: next }}
      error={v.error ?? (step === 4 && v.noCategory ? 'Add an income category first: the planned money needs one.' : null)}
    >
      {step === 1 && (
        <>
          <h2 className={styles.heading}>What are you expecting, and when?</h2>
          <Field label="Who it is from" hint="A person or an organisation">
            <TextBox label="Who it is from" value={v.lender} onChange={v.setLender} placeholder="Société Générale Cameroun" autoFocus />
          </Field>
          <Field label="Name it" hint="So you can spot it in your lists" error={errors.name} id="name">
            <TextBox label="Name it" value={v.name} onChange={v.setName} placeholder={v.lender ? `Loan from ${v.lender}` : 'Loan from SGC'} error={Boolean(errors.name)} />
          </Field>
          <Field label="Expected amount" hint="What you expect to receive" error={errors.amount} id="amount">
            <TextBox label="Expected amount" value={v.amount} onChange={v.setAmount} numeric suffix={v.currency} placeholder="0" error={Boolean(errors.amount)} />
          </Field>
          <Field label="Expected date" error={errors.date} id="date">
            <DateBox label="Expected date" value={v.date} onChange={v.setDate} error={Boolean(errors.date)} />
          </Field>
          <Field label="It should arrive in">
            <PickBox value={wallet} placeholder="Choose a wallet" onClick={() => setWalletSheet(true)} />
          </Field>
        </>
      )}

      {step === 2 && (
        <>
          <h2 className={styles.heading}>How sure are you it will come?</h2>
          {SURE.map((s) => (
            <Choice key={s.value} checked={v.confidence === s.value} title={s.title} sub={s.sub} onClick={() => v.setConfidence(s.value)} />
          ))}
        </>
      )}

      {step === 3 && (
        <>
          <h2 className={styles.heading}>Will it charge interest?</h2>
          <InterestFieldsBlock f={v.interest} error={errors.rate} line={v.interestLine} planned />
        </>
      )}

      {step === 4 && (
        <>
          <h2 className={styles.heading}>What will this money pay for?</h2>
          <p className={styles.lead}>Pick items from your baskets. They are paid when the loan comes in.</p>
          <div className={styles.selected}>
            <span>
              Selected {formatMoney(view.used)} of {formatMoney(amount)}
            </span>
            <span>{view.left >= 0 ? `${formatMoney(view.left)} free` : `${formatMoney(-view.left)} over`}</span>
          </div>
          <div className={styles.items}>
            {view.empty && <p className={styles.hint}>Nothing is planned in your baskets that month yet.</p>}
            {view.groups.map((g) => (
              <div key={g.bucketId} role="group" aria-label={g.bucketName}>
                <p className={styles.group}>{g.bucketName}</p>
                {g.rows.map((r) => (
                  <button
                    key={r.item.id}
                    type="button"
                    role="checkbox"
                    aria-checked={r.selected}
                    disabled={r.disabled}
                    className={styles.item}
                    onClick={() => v.setTied(toggleSelected(v.tied, r))}
                  >
                    <span className={styles.check} aria-hidden>
                      {r.selected && <Check size={14} strokeWidth={3} />}
                    </span>
                    <span className={styles.itemText}>
                      {itemLabel(r.item)}
                      {r.note && <small>{r.note}</small>}
                    </span>
                    <span className={styles.itemAmount}>{formatMoney(r.item.amount)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          <button type="button" className={styles.later} disabled={v.saving} onClick={() => void v.save('later')}>
            Decide later
          </button>
        </>
      )}

      {walletSheet && <OptionSheet title="It should arrive in" options={v.wallets.map((w) => ({ value: w.id, label: w.name }))} value={v.walletId} onPick={v.setWalletId} onClose={() => setWalletSheet(false)} />}
    </FormFrame>
  );
}
