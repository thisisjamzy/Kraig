'use client';

// Record a repayment on a phone (docs/screens/debts/phone D05; D05b is
// the received version): the debt at the top, Amount with quick chips
// (next due, everything left; received: everything left, half), Date,
// Paid from (or Received into), the live line saying how much covers
// interest and how much comes off the loan, and a note. Saving goes back
// to the debt with "75,000 recorded" and Undo ("Paid off" when it clears
// it). The fields and save are src/logic/debtRepay.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLogic } from '@/src/logic/debtRepay/useLogic';
import { interestWords } from '@/src/viewmodels/debtInterest';
import { interestTermsOf } from '@/src/shared/debt/interest';
import { DebtRing } from '@/src/widgets/Debts/DebtRing';
import { formatMoney } from '@/src/widgets/Money/Money';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import { ukDate } from '@/src/viewmodels/debtsPage';
import { Chips, DateBox, Field, FormFrame, OptionSheet, PickBox, TextBox, formStyles as styles } from '@/src/phone/screens/Debts/FormParts';
import ps from '@/src/phone/screens/Debts/DebtsPhone.module.css';

const RECORD_ONLY = '__none__';

export function DebtRepayScreen({ debtId, prefillAmount = null, scheduledId = null }: { debtId: string; prefillAmount?: string | null; scheduledId?: string | null }) {
  const router = useRouter();
  const goBack = useGoBack();
  const v = useLogic(debtId, prefillAmount, (id) => router.replace(`/debts/${encodeURIComponent(id)}`), scheduledId);
  const [walletSheet, setWalletSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (v.loading || v.error || !v.debt) return <ScreenState loading={v.loading} error={v.error ?? (!v.loading ? 'This debt could not be found.' : null)} />;
  const debt = v.debt;
  const owed = v.owed;
  const terms = interestTermsOf(debt);
  const w = interestWords(terms);
  const sub = terms
    ? [w.rate, [w.method.toLowerCase(), w.compounding?.toLowerCase()].filter(Boolean).join(' ')].join(', ')
    : `${owed ? 'Lent' : 'Taken'} on ${ukDate(debt.startDate.toDate(), { day: 'numeric', month: 'short' })}, no interest`;
  const share = debt.principalAmount > 0 ? Math.min(1, (debt.principalRepaid ?? debt.totalRepaid ?? 0) / debt.principalAmount) : 0;
  const chipValue = v.view?.chips.find((c) => Math.abs(c.amount - Number(v.amount)) < 0.005)?.label ?? '';
  const walletOptions = [...v.accounts.map((a) => ({ value: a.id, label: a.name })), ...(!v.isCash ? [{ value: RECORD_ONLY, label: owed ? 'Not into a wallet, just record it' : 'Not from a wallet, just record it' }] : [])];
  const walletValue = v.useAccount ? v.accountId : RECORD_ONLY;
  const walletName = v.useAccount ? (v.account?.name ?? null) : owed ? 'Not into a wallet' : 'Not from a wallet';

  function save() {
    if (!(Number(v.amount) > 0)) {
      setError('Enter the amount');
      return;
    }
    setError(null);
    void v.handleSave();
  }

  return (
    <FormFrame
      title={owed ? 'Record money received' : 'Record a repayment'}
      dirty={false}
      onClose={() => goBack(`/debts/${encodeURIComponent(debtId)}`)}
      primary={{ label: owed ? 'Record money received' : 'Record repayment', busy: v.saving, onClick: save }}
      error={v.saveError ?? v.fundsError}
    >
      <div className={ps.row} style={{ border: '1px solid var(--color-border-default)', borderRadius: 'var(--radius-lg)', background: 'var(--color-bg-surface)', padding: 'var(--space-12) var(--space-md)', minHeight: 0 }}>
        <DebtRing size={36} share={share} state="active" />
        <span className={ps.rowText}>
          <span className={ps.rowName}>{debt.name}</span>
          <span className={ps.rowLine}>{sub}</span>
        </span>
        <span className={ps.rowEnd}>
          <span className={ps.rowAmount}>{formatMoney(v.balance)}</span>
          <span className={ps.rowUnit}>{owed ? 'to come' : 'left'}</span>
        </span>
      </div>

      <Field label="Amount" error={error ?? undefined} id="amount">
        <TextBox label="Amount" value={v.amount} onChange={v.setAmount} numeric suffix={v.currency} error={Boolean(error)} placeholder="0" />
      </Field>
      {v.view && v.view.chips.length > 0 && (
        <Chips
          label="Quick amounts"
          options={v.view.chips.map((c) => ({ value: c.label, label: c.label }))}
          value={chipValue}
          onChange={(label) => {
            const c = v.view?.chips.find((x) => x.label === label);
            if (c) v.setAmount(String(c.amount));
          }}
        />
      )}

      <Field label="Date">
        <DateBox label="Date" value={v.date} onChange={v.setDate} />
      </Field>

      <Field label={owed ? 'Received into' : 'Paid from'} hint={v.walletAfter !== null ? `Balance after: ${formatMoney(v.walletAfter)}` : null}>
        <PickBox value={walletName} placeholder="Choose a wallet" onClick={() => setWalletSheet(true)} />
      </Field>

      {v.view?.line && (
        <p className={styles.info}>
          <strong style={{ fontWeight: 600 }}>{v.view.line.strong}</strong>
          {v.view.line.rest && (
            <>
              <br />
              {v.view.line.rest}
            </>
          )}
        </p>
      )}
      {v.view?.over && <p className={styles.note}>{v.view.over}</p>}

      <Field label="Note (optional)">
        <TextBox label="Note" value={v.note} onChange={v.setNote} placeholder="Add a note" />
      </Field>

      {walletSheet && (
        <OptionSheet
          title={owed ? 'Received into' : 'Paid from'}
          options={walletOptions}
          value={walletValue}
          onPick={(id) => {
            if (id === RECORD_ONLY) v.setFromAccount(false);
            else {
              v.setFromAccount(true);
              v.setAccountId(id);
            }
          }}
          onClose={() => setWalletSheet(false)}
        />
      )}
    </FormFrame>
  );
}
