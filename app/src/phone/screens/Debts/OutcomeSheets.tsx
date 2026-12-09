'use client';

// The closing sheets on a debt (docs/screens/debts/phone D13, D15):
//   - D13 Cancelled by the lender (or Forgive the rest): what is written
//     off, the date and a note; no money moves. Toast with Undo (reopens).
//   - D15 How does this debt affect your wallets?: Came into a wallet or
//     Record only, what changes, and the change with Undo in its toast.
// The logic is the existing useSettleDebt and src/logic/debtWalletEffect.

import { useState } from 'react';
import { useLogic as useWalletEffect } from '@/src/logic/debtWalletEffect/useLogic';
import type { useSettleDebt } from '@/src/widgets/SettleDebt/SettleDebt';
import { Modal } from '@/src/widgets/Modal/Modal';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';
import { isoDay, fromIso } from '@/src/logic/debtForm/interestFields';
import { Choice, DateBox, Field, OptionSheet, PickBox, TextBox, formStyles as fs } from './FormParts';
import styles from './DebtsPhone.module.css';

/** D13 */
export function SettleSheet({ s, debtName, amount }: { s: ReturnType<typeof useSettleDebt>; debtName: string; amount: number }) {
  const [date, setDate] = useState(() => isoDay(new Date()));
  const [note, setNote] = useState('');
  if (!s.open) return null;
  const forgive = s.kind === 'forgiven';
  return (
    <Modal sheet title={forgive ? 'Forgive the rest' : 'Cancelled by the lender'} onClose={s.close}>
      <div className={fs.sheetBody}>
        <div className={styles.writtenOff}>
          <span className={styles.label}>{forgive ? 'Forgiven' : 'Written off'}</span>
          <strong>{formatMoney(amount)}</strong>
          <span className={styles.label}>
            Everything still {forgive ? 'owed to you' : 'owed'} on {debtName}
          </span>
        </div>
        <Field label="Date">
          <DateBox label="Date" value={date} onChange={setDate} />
        </Field>
        <Field label="Note (optional)" hint="No money moves in any wallet.">
          <TextBox label="Note" value={note} onChange={setNote} placeholder={forgive ? 'Why, or what was agreed' : 'Settlement agreed with the branch'} />
        </Field>
        {s.error && <p className={fs.saveError}>{s.error}</p>}
        <button
          type="button"
          className={fs.primary}
          disabled={s.busy || !date}
          onClick={async () => {
            const d = fromIso(date);
            if (await s.confirm(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12), note.trim())) {
              showToast(forgive ? `Forgave ${formatMoney(amount)}` : `${debtName} written off`, {
                duration: 10_000,
                action: { label: 'Undo', onClick: () => void s.reopen().then(() => showToast('Debt reopened')) },
              });
            }
          }}
        >
          {s.busy ? 'Saving…' : `${forgive ? 'Forgive' : 'Write off'} ${formatMoney(amount)}`}
        </button>
        <button type="button" className={fs.tonal} onClick={s.close}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

/** D15 */
export function WalletSheet({ debtId, onClose }: { debtId: string; onClose: () => void }) {
  const v = useWalletEffect(debtId, null, onClose);
  const [accountSheet, setAccountSheet] = useState(false);
  if (v.loading || !v.debt) return null;
  const owed = v.debt.direction === 'owed';
  const toCash = v.to === 'cash';
  const lines = v.preview?.plan?.lines ?? [];
  const noop = v.sameType || Boolean(v.preview?.plan?.noop);
  const accountName = v.accounts.find((a) => a.id === v.accountId)?.name ?? null;
  return (
    <Modal sheet title="How does this debt affect your wallets?" onClose={onClose}>
      <div className={fs.sheetBody}>
        <Choice
          checked={toCash}
          title={owed ? 'Left a wallet' : 'Came into a wallet'}
          sub={owed ? 'The loan left a wallet when you lent it. Money received goes into a wallet.' : 'The loan counts as income when it arrived. Repayments take money out of a wallet.'}
          onClick={() => v.setTo('cash')}
        />
        <Choice
          checked={!toCash}
          title="Record only"
          sub={owed ? 'Money received only logs progress. No wallet changes unless you pick one.' : 'Repayments only log progress. No wallet changes unless you pick one.'}
          onClick={() => v.setTo('existing')}
        />
        {toCash && v.current !== 'cash' && (
          <>
            <Field label={owed ? 'It left' : 'It came into'}>
              <PickBox value={accountName} placeholder="Choose a wallet" onClick={() => setAccountSheet(true)} />
            </Field>
            <Field label="On">
              <DateBox label="On" value={v.receivedOn} onChange={v.setReceivedOn} />
            </Field>
          </>
        )}
        {!noop && (lines.length > 0 || v.preview?.error) && (
          <div className={styles.whatChanges} role="status">
            <strong>What changes</strong>
            <span>{v.preview?.error ?? lines.join(' ')}</span>
          </div>
        )}
        {v.saveError && <p className={fs.saveError}>{v.saveError}</p>}
        <button type="button" className={fs.primary} disabled={v.saving || noop || !v.preview?.plan} onClick={() => void v.confirm()}>
          {v.saving ? 'Saving…' : noop ? 'No change' : toCash ? `Change to ${owed ? 'left a wallet' : 'came into a wallet'}` : 'Change to record only'}
        </button>
        <p className={styles.label} style={{ textAlign: 'center', margin: 0 }}>
          You can undo this from the toast or the debt&apos;s activity.
        </p>
        {accountSheet && <OptionSheet title={owed ? 'It left' : 'It came into'} options={v.accounts.map((a) => ({ value: a.id, label: a.name }))} value={v.accountId} onPick={v.setAccountId} onClose={() => setAccountSheet(false)} />}
      </div>
    </Modal>
  );
}
