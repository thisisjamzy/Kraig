// Savings baskets offered as goals (money planning brief, revision 4, 4.1):
// a Savings basket with a target and a deadline is offered once, never
// converted without the owner's yes. Its items' planned amounts become the
// goal's monthly sources (an item funded by an income line: that line; by
// a loan: the loan). Pure.

import type { GoalSource } from '@/src/shared/firestore/types';

export interface OfferBasket {
  id: string;
  name: string;
  type: string;
  archived: boolean;
  targetAmount?: number | null;
  deadline: Date | null;
  defaultPaidFrom?: string | null;
  goalOfferDismissed?: boolean | null;
}

export interface OfferItem {
  id: string;
  name: string;
  amount: number;
  archived?: boolean;
  /** As stored: { lineId, amount } or { debtId, amount }. */
  funding?: ({ lineId?: string; debtId?: string; amount: number | null } | null)[] | null;
}

export interface GoalOffer {
  basketId: string;
  name: string;
  target: number;
  targetDate: Date;
  /** The basket's wallet when it is a savings wallet; else the owner picks one. */
  walletId: string | null;
  sources: GoalSource[];
  /** Items with no income or loan behind them: not carried over as sources. */
  unfunded: string[];
}

export function isOffered(b: OfferBasket): boolean {
  return b.type === 'Savings' && !b.archived && !b.goalOfferDismissed && typeof b.targetAmount === 'number' && b.targetAmount > 0 && Boolean(b.deadline);
}

export function goalOffer(basket: OfferBasket, items: OfferItem[], isSavingsWallet: (id: string) => boolean): GoalOffer {
  const wallet = basket.defaultPaidFrom?.startsWith('account:') ? basket.defaultPaidFrom.slice(8) : null;
  const byLine = new Map<string, number>();
  const byDebt = new Map<string, number>();
  const unfunded: string[] = [];
  for (const it of items.filter((i) => !i.archived && i.amount > 0)) {
    const entries = (it.funding ?? []).filter((e): e is NonNullable<typeof e> => Boolean(e));
    if (!entries.length) {
      unfunded.push(it.name);
      continue;
    }
    const fixed = entries.reduce((s, e) => s + (e.amount ?? 0), 0);
    const open = entries.filter((e) => e.amount == null).length;
    for (const e of entries) {
      const amount = e.amount ?? (open ? Math.max(0, it.amount - fixed) / open : 0);
      if (e.debtId) byDebt.set(e.debtId, (byDebt.get(e.debtId) ?? 0) + amount);
      else if (e.lineId?.startsWith('debt:')) byDebt.set(e.lineId.slice(5), (byDebt.get(e.lineId.slice(5)) ?? 0) + amount);
      else if (e.lineId) byLine.set(e.lineId, (byLine.get(e.lineId) ?? 0) + amount);
    }
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const sources: GoalSource[] = [
    ...[...byLine].map(([incomeLineId, amount]) => ({ type: 'income' as const, incomeLineId, amount: r2(amount), mode: 'fixed' as const })),
    ...[...byDebt].map(([debtId, amount]) => ({ type: 'loan' as const, debtId, amount: r2(amount), mode: 'fixed' as const })),
  ];
  return { basketId: basket.id, name: basket.name, target: basket.targetAmount ?? 0, targetDate: basket.deadline!, walletId: wallet && isSavingsWallet(wallet) ? wallet : null, sources, unfunded };
}
