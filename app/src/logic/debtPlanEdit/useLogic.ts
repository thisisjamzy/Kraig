'use client';

// Edit payment plan (src/phone/screens/DebtPlan; on web in the side sheet): the plan's
// fields from New debt, and whether the change applies to this and future
// payments or only the next one. The Impact card says when the next
// payment is and when, at this plan, the debt is paid off; no balance
// moves until a payment is recorded.

import { useMemo, useState } from 'react';
import { updateDebtPlan } from '@/src/shared/firestore/debtWrites';
import { useDebtLedger } from '@/src/shared/hooks/useDebtLedger';
import { monthWord, projectPayments } from '@/src/viewmodels/debt';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';
import { paidFromLabel, useIncomeLines, useLoanSources, usePlanFields } from '@/src/logic/debtForm/planFields';
import { standingStateOf } from '@/src/shared/debt/interest';
import { planLikeOf, scheduledLikeOf } from '@/src/shared/firestore/debtSchedule';
import { addInterval } from '@/src/shared/firestore/aggregation';
import { nextOnlyWords, planProjection } from '@/src/viewmodels/debtRepayments';

export function useLogic(debtId: string, onSaved: (debtId: string) => void) {
  const ledger = useDebtLedger(debtId);
  const { uid, debt, accounts, repayments } = ledger;
  const plan = usePlanFields();
  const incomeLines = useIncomeLines();
  const loans = useLoanSources();
  const [scope, setScope] = useState<'future' | 'next'>('future');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const hadPlan = debt?.paymentPlan.type === 'recurring' && Boolean(debt.paymentPlan.recurring?.isActive);

  const [seededFor, setSeededFor] = useState<string | null>(null);
  if (debt && seededFor !== debtId) {
    setSeededFor(debtId);
    plan.seed(debt.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : null);
    if (debt.paymentPlan.type !== 'recurring') plan.setHasPlan(true);
  }

  const now = useMemo(() => new Date(), []);
  const value = plan.value();
  const impact = useMemo(() => {
    if (!value) return { lines: ['No payments are planned. Your balances don’t change.'], warnings: [] as string[] };
    const fromIso = value.firstPayment;
    const from = paidFromLabel(plan.paidFrom, accounts, incomeLines, loans);
    const lines = [`Next payment: ${formatMoney(value.amount)} on ${fromIso.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${from ? `, from ${from}` : ''}.`];
    const balance = debt?.currentBalance ?? 0;
    if (scope === 'future') {
      const payments = projectPayments(balance, { ...value, nextPaymentDate: value.firstPayment, isActive: true });
      if (payments.length) lines.push(`At this plan it's paid off in ${monthWord(payments[payments.length - 1].date, now)}, after ${payments.length} ${payments.length === 1 ? 'payment' : 'payments'}.`);
    } else {
      lines.push('After it, the plan carries on as before.');
    }
    lines.push('Your balances don’t change until a payment is recorded.');
    return { lines, warnings: fromIso < new Date(now.getFullYear(), now.getMonth(), now.getDate()) ? ['That date is in the past, so the payment shows as late.'] : [] };
  }, [value, plan.paidFrom, accounts, incomeLines, loans, debt, scope, now]);

  // The phone plan (D06): the projection with interest, from today.
  const state = useMemo(() => (debt ? standingStateOf(debt, repayments, now) : null), [debt, repayments, now]);
  const projection = useMemo(() => {
    if (!debt || !state) return null;
    const planLike = value ? { amount: value.amount, interval: value.interval, nextPaymentDate: value.firstPayment, isActive: true } : null;
    return planProjection(state, planLike, scheduledLikeOf(debt.paymentPlan.scheduled), formatMoney);
  }, [debt, state, value]);
  // D06N: only the next payment, on the stored plan.
  const stored = debt ? planLikeOf(debt) : null;
  const nextOnly = stored && stored.isActive && debt ? nextOnlyWords(debt.name, stored, addInterval(stored.nextPaymentDate, stored.interval), formatMoney) : null;

  const valid = plan.valid && (scope === 'future' || Boolean(value));

  async function handleSave() {
    if (!uid || saving || !valid) return;
    setSaving(true);
    setSaveError(null);
    try {
      await updateDebtPlan(uid, debtId, value, hadPlan ? scope : 'future', formatMoney);
      showToast(value ? 'Plan saved' : 'Repeating payment stopped');
      onSaved(debtId);
    } catch (caught) {
      setSaveError(caught instanceof Error && caught.message && !/network|offline|unavailable/i.test(caught.message) ? caught.message : 'Could not save. Check your connection and try again.');
      setSaving(false);
    }
  }

  /** D06N: a different amount or date once; the plan carries on after. */
  async function saveNextOnly(amount: number, date: Date) {
    if (!uid || !stored) return;
    const current = debt?.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
    if (!current) return;
    await updateDebtPlan(uid, debtId, { amount, interval: current.interval, firstPayment: date, paidFrom: current.paidFrom ?? null, automation: current.automation ?? 'off' }, 'next', formatMoney);
    showToast('Next payment changed');
  }

  return { debt, accounts, plan, hadPlan, projection, nextOnly, stored, saveNextOnly, scope, setScope, impact, valid, saving, saveError, handleSave, loading: ledger.loading, error: ledger.error };
}
