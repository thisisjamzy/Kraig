'use client';

// Edit debt on a phone (docs/screens/debts/phone D04E): one scrolling page
// with sections (the basics, interest, more) and Save at the bottom. The
// interest rows open a sheet with the interest fields. A changed amount
// or interest says it recalculates the balance and the schedule. Saving
// lands on the debt with "Changes saved" (and Undo when money moved).
// Where the money landed is its own sheet (Change how it affects your
// wallets), and the plan its own page.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLogic, DEBT_PRIORITIES } from '@/src/logic/debtForm/useLogic';
import { interestRows, type FieldErrors } from '@/src/viewmodels/debtFormWords';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import { fromIso } from '@/src/logic/debtForm/interestFields';
import { Chips, DateBox, Field, FormFrame, InterestFieldsBlock, PickBox, TextBox, formStyles as styles, scrollToFirstError } from '@/src/phone/screens/Debts/FormParts';

const PRIORITY_LABEL = { low: 'Low', medium: 'Medium', high: 'High' } as const;

export function DebtEditScreen({ debtId }: { debtId: string }) {
  const router = useRouter();
  const goBack = useGoBack();
  const v = useLogic(debtId, {
    onSaved: (id) => router.replace(`/debts/${encodeURIComponent(id)}`),
    onSwitchType: (to) => router.push(`/debts/${encodeURIComponent(debtId)}/wallet?to=${to}`),
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [interestOpen, setInterestOpen] = useState(false);

  if (v.loading || v.error || !v.debt) return <ScreenState loading={v.loading} error={v.error ?? (!v.loading ? 'This debt could not be found.' : null)} />;
  const owed = v.direction === 'owed';
  const rows = interestRows(v.interest.terms(fromIso(v.borrowedOn)));

  function save() {
    const e = { ...v.errorsFor(1), ...v.errorsFor(3) };
    setErrors(e);
    if (Object.keys(e).length) {
      scrollToFirstError(e);
      return;
    }
    void v.handleSave();
  }

  return (
    <FormFrame
      title="Edit debt"
      dirty={v.dirty}
      discardTitle="Discard your changes?"
      onClose={() => goBack(`/debts/${encodeURIComponent(debtId)}`)}
      primary={{ label: 'Save changes', busy: v.saving, onClick: save }}
      error={v.saveError ?? v.impact.error}
    >
      <p className={styles.section}>The basics</p>
      <Field label="Who it is with">
        <TextBox label="Who it is with" value={v.lender} onChange={v.setLender} placeholder="A person or an organisation" />
      </Field>
      <Field label="Name" error={errors.name} id="name">
        <TextBox label="Name" value={v.name} onChange={v.setName} error={Boolean(errors.name)} />
      </Field>
      <Field label={owed ? 'Amount lent' : 'Amount borrowed'} error={errors.amount} id="amount">
        <TextBox label="Amount" value={v.amount} onChange={v.setAmount} numeric suffix={v.currency} error={Boolean(errors.amount)} />
      </Field>
      <Field label={owed ? 'Date lent' : 'Date taken'}>
        <DateBox label={owed ? 'Date lent' : 'Date taken'} value={v.borrowedOn} onChange={v.setBorrowedOn} />
      </Field>

      <p className={styles.section}>Interest</p>
      <Field label="Rate" error={errors.rate} id="rate">
        <PickBox value={rows.rate} placeholder="No interest" onClick={() => setInterestOpen(true)} error={Boolean(errors.rate)} />
      </Field>
      <Field label="How it is worked out">
        <PickBox value={rows.how} placeholder="" onClick={() => setInterestOpen(true)} />
      </Field>

      <p className={styles.section}>More</p>
      <Field label="Priority">
        <Chips label="Priority" options={[...DEBT_PRIORITIES].reverse().map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} value={v.priority} onChange={v.setPriority} />
      </Field>
      <Field label="Notes">
        <label className={styles.box}>
          <textarea className={styles.textarea} rows={2} value={v.notes} onChange={(e) => v.setNotes(e.target.value)} placeholder="Optional" aria-label="Notes" />
        </label>
      </Field>

      {v.recalculates && <p className={styles.note}>Changing the amount or interest recalculates the balance and the schedule.</p>}
      {v.impact.warnings.map((w) => (
        <p key={w} className={styles.note}>
          {w}
        </p>
      ))}

      {interestOpen && (
        <Modal sheet title="Interest" onClose={() => setInterestOpen(false)}>
          <div className={styles.sheetBody}>
            <InterestFieldsBlock f={v.interest} line={v.lines.interest} defaultStart={v.borrowedOn} />
            <button type="button" className={styles.primary} onClick={() => setInterestOpen(false)}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </FormFrame>
  );
}
