// Debt repayments as the month's expenses (owner, 20 Dec 2026: the Budget
// page reports what happens everywhere else). Pure; tested in
// test/budgetReport.test.ts.
//
// A dated repayment with a budget line is already an item of the Debt
// repayments basket (shared/firestore/debtSchedule.ts). This adds the rest:
//   - the repeating plan's payments, and dated ones with no budget line,
//     that fall in the month (this month also holds the overdue ones);
//   - repayments recorded in the month that no basket item counts.
// Never twice: a debt whose repayments were recorded against an ordinary
// basket item planned this month is already budgeted by that item, so its
// repeating plan is left out.

import { standingStateOf } from '@/src/shared/debt/interest';
import { loanFromDoc, planLikeOf, scheduledLikeOf } from '@/src/shared/firestore/debtSchedule';
import type { FirestoreDebt, FirestoreTransaction } from '@/src/shared/firestore/types';
import { balanceOf } from '@/src/viewmodels/debtInterest';
import { repaymentSchedule } from '@/src/viewmodels/debtSchedule';
import { DEBT_PLANS_BASKET, REPAYMENTS_BASKET, type MonthItem } from '@/src/viewmodels/moneyMonth';
import type { ItemMonth } from './monthBudget';

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export interface DebtPlanInput {
  month: string;
  today: Date;
  debts: FirestoreDebt[];
  /** The month budget's items, every type. */
  items: ItemMonth[];
  transactions: FirestoreTransaction[];
  /** Debt id to the basket items its repayments were ever recorded against. */
  repaymentItems: Map<string, Set<string>>;
  /** An income line's wallet, for a plan paid from that line. */
  lineWallet: (lineId: string) => string | null;
  display: (amount: number, currency: string | null | undefined) => number;
  accountCurrency: Map<string, string>;
}

export function debtPlanItems(input: DebtPlanInput): MonthItem[] {
  const { month, today, display } = input;
  const base = { basketId: DEBT_PLANS_BASKET, basketName: 'Debt repayments', allowance: false, repeatsDay: null };
  const out: MonthItem[] = [];

  // Recorded this month, and in no basket item's figure.
  const counted = new Set(input.items.flatMap((i) => i.transactionIds));
  const nameOf = new Map(input.debts.map((d) => [d.id, d.name]));
  const seen = new Set<string>();
  for (const t of input.transactions) {
    if (!t.isDebtRepayment || t.type !== 'Expense' || !t.linkedDebtId || counted.has(t.id) || seen.has(t.id)) continue;
    const date = t.date.toDate();
    if (monthKey(date) !== month) continue;
    seen.add(t.id);
    const amount = display(t.amount, input.accountCurrency.get(t.accountId));
    out.push({
      ...base,
      id: `debt:${t.linkedDebtId}:${t.id}`,
      debtId: t.linkedDebtId,
      name: nameOf.get(t.linkedDebtId) ?? (t.description?.replace(/^Repayment: /, '') || 'A debt'),
      planned: amount,
      paid: amount,
      walletId: t.accountId,
      due: date,
      funding: [],
      paidOn: date,
      paidFromWalletId: t.accountId,
    });
  }

  // Still to pay. A month already over has nothing to come.
  const current = monthKey(today);
  if (month < current) return out;
  const expenses = input.items.filter((i) => i.type === 'Expense');
  const itemIds = new Set(expenses.map((i) => i.itemId));
  const byId = new Map(input.debts.map((d) => [d.id, d]));
  const budgeted = new Set(expenses.filter((i) => i.bucketId !== REPAYMENTS_BASKET && i.planned > 0.004).map((i) => i.itemId));
  for (const debt of input.debts) {
    if ((debt.status ?? 'active') !== 'active' || (debt.direction ?? 'owe') !== 'owe') continue;
    const state = standingStateOf(debt, null, today);
    const left = balanceOf(state);
    if (left <= 0.005) continue;
    const plan = planLikeOf(debt);
    const recurring = debt.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
    const planned = debt.paymentPlan.scheduled ?? [];
    const { events } = repaymentSchedule(left, plan?.isActive ? plan : null, scheduledLikeOf(planned), 600, state);
    const inBasket = [...(input.repaymentItems.get(debt.id) ?? [])].some((id) => budgeted.has(id));
    for (const e of events) {
      const at = monthKey(e.date);
      if (at > month) break;
      if (at < month && month !== current) continue;
      if (e.amount <= 0.005) continue;
      if (e.kind === 'repeating' && inBasket) continue;
      const own = e.scheduledId ? planned.find((s) => s.id === e.scheduledId) : undefined;
      if (own?.itemId && itemIds.has(own.itemId)) continue;
      const from = own ? own.paidFrom : recurring?.paidFrom;
      const amount = display(e.amount, debt.currency);
      // Paid from a loan: spending of that loan (owner, 21 Dec 2026).
      const loanDoc = from?.kind === 'loan' ? byId.get(from.debtId) : undefined;
      const loan = loanDoc ? loanFromDoc(loanDoc.id, loanDoc) : null;
      const lineId = from?.kind === 'incomeLine' ? from.itemId : (loan?.key ?? null);
      const account = from?.kind === 'account' || from?.kind === 'savings' ? from.accountId : (loan?.accountId ?? null);
      out.push({
        ...base,
        id: `debt:${debt.id}:${e.key}`,
        debtId: debt.id,
        name: debt.name,
        planned: amount,
        paid: 0,
        walletId: account ?? (lineId ? input.lineWallet(lineId) : null) ?? debt.accountId ?? null,
        due: e.date,
        funding: lineId ? [{ lineId, amount }] : [],
      });
    }
  }
  return out;
}
