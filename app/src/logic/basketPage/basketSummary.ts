// basketMonthSummary from live data (brief 19 Dec 2026, basket edit,
// Task 1). The phone and web basket pages, the item panel and the Baskets
// list all call this, so a basket's month figures come from one place.
//
// An income item whose plan lives on an income line (every income basket
// since the 10 December migration archived them) takes its plan, its
// retired state and its plan changes from the line, as the month budget
// does (incomeLineItems.ts).

import { expectedIn } from '@/src/viewmodels/incomeLines';
import { basketMonthSummary, type BasketMonthSummary } from '@/src/viewmodels/basketMonthSummary';
import { incomeLineView } from '@/src/shared/firestore/incomeLines';
import { isRetiredBy, planFor } from '@/src/shared/budget/itemLife';
import { itemCurrencyOf, toDisplay, type CurrencyContext } from '@/src/shared/firestore/currency';
import type { MonthBudget } from '@/src/shared/budget/monthBudget';
import type { FirestoreBucketLineItem, FirestoreIncomeLine } from '@/src/shared/firestore/types';

export interface SummaryBasket {
  id: string;
  type?: string | null;
  currency?: string | null;
  archived?: boolean | null;
}

/** The income line an item's plan lives on, if any: a line with its id, when its basket is archived or the item is gone. */
export function planLineOf(basket: SummaryBasket, itemId: string, lines: FirestoreIncomeLine[], storedLive: boolean): FirestoreIncomeLine | null {
  if (basket.type !== 'Income') return null;
  const line = lines.find((l) => l.id === itemId);
  if (!line) return null;
  return basket.archived || !storedLive ? line : null;
}

export function basketSummaryFor(input: {
  basket: SummaryBasket;
  month: string;
  ctx: CurrencyContext;
  budget: Pick<MonthBudget, 'items' | 'offPlanByBasket'>;
  storedItems: FirestoreBucketLineItem[];
  incomeLines: FirestoreIncomeLine[];
}): BasketMonthSummary {
  const { basket, month, ctx, budget } = input;
  const lineFor = (id: string) => planLineOf(basket, id, input.incomeLines, true);
  const linePlan = (l: FirestoreIncomeLine) => toDisplay(ctx, expectedIn(incomeLineView(l.id, l), month), l.currency || basket.currency || ctx.base);
  const stored = input.storedItems.map((item) => {
    const line = lineFor(item.id);
    if (line) return { id: item.id, name: line.name || item.name, retired: Boolean(line.archived), lastPlan: linePlan(line) };
    return { id: item.id, name: item.name, retired: isRetiredBy(item, month), lastPlan: toDisplay(ctx, planFor(item, month).amount, itemCurrencyOf(item, basket, ctx.base)) };
  });
  // Income lines that started in this basket but have no stored item left.
  const storedIds = new Set(stored.map((s) => s.id));
  const orphans =
    basket.type === 'Income'
      ? input.incomeLines.filter((l) => l.legacyBucketId === basket.id && !storedIds.has(l.id)).map((l) => ({ id: l.id, name: l.name, retired: Boolean(l.archived), lastPlan: linePlan(l) }))
      : [];
  const off = budget.offPlanByBasket[basket.id];
  return basketMonthSummary({
    lines: budget.items
      .filter((i) => i.bucketId === basket.id)
      .map((i) => ({ itemId: i.itemId, name: i.name, planned: i.planned, actual: i.actual, transactionIds: i.transactionIds, transferIds: i.transferIds })),
    items: [...stored, ...orphans],
    offPlan: { amount: off?.amount ?? 0, count: off?.count ?? 0 },
  });
}
