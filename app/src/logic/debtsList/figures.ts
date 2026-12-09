// A stored debt to the figures the Debts list shows (src/viewmodels/debtsPage.ts):
// where it stands today with interest, its next payment and the payments
// to come, in the display currency.

import { toDisplay, round2, type CurrencyContext } from '@/src/shared/firestore/currency';
import { standingStateOf } from '@/src/shared/debt/interest';
import { planLikeOf, scheduledLikeOf } from '@/src/shared/firestore/debtSchedule';
import { repaymentSchedule } from '@/src/viewmodels/debtSchedule';
import { balanceOf } from '@/src/viewmodels/debtInterest';
import type { DebtFigures } from '@/src/viewmodels/debtsPage';
import type { FirestoreDebt, FirestoreRepayment } from '@/src/shared/firestore/types';

export function debtFiguresOf(
  debt: FirestoreDebt,
  repayments: FirestoreRepayment[] | null,
  ctx: CurrencyContext,
  today: Date,
  opts: { paidFrom: (debt: FirestoreDebt, scheduledId: string | null) => string | null; paysForBaskets?: number }
): DebtFigures {
  const currency = debt.currency || ctx.base;
  const show = (n: number) => round2(toDisplay(ctx, n, currency));
  const status = (debt.status ?? 'active') as DebtFigures['status'];
  const open = status === 'active';
  const state = standingStateOf(debt, repayments, today);
  const left = status === 'forgiven' || status === 'cancelled' ? 0 : balanceOf(state);
  const plan = planLikeOf(debt);
  const schedule = open && left > 0.005 ? repaymentSchedule(left, plan && plan.isActive ? plan : null, scheduledLikeOf(debt.paymentPlan.scheduled), 36, state) : null;
  const events = (schedule?.events ?? []).filter((e) => e.amount > 0.005);
  const first = events[0] ?? null;
  return {
    id: debt.id,
    name: debt.name,
    lender: debt.lender ?? '',
    direction: debt.direction ?? 'owe',
    status,
    principal: show(debt.principalAmount),
    left: show(left),
    totalRepaid: show(debt.totalRepaid ?? 0),
    principalRepaid: show(debt.principalRepaid ?? debt.totalRepaid ?? 0),
    next: first ? { amount: show(first.amount), date: first.date } : null,
    upcoming: events.map((e, i) => ({
      date: e.date,
      amount: show(e.amount),
      from: opts.paidFrom(debt, e.scheduledId),
      last: i === events.length - 1 && e.balanceAfter <= 0.005,
      toInterest: show(e.toInterest),
    })),
    paidOffAt: debt.paidOffAt?.toDate?.() ?? null,
    settledAt: debt.settledEvent?.date?.toDate?.() ?? null,
    expectedAmount: show(debt.expectedAmount ?? 0),
    expectedDate: debt.expectedDate?.toDate?.() ?? null,
    paysForBaskets: opts.paysForBaskets ?? 0,
    startDate: debt.startDate.toDate(),
    terms: state.terms,
    interestAccrued: show(state.interestAccrued),
    confidence: debt.confidence ?? 'likely',
    createdAt: debt.createdAt?.toDate?.() ?? null,
  };
}
