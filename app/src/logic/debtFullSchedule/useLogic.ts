'use client';

// Full schedule on a phone (docs/screens/debts/phone D07, D07R): Balance
// over time (what happened, the plan from today, Shrinking or Growing),
// the schedule by month with splits, and each payment's actions: Record
// it now, Edit this repayment, Skip this one (repeating) or Delete
// (one-off), each with a toast and Undo where it can be undone.

import { useMemo } from 'react';
import { useDebtLedger } from '@/src/shared/hooks/useDebtLedger';
import { debtLikeOf, repaymentLikesOf, standingStateOf } from '@/src/shared/debt/interest';
import { deleteScheduledRepayment, hasBudgetLine, planLikeOf, scheduledLikeOf, saveScheduledRepayment } from '@/src/shared/firestore/debtSchedule';
import { restoreNextPayment, skipNextPayment } from '@/src/shared/firestore/debtWrites';
import { paidFromKey, paidFromLabel, useIncomeLines, useLoanSources, AUTOMATION_LABEL } from '@/src/logic/debtForm/planFields';
import { balanceOf, replayDebt } from '@/src/viewmodels/debtInterest';
import { balanceOverTime, repaymentSchedule, type ScheduleEvent } from '@/src/viewmodels/debtSchedule';
import { monthlyDrop, schedulePage, upcomingWords } from '@/src/viewmodels/debtRepayments';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const REMINDER: Record<string, string> = { off: 'None', remind: 'On the day', prepare: 'Recorded on the day' };

export function useLogic(debtId: string) {
  const ledger = useDebtLedger(debtId);
  const { uid, debt, repayments, accounts } = ledger;
  const incomeLines = useIncomeLines();
  const loans = useLoanSources();
  const today = useMemo(() => new Date(), []);

  const model = useMemo(() => {
    if (!debt) return null;
    const state = standingStateOf(debt, repayments, today);
    const left = balanceOf(state);
    const plan = planLikeOf(debt);
    const schedule = repaymentSchedule(left, plan && plan.isActive ? plan : null, scheduledLikeOf(debt.paymentPlan.scheduled), 600, state.terms ? state : null);
    const past = replayDebt(debtLikeOf(debt), repaymentLikesOf(repayments), today).points;
    const chart = balanceOverTime(past, today, left, schedule, Boolean(state.terms));
    const page = schedulePage(schedule, today, chart.trend, monthlyDrop(left, today, schedule.paidOffOn), formatMoney);
    return { state, left, schedule, chart, page, principal: debt.principalAmount };
  }, [debt, repayments, today]);

  /** D07R: the sheet's rows for one payment. */
  function details(e: ScheduleEvent) {
    if (!debt) return null;
    const scheduled = e.scheduledId ? debt.paymentPlan.scheduled?.find((x) => x.id === e.scheduledId) : null;
    const recurring = debt.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
    const paidFrom = scheduled ? scheduled.paidFrom : (recurring?.paidFrom ?? null);
    const automation = scheduled ? scheduled.automation : (recurring?.automation ?? 'off');
    const words = upcomingWords(debt.name, e, formatMoney);
    return {
      ...words,
      paidFrom: paidFrom ? paidFromLabel(paidFromKey(paidFrom), accounts, incomeLines, loans) : 'Not chosen',
      budget: hasBudgetLine(debt, paidFrom) ? { label: `Debt repayments, ${e.date.toLocaleDateString('en-GB', { month: 'short' }).replace('Sept', 'Sep')}`, href: `/budget/basket/debt-repayments?month=${monthKey(e.date)}` } : null,
      reminder: REMINDER[automation] ?? AUTOMATION_LABEL[automation as keyof typeof AUTOMATION_LABEL] ?? 'None',
      oneOff: e.kind === 'scheduled',
      scheduled,
    };
  }

  async function skip(e: ScheduleEvent) {
    if (!uid) return;
    try {
      const before = await skipNextPayment(uid, debtId);
      showToast(`Skipped the payment on ${e.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`, {
        duration: 10_000,
        action: { label: 'Undo', onClick: () => void restoreNextPayment(uid, debtId, before).then(() => showToast('Skip undone')).catch(() => showToast('Could not undo that.')) },
      });
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : 'Could not save. Check your connection and try again.');
    }
  }

  async function removeOneOff(e: ScheduleEvent) {
    if (!uid || !debt || !e.scheduledId) return;
    const s = debt.paymentPlan.scheduled?.find((x) => x.id === e.scheduledId);
    try {
      await deleteScheduledRepayment(uid, debtId, e.scheduledId);
      showToast('Repayment removed', {
        duration: 10_000,
        action: s
          ? {
              label: 'Undo',
              onClick: () =>
                void saveScheduledRepayment(uid, debtId, { date: s.date.toDate(), amountMode: s.amountMode, amount: s.amount ?? null, paidFrom: s.paidFrom ?? null, automation: s.automation, note: s.note }, formatMoney)
                  .then(() => showToast('Repayment back'))
                  .catch(() => showToast('Could not undo that.')),
            }
          : undefined,
      });
    } catch (caught) {
      showToast(caught instanceof Error ? caught.message : 'Could not save. Check your connection and try again.');
    }
  }

  return { debt, model, details, skip, removeOneOff, today, loading: ledger.loading, error: ledger.error };
}
