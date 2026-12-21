'use client';

// New debt on a phone (docs/screens/debts/phone D04-1 to D04-4, D04x):
// four steps (the basics, the money, interest, paying it back) with a
// stepper, Back and Continue at the bottom; the last step saves and lands
// on the debt with "Debt saved". Errors show under the field; Continue
// stays enabled and scrolls to the first one. Closing with anything
// filled in asks "Discard this debt?". The fields and save are
// src/logic/debtForm/useLogic.ts (the web form uses the same).

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLogic } from '@/src/logic/debtForm/useLogic';
import { PLAN_INTERVALS, loanOptions, paidFromLabel, useIncomeLines, useLoanSources } from '@/src/logic/debtForm/planFields';
import { INTERVAL_LABEL } from '@/src/viewmodels/debt';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import type { DebtDirection } from '@/src/shared/firestore/types';
import type { FieldErrors } from '@/src/viewmodels/debtFormWords';
import { Chips, Choice, DateBox, Field, FormFrame, InterestFieldsBlock, OptionSheet, PickBox, TextBox, formStyles as styles, scrollToFirstError } from '@/src/phone/screens/Debts/FormParts';

const STEP_NAMES = ['The basics', 'The money', 'Interest', 'Paying it back (optional)'];
const SHORT_INTERVAL: Record<string, string> = { weekly: 'Weekly', biweekly: '2 weeks', monthly: 'Monthly', yearly: 'Yearly' };

export function DebtNewScreen({ direction, initialStep = 1 }: { direction: DebtDirection; /** The dev preview opens later steps. */ initialStep?: 1 | 2 | 3 | 4 }) {
  const router = useRouter();
  const goBack = useGoBack();
  const v = useLogic(null, { onSaved: (id) => router.replace(`/debts/${encodeURIComponent(id)}`), onSwitchType: () => {} }, { direction });
  const incomeLines = useIncomeLines();
  const loans = useLoanSources();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(initialStep);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [sheet, setSheet] = useState<'wallet' | 'paidFrom' | null>(null);
  const owed = v.direction === 'owed';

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
    } else void v.handleSave();
  }

  const paidFromOptions = [
    ...v.accounts.map((a) => ({ value: `account:${a.id}`, label: a.name })),
    { value: 'anyIncome', label: 'Any income' },
    ...incomeLines.map((l) => ({ value: `income:${l.bucketId}:${l.itemId}`, label: `${l.name} (income)` })),
    ...loanOptions(loans),
    { value: 'savings', label: 'Savings' },
  ];

  if (v.loading || v.error) return <ScreenState loading={v.loading} error={v.error} />;

  return (
    <FormFrame
      title="New debt"
      steps={{ at: step, total: 4, name: STEP_NAMES[step - 1], names: STEP_NAMES }}
      dirty={v.dirty}
      onClose={() => goBack('/debts')}
      onBack={step > 1 ? () => setStep((step - 1) as 1 | 2 | 3) : undefined}
      primary={{ label: step < 4 ? 'Continue' : 'Save debt', busy: v.saving, onClick: next }}
      error={step === 4 ? v.saveError : null}
    >
      {step === 1 && (
        <>
          <h2 className={styles.heading}>Who is it with, and how much?</h2>
          <Chips
            label="Who owes whom"
            options={[
              { value: 'owe' as const, label: 'I owe' },
              { value: 'owed' as const, label: 'Someone owes me' },
            ]}
            value={v.direction}
            onChange={v.setDirection}
          />
          <Field label="Who it is with" hint="A person or an organisation">
            <TextBox label="Who it is with" value={v.lender} onChange={v.setLender} placeholder={owed ? 'Paul Mbah' : 'Afriland First Bank'} autoFocus />
          </Field>
          <Field label="Name it" hint="So you can spot it in your lists" error={errors.name} id="name">
            <TextBox label="Name it" value={v.name} onChange={v.setName} placeholder={owed ? 'Paul, school fees' : 'Bank loan, Afriland'} error={Boolean(errors.name)} />
          </Field>
          <Field label={owed ? 'Amount lent' : 'Amount borrowed'} hint={owed ? 'What you lent, before any interest' : 'What you received, before any interest'} error={errors.amount} id="amount">
            <TextBox label="Amount" value={v.amount} onChange={v.setAmount} numeric suffix={v.currency} placeholder="0" error={Boolean(errors.amount)} />
          </Field>
          <Field label={owed ? 'Date lent' : 'Date taken'}>
            <DateBox label={owed ? 'Date lent' : 'Date taken'} value={v.borrowedOn} onChange={v.setBorrowedOn} />
          </Field>
        </>
      )}

      {step === 2 && (
        <>
          {owed ? (
            <>
              <h2 className={styles.heading}>Did this money leave one of your wallets?</h2>
              <Choice checked title="No, record it only" sub="Money owed to you is recorded only. Your wallets do not change." onClick={() => {}} />
            </>
          ) : (
            <>
              <h2 className={styles.heading}>Did this money land in one of your wallets?</h2>
              <Choice checked={v.debtType === 'cash'} title="Yes, it came into a wallet" sub="Repayments take money out of a wallet" onClick={() => v.chooseType('cash')} />
              <Choice checked={v.debtType === 'existing'} title="No, record it only" sub="A mortgage, a car loan or a bill. Repayments only log progress." onClick={() => v.chooseType('existing')} />
              {v.isCash && (
                <Field label="Which wallet" hint={v.lines.wallet} error={errors.wallet} id="wallet">
                  <PickBox value={v.accountName} placeholder="Choose a wallet" onClick={() => setSheet('wallet')} error={Boolean(errors.wallet)} />
                </Field>
              )}
            </>
          )}
        </>
      )}

      {step === 3 && (
        <>
          <h2 className={styles.heading}>Does it charge interest?</h2>
          <InterestFieldsBlock f={v.interest} error={errors.rate} line={v.lines.interest} defaultStart={v.borrowedOn} />
        </>
      )}

      {step === 4 && (
        <>
          <h2 className={styles.heading}>{owed ? 'How will it be paid back?' : 'How will you pay it back?'}</h2>
          <Choice checked={v.plan.hasPlan} title="Set up a repeating payment" sub="See when it is paid off and get reminders" onClick={() => v.plan.setHasPlan(true)} />
          <Choice checked={!v.plan.hasPlan} title="Not now" sub="Add a plan from the debt whenever you like" onClick={() => v.plan.setHasPlan(false)} />
          {v.plan.hasPlan && (
            <>
              <Field label="Amount each time" error={errors.planAmount} id="planAmount">
                <TextBox label="Amount each time" value={v.plan.amount} onChange={v.plan.setAmount} numeric suffix={v.currency} placeholder="0" error={Boolean(errors.planAmount)} />
              </Field>
              <Field label="How often">
                <Chips label="How often" options={PLAN_INTERVALS.map((i) => ({ value: i, label: SHORT_INTERVAL[i] ?? INTERVAL_LABEL[i] }))} value={v.plan.interval} onChange={v.plan.setInterval} />
              </Field>
              <Field label="First payment">
                <DateBox label="First payment" value={v.plan.firstPayment} onChange={v.plan.setFirstPayment} />
              </Field>
              {!owed && (
                <Field label="Paid from" hint="A wallet, any income, an income line or savings">
                  <PickBox value={paidFromLabel(v.plan.paidFrom, v.accounts, incomeLines, loans)} placeholder="Choose where it comes from" onClick={() => setSheet('paidFrom')} />
                </Field>
              )}
              {v.lines.plan && <p className={styles.info}>{v.lines.plan}</p>}
            </>
          )}
        </>
      )}

      {sheet === 'wallet' && <OptionSheet title="Which wallet" options={v.accounts.map((a) => ({ value: a.id, label: a.name }))} value={v.accountId} onPick={v.setAccountId} onClose={() => setSheet(null)} />}
      {sheet === 'paidFrom' && <OptionSheet title="Paid from" options={paidFromOptions} value={v.plan.paidFrom} onPick={v.plan.setPaidFrom} onClose={() => setSheet(null)} />}
    </FormFrame>
  );
}
