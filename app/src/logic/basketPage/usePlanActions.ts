'use client';

// An item's plan actions on a basket's page and its item panel (brief 19
// Dec 2026, basket edit, Tasks 3.2 to 3.5): Change amount, Plan for
// <Month>, Restore, Move to another basket, and where Edit and Record go.
// An income item whose plan lives on an income line (planLineOf) is
// planned on the line; every other item on its basket item (planPatch).
// The month budget listens to both, so the row and the month note update
// as soon as the write lands.

import { useState } from 'react';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import type { useMoneyMonth } from '@/src/shared/hooks/useMoneyMonth';
import { planItem } from '@/src/shared/firestore/bucketBudget';
import { archiveIncomeLine, restoreIncomeLine, setIncomeLinePlan, incomeLineView } from '@/src/shared/firestore/incomeLines';
import { moveBucketItem } from '@/src/shared/firestore/flowMigration';
import { planPatch, type PlanScope } from '@/src/shared/budget/planPatch';
import { isRetiredBy, planFor } from '@/src/shared/budget/itemLife';
import { amountFrom, expectedIn } from '@/src/viewmodels/incomeLines';
import { planLineOf } from './basketSummary';
import { showToast } from '@/src/widgets/Toast/Toast';

/** The month's data it reads: the phone page's useMoneyMonth or the web page's useMonthBudget. */
type Live = Pick<ReturnType<typeof useMoneyMonth>, 'buckets' | 'itemsByBucket' | 'incomeLines'>;

const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (month: string) => MONTH_LONG[Number(month.slice(5, 7)) - 1] ?? month;

export type PlanMode = 'plan' | 'change';

/** What a plan sheet needs for one item, in the item's own money. */
export interface PlanTarget {
  itemId: string;
  name: string;
  /** Planned on an income line, not on a basket item. */
  onLine: boolean;
  retired: boolean;
  /** The amount field's start value and label for each scope. */
  prefill: Record<PlanScope, number>;
  label: Record<PlanScope, string>;
  /** Day of the month it falls due; null for income lines (their date is the line's). */
  dueDay: number | null;
  showDue: boolean;
  editHref: string;
  recordHref: string;
  recordLabel: string;
  /** A basket item can move to another basket of its kind; an income line can't. */
  canMove: boolean;
}

export function usePlanActions(basketId: string, month: string, live: Live) {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const basket = live.buckets.find((b) => b.id === basketId) ?? null;
  const income = basket?.type === 'Income';
  const [sheet, setSheet] = useState<{ mode: PlanMode; itemId: string } | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stored = live.itemsByBucket[basketId] ?? [];

  function target(itemId: string): PlanTarget | null {
    if (!basket) return null;
    const item = stored.find((i) => i.id === itemId) ?? null;
    const line = planLineOf(basket, itemId, live.incomeLines, Boolean(item));
    const month2 = monthName(month);
    const recordLabel = income ? 'Record income' : basket.type === 'Savings' ? 'Record saving' : basket.type === 'Transfer' ? 'Record transfer' : 'Record a payment';
    if (line) {
      const view = incomeLineView(line.id, line);
      const trickle = view.mode === 'trickle' && Boolean(view.trickleAmount);
      return {
        itemId,
        name: line.name,
        onLine: true,
        retired: Boolean(line.archived),
        prefill: { month: expectedIn(view, month), future: amountFrom(view, month) },
        label: { month: `Amount for ${month2}`, future: trickle ? `Amount a ${view.trickleEvery === 'week' ? 'week' : 'day'}` : 'Amount each month' },
        dueDay: null,
        showDue: false,
        editHref: `/budget/income/${encodeURIComponent(line.id)}`,
        recordHref: `/add-transaction?incomeLine=${encodeURIComponent(line.id)}&forMonth=${month}`,
        recordLabel,
        canMove: false,
      };
    }
    if (!item) return null;
    const plan = planFor(item, month);
    return {
      itemId,
      name: item.name,
      onLine: false,
      retired: isRetiredBy(item, month),
      prefill: { month: plan.amount, future: plan.amount },
      label: { month: `Amount for ${month2}`, future: 'Amount' },
      dueDay: plan.dueDay,
      showDue: !income,
      editHref: `/edit-basket-item/${encodeURIComponent(basketId)}/${encodeURIComponent(itemId)}?month=${month}`,
      recordHref: `/add-transaction?bucketItem=${encodeURIComponent(`${basketId}:${itemId}:${month}`)}`,
      recordLabel,
      canMove: !basket.managed,
    };
  }

  async function run(work: () => Promise<void>, done: string) {
    if (!uid || busy) return false;
    setBusy(true);
    setError(null);
    try {
      await work();
      showToast(done);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Saves the open sheet: amount in the item's own money, due day, and Just <Month> or From <Month> onwards. */
  async function save(amount: number, dueDay: number | null, scope: PlanScope) {
    const open = sheet;
    const t = open ? target(open.itemId) : null;
    if (!open || !t || !uid || !basket) return;
    const when = scope === 'month' ? `for ${monthName(month)}` : `from ${monthName(month)}`;
    const ok = await run(async () => {
      if (t.onLine) {
        await setIncomeLinePlan(uid, t.itemId, month, amount, scope);
        return;
      }
      const item = stored.find((i) => i.id === t.itemId)!;
      await planItem(uid, basketId, t.itemId, planPatch(item, month, { amount, dueDay }, scope, basket));
    }, `${t.name} planned ${when}`);
    if (ok) setSheet(null);
  }

  /** Retire an income item planned on its line: the line is archived, its receipts stay. */
  async function retireLine(itemId: string) {
    const t = target(itemId);
    if (!t || !t.onLine || !uid) return;
    await run(() => archiveIncomeLine(uid, itemId), `${t.name} retired. Restore it from its page.`);
  }

  async function restore(itemId: string) {
    const t = target(itemId);
    if (!t || !uid) return;
    if (t.onLine) await run(() => restoreIncomeLine(uid, itemId), `${t.name} restored`);
  }

  /** Baskets of the same kind it can move to. */
  const moveTargets = live.buckets
    .filter((b) => b.id !== basketId && !b.archived && !b.managed && (b.type ?? 'Expense') === (basket?.type ?? 'Expense'))
    .map((b) => ({ value: b.id, label: b.name }))
    .sort((a, b) => a.label.localeCompare(b.label));


  async function moveTo(toBasketId: string) {
    const itemId = moving;
    const t = itemId ? target(itemId) : null;
    if (!itemId || !t || !uid) return;
    const to = live.buckets.find((b) => b.id === toBasketId);
    const ok = await run(() => moveBucketItem(uid, itemId, basketId, toBasketId), `${t.name} moved to ${to?.name ?? 'the basket'}`);
    if (ok) setMoving(null);
  }

  return {
    target,
    sheet,
    sheetTarget: sheet ? target(sheet.itemId) : null,
    openPlan: (itemId: string) => (setError(null), setSheet({ mode: 'plan', itemId })),
    openChange: (itemId: string) => (setError(null), setSheet({ mode: 'change', itemId })),
    closeSheet: () => !busy && setSheet(null),
    save,
    restore,
    retireLine,
    moving,
    movingTarget: moving ? target(moving) : null,
    moveTargets,
    openMove: (itemId: string) => (setError(null), setMoving(itemId)),
    closeMove: () => !busy && setMoving(null),
    moveTo,
    busy,
    error,
  };
}
