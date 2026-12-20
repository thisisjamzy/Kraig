'use client';

// Record repayment (src/phone/screens/DebtRepay; on web in the side sheet). Amount
// (prefilled from the plan's next payment, or the link's `amount`), date
// (today), paid from (required for a cash debt and prefilled from the plan;
// a toggle for record only), method (Planned when it matches the plan,
// otherwise Manual; the household can change it) and a note. The Impact
// card says what's owed after and what leaves which account. Paying more
// than is owed only warns; an account without the money blocks the save.

import { useMemo, useState } from 'react';
import { deleteRepayment, recordRepayment, syncLinkedItemPayment } from '@/src/shared/firestore/aggregation';
import { standingStateOf } from '@/src/shared/debt/interest';
import { planLikeOf, REPAYMENTS_BASKET_ID, scheduledLikeOf, syncScheduledLines } from '@/src/shared/firestore/debtSchedule';
import { balanceOf } from '@/src/viewmodels/debtInterest';
import { repaymentSchedule } from '@/src/viewmodels/debtSchedule';
import { repayView } from '@/src/viewmodels/debtRepayments';
import { useDebtLedger } from '@/src/shared/hooks/useDebtLedger';
import { nextPayment, repaymentImpact } from '@/src/viewmodels/debt';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';
import { round2 } from '@/src/shared/firestore/currency';

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** `scheduledId`: recording one of the debt's scheduled repayments (it's marked recorded). */
export function useLogic(debtId: string, prefillAmount: string | null, onSaved: (debtId: string) => void, scheduledId: string | null = null) {
  const ledger = useDebtLedger(debtId);
  const { uid, debt, accounts, ctx, repayments } = ledger;
  const today = useMemo(() => new Date(), []);
  // Where it stands today, interest included (brief "Debts rebuild").
  const state = useMemo(() => (debt ? standingStateOf(debt, repayments, today) : null), [debt, repayments, today]);
  const owed = debt?.direction === 'owed';
  const isCash = debt?.debtType === 'cash';
  const recurring = debt?.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
  const next = recurring
    ? nextPayment({
        amount: recurring.amount,
        interval: recurring.interval,
        nextPaymentDate: recurring.nextPaymentDate.toDate(),
        isActive: recurring.isActive,
        nextOverride: recurring.nextOverride ? { amount: recurring.nextOverride.amount, date: recurring.nextOverride.date.toDate() } : null,
      })
    : null;

  const [amountInput, setAmount] = useState<string | null>(null);
  const [date, setDate] = useState(isoDay(new Date()));
  const [fromAccount, setFromAccount] = useState<boolean | null>(null);
  const [accountChoice, setAccountChoice] = useState('');
  const [methodChoice, setMethodChoice] = useState<'planned' | 'manual' | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Prefilled until edited: the link's amount, else the plan's next payment.
  // Owed to you (no plan): everything left.
  const amount = amountInput ?? prefillAmount ?? (next ? String(next.amount) : owed && state && balanceOf(state) > 0 ? String(balanceOf(state)) : '');
  const amountValue = Number(amount);
  // Paid from: the plan's account, else the account it was received into.
  const planAccount = recurring?.paidFrom?.kind === 'account' ? recurring.paidFrom.accountId : null;
  const accountId = accountChoice || planAccount || debt?.accountId || accounts[0]?.id || '';
  const account = accounts.find((a) => a.id === accountId) ?? null;
  const useAccount = isCash || (fromAccount ?? false);
  const autoMethod = next && Math.abs(amountValue - next.amount) < 0.005 ? 'planned' : 'manual';
  const method = methodChoice ?? autoMethod;
  const balance = state ? balanceOf(state) : (debt?.currentBalance ?? 0);
  // The next payment of the schedule (the plan or a dated one), for the chip.
  const nextDue = useMemo(() => {
    if (!debt || !state || balance <= 0.005) return null;
    const plan = planLikeOf(debt);
    const s = repaymentSchedule(balance, plan && plan.isActive ? plan : null, scheduledLikeOf(debt.paymentPlan.scheduled), 2, state.terms ? state : null);
    return s.events.find((e) => e.amount > 0.005)?.amount ?? null;
  }, [debt, state, balance]);
  const view = useMemo(
    () => (state ? repayView({ state, owed, who: debt?.lender || debt?.name || '', next: nextDue, amount: amountValue, date: fromIso(date), today }, formatMoney) : null),
    [state, owed, debt, nextDue, amountValue, date, today]
  );
  /** "Balance after: 214,500" under the wallet. */
  const walletAfter = useAccount && account && amountValue > 0 ? round2((account.currentBalance ?? 0) + (owed ? amountValue : -amountValue)) : null;

  const impact = useMemo(() => repaymentImpact({ amount: amountValue, balance, accountName: useAccount ? (account?.name ?? null) : null }, formatMoney), [amountValue, balance, useAccount, account]);

  const available = account ? round2((account.currentBalance ?? 0) - (account.lockedAmount ?? 0)) : 0;
  const fundsError = !owed && useAccount && account && amountValue > available + 0.005 ? `${account.name} only has ${formatMoney(available)} available.` : null;
  const valid = amountValue > 0 && (!useAccount || Boolean(accountId)) && !fundsError;

  async function handleSave() {
    if (!uid || !debt || saving || !valid) return;
    setSaving(true);
    setSaveError(null);
    try {
      // A dated repayment with a budget line pays that line too, as Mark
      // paid does: without the link Budget showed it paid and still to pay.
      const lineItemId = scheduledId ? ((debt.paymentPlan.scheduled ?? []).find((s) => s.id === scheduledId)?.itemId ?? null) : null;
      const line = lineItemId ? { bucketId: REPAYMENTS_BASKET_ID, itemId: lineItemId } : null;
      const { repaymentId, transactionId } = await recordRepayment(
        uid,
        { id: debtId, name: debt.name, debtType: debt.debtType, principalAmount: debt.principalAmount, paymentPlan: debt.paymentPlan },
        { amount: amountValue, date: fromIso(date), notes: note.trim(), method, accountId: useAccount ? accountId : null, categoryId: null, checkFunds: !owed, scheduledId, bucketItem: line },
        ctx
      );
      if (line && transactionId) await syncLinkedItemPayment(uid, line, transactionId, 'expense', { amount: amountValue, date: fromIso(date) }).catch(() => undefined);
      // recordRepayment leaves a scheduled one's other lines as they were; paying it off removes them.
      if (scheduledId) await syncScheduledLines(uid, debtId).catch(() => undefined);
      // "75,000 recorded" with Undo (deletes it again); "Paid off" when it clears the debt.
      const undo = {
        label: 'Undo',
        onClick: () =>
          void deleteRepayment(uid, debtId, repaymentId, ctx)
            .then(() => showToast('Repayment undone'))
            .catch((e) => showToast(e instanceof Error ? e.message : 'Could not undo that.')),
      };
      showToast(amountValue >= balance - 0.005 ? 'Paid off' : `${formatMoney(amountValue)} recorded`, { duration: 10_000, action: undo });
      onSaved(debtId);
    } catch (caught) {
      setSaveError(caught instanceof Error && caught.message && !/network|offline|unavailable/i.test(caught.message) ? caught.message : 'Could not save. Check your connection and try again.');
      setSaving(false);
    }
  }

  return {
    debt,
    owed,
    balance,
    view,
    walletAfter,
    isCash,
    accounts,
    amount,
    setAmount,
    currency: debt?.currency || ctx.base,
    date,
    setDate,
    useAccount,
    fromAccount: fromAccount ?? false,
    setFromAccount,
    accountId,
    account,
    setAccountId: setAccountChoice,
    method,
    setMethod: setMethodChoice,
    note,
    setNote,
    impact,
    fundsError,
    valid,
    saving,
    saveError,
    handleSave,
    loading: ledger.loading,
    error: ledger.error,
  };
}
