'use client';

// Payment plan on a phone (docs/screens/debts/phone D06, D06N): the
// repeating payment (amount, how often, next payment, paid from, remind
// me or record it for me), the projection with interest, and "Only
// change the next payment" (a sheet: a different amount or date once,
// the plan carries on after). Turning the plan off asks first. Saving
// goes back to the debt with "Plan saved". Logic: src/logic/debtPlanEdit.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { useLogic } from '@/src/logic/debtPlanEdit/useLogic';
import { PLAN_INTERVALS, loanOptions, paidFromLabel, useIncomeLines, useLoanSources } from '@/src/logic/debtForm/planFields';
import { fromIso, isoDay } from '@/src/logic/debtForm/interestFields';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import { Chips, Choice, DateBox, Field, FormFrame, OptionSheet, PickBox, TextBox, Toggle, formStyles as styles } from '@/src/phone/screens/Debts/FormParts';

const SHORT_INTERVAL: Record<string, string> = { weekly: 'Weekly', biweekly: '2 weeks', monthly: 'Monthly', yearly: 'Yearly' };

export function DebtPlanScreen({ debtId, openNext = false }: { debtId: string; /** Opens "Only the next payment" (from Edit this repayment). */ openNext?: boolean }) {
  const router = useRouter();
  const goBack = useGoBack();
  const back = () => router.replace(`/debts/${encodeURIComponent(debtId)}`);
  const v = useLogic(debtId, back);
  const incomeLines = useIncomeLines();
  const loans = useLoanSources(debtId);
  const [sheet, setSheet] = useState<'paidFrom' | 'next' | null>(openNext ? 'next' : null);
  const [stopping, setStopping] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);

  if (v.loading || v.error || !v.debt) return <ScreenState loading={v.loading} error={v.error ?? (!v.loading ? 'This debt could not be found.' : null)} />;
  const owed = v.debt.direction === 'owed';
  const paidFromOptions = [
    ...v.accounts.map((a) => ({ value: `account:${a.id}`, label: a.name })),
    { value: 'anyIncome', label: 'Any income' },
    ...incomeLines.map((l) => ({ value: `income:${l.bucketId}:${l.itemId}`, label: `${l.name} (income)` })),
    ...loanOptions(loans),
    { value: 'savings', label: 'Savings' },
  ];

  function save() {
    if (v.plan.hasPlan && !(Number(v.plan.amount) > 0)) {
      setAmountError('Enter the amount');
      return;
    }
    setAmountError(null);
    if (v.hadPlan && !v.plan.hasPlan) setStopping(true);
    else void v.handleSave();
  }

  return (
    <FormFrame back title="Payment plan" dirty={false} onClose={() => goBack(`/debts/${encodeURIComponent(debtId)}`)} primary={{ label: 'Save plan', busy: v.saving, onClick: save }} error={v.saveError}>
      <h2 className={styles.heading}>{v.debt.name}</h2>
      <Toggle label="Repeating payment" on={v.plan.hasPlan} onChange={v.plan.setHasPlan} />
      {v.plan.hasPlan && (
        <>
          <Field label="Amount each time" error={amountError ?? undefined} id="amount">
            <TextBox label="Amount each time" value={v.plan.amount} onChange={v.plan.setAmount} numeric suffix={v.debt.currency} placeholder="0" error={Boolean(amountError)} />
          </Field>
          <Field label="How often">
            <Chips label="How often" options={PLAN_INTERVALS.map((i) => ({ value: i, label: SHORT_INTERVAL[i] }))} value={v.plan.interval} onChange={v.plan.setInterval} />
          </Field>
          <Field label="Next payment">
            <DateBox label="Next payment" value={v.plan.firstPayment} onChange={v.plan.setFirstPayment} />
          </Field>
          {!owed && (
            <Field label="Paid from" hint="A wallet, any income, an income line or savings">
              <PickBox value={paidFromLabel(v.plan.paidFrom, v.accounts, incomeLines, loans)} placeholder="Choose where it comes from" onClick={() => setSheet('paidFrom')} />
            </Field>
          )}
          <Choice checked={v.plan.automation !== 'prepare'} title="Remind me on the day" sub="You record it yourself when you pay" onClick={() => v.plan.setAutomation('remind')} />
          <Choice checked={v.plan.automation === 'prepare'} title="Record it for me on the day" sub="Dreda prepares it from the wallet above for you to confirm" onClick={() => v.plan.setAutomation('prepare')} />
        </>
      )}
      {v.projection && <p className={styles.info}>{v.projection}</p>}
      {v.nextOnly && v.plan.hasPlan && (
        <button type="button" className={styles.choice} onClick={() => setSheet('next')}>
          <span className={styles.choiceText} style={{ flex: 1 }}>
            <strong style={{ color: 'var(--color-link)' }}>Only change the next payment</strong>
            <span>A different amount or date once. The plan carries on after.</span>
          </span>
          <ChevronRight size={18} />
        </button>
      )}

      {sheet === 'paidFrom' && <OptionSheet title="Paid from" options={paidFromOptions} value={v.plan.paidFrom} onPick={v.plan.setPaidFrom} onClose={() => setSheet(null)} />}
      {sheet === 'next' && v.stored && v.nextOnly && (
        <NextOnlySheet
          lead={v.nextOnly.lead}
          after={v.nextOnly.after}
          currency={v.debt.currency}
          amount={v.stored.nextOverride?.amount ?? v.stored.amount}
          date={v.stored.nextOverride?.date ?? v.stored.nextPaymentDate}
          onSave={async (amount, date) => {
            await v.saveNextOnly(amount, date);
            setSheet(null);
            back();
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {stopping && (
        <ConfirmDialog
          title="Stop the repeating payment?"
          message="Scheduled one-off repayments stay."
          confirmLabel="Stop it"
          cancelLabel="Keep it"
          tone="neutral"
          onConfirm={() => {
            setStopping(false);
            void v.handleSave();
          }}
          onCancel={() => setStopping(false)}
        />
      )}
    </FormFrame>
  );
}

/** Only the next payment, on its own: the web schedule's payment sheet opens it (Phase 8). */
export function NextPaymentSheet({ debtId, onClose }: { debtId: string; onClose: () => void }) {
  const v = useLogic(debtId, onClose);
  if (v.loading || !v.debt || !v.stored || !v.nextOnly) return null;
  return (
    <NextOnlySheet
      lead={v.nextOnly.lead}
      after={v.nextOnly.after}
      currency={v.debt.currency}
      amount={v.stored.nextOverride?.amount ?? v.stored.amount}
      date={v.stored.nextOverride?.date ?? v.stored.nextPaymentDate}
      onSave={async (amount, date) => {
        await v.saveNextOnly(amount, date);
        onClose();
      }}
      onClose={onClose}
    />
  );
}

function NextOnlySheet({ lead, after, currency, amount, date, onSave, onClose }: { lead: string; after: string; currency: string; amount: number; date: Date; onSave: (amount: number, date: Date) => Promise<void>; onClose: () => void }) {
  const [value, setValue] = useState(String(amount));
  const [day, setDay] = useState(isoDay(date));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal sheet title="Only the next payment" onClose={onClose}>
      <div className={styles.sheetBody}>
        <p className={styles.lead} style={{ margin: 0 }}>
          {lead}
        </p>
        <Field label="Amount" error={error ?? undefined}>
          <TextBox label="Amount" value={value} onChange={setValue} numeric suffix={currency} error={Boolean(error)} />
        </Field>
        <Field label="Date" hint={after}>
          <DateBox label="Date" value={day} onChange={setDay} />
        </Field>
        <button
          type="button"
          className={styles.primary}
          disabled={busy}
          onClick={async () => {
            if (!(Number(value) > 0)) {
              setError('Enter the amount');
              return;
            }
            setBusy(true);
            try {
              await onSave(Number(value), fromIso(day));
            } catch {
              setError('Could not save. Check your connection and try again.');
              setBusy(false);
            }
          }}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={styles.tonal} onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
