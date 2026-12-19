'use client';

// A basket (B4, Items and Activity, the view in ?view=activity) and one of
// its items (B5, with Change date through B10 and Pay now), for the month
// in ?month= (else this one). Money planning brief, revision 4, 5.4.

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useMoneyMonth } from '@/src/shared/hooks/useMoneyMonth';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { movePayment } from '@/src/shared/firestore/movePayment';
import type { MoveScope } from '@/src/shared/budget/movePayment';
import { basketDetail, basketMode, basketOverview, itemDetail, notPlannedText } from '@/src/viewmodels/basketDetail';
import type { FlowType } from '@/src/shared/budget/flow';
import { usePlanActions } from './usePlanActions';
import { basketSummaryFor } from './basketSummary';
import { monthOf } from '@/src/viewmodels/planning';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';

export type BasketView = 'items' | 'activity';

function useMonthParam() {
  const params = useSearchParams();
  const raw = params.get('month') ?? '';
  return { month: /^\d{4}-\d{2}$/.test(raw) ? raw : monthOf(new Date()), params };
}

function useBalances(accounts: { id: string; currentBalance?: number; lockedAmount?: number | null }[]) {
  return useMemo(() => {
    const byId = new Map(accounts.map((a) => [a.id, (a.currentBalance ?? 0) - (a.lockedAmount ?? 0)]));
    return (id: string) => byId.get(id) ?? null;
  }, [accounts]);
}

export function useBasketPage(basketId: string) {
  const router = useRouter();
  const { month, params } = useMonthParam();
  const view: BasketView = params.get('view') === 'activity' ? 'activity' : 'items';
  const live = useMoneyMonth(month);
  const balance = useBalances(live.accounts);
  const detail = useMemo(() => basketDetail({ input: live.input, month: live.month, fmt: formatMoney, walletName: live.walletName }, basketId, balance), [live.input, live.month, live.walletName, basketId, balance]);
  // The basket itself, whatever the month (brief 19 Dec 2026): never a blank
  // page. Every figure on it comes from basketSummaryFor (basket edit, Task 1).
  const overview = useMemo(() => {
    const basket = live.buckets.find((b) => b.id === basketId);
    if (!basket) return null;
    const summary = basketSummaryFor({ basket, month, ctx: live.ctx, budget: live.budget, storedItems: live.itemsByBucket[basketId] ?? [], incomeLines: live.incomeLines });
    const fundingName = basket.fundingLineId ? (live.input.incomeLines.find((l) => l.id === basket.fundingLineId)?.name ?? null) : null;
    const detailText = new Map((detail?.items ?? []).map((r) => [r.key, typeof r.detail === 'string' ? r.detail : '']));
    return basketOverview({ basket, month, summary, fundingName, detailText, fmt: formatMoney });
  }, [live.buckets, live.input, live.budget, live.itemsByBucket, live.incomeLines, live.ctx, basketId, month, detail]);
  function setView(next: BasketView) {
    const q = new URLSearchParams(window.location.search);
    if (next === 'activity') q.set('view', 'activity');
    else q.delete('view');
    const s = q.toString();
    router.replace(`${window.location.pathname}${s ? `?${s}` : ''}`, { scroll: false });
  }
  // The month switcher under the heading (basket edit, Task 4.1).
  function setMonth(next: string) {
    const q = new URLSearchParams(window.location.search);
    q.set('month', next);
    router.replace(`${window.location.pathname}?${q.toString()}`, { scroll: false });
  }
  const plan = usePlanActions(basketId, month, live);
  const basket = live.buckets.find((b) => b.id === basketId) ?? null;
  return {
    month,
    setMonth,
    detail,
    overview,
    plan,
    basket: basket ? { name: basket.name, type: (basket.type ?? 'Expense') as FlowType, archived: Boolean(basket.archived), managed: Boolean(basket.managed) } : null,
    loading: live.loading,
    view,
    setView,
    addHref: `/budget/item/new?basket=${encodeURIComponent(basketId)}`,
  };
}

const prevMonth = (m: string) => {
  const [y, n] = m.split('-').map(Number);
  const d = new Date(y, n - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export function useItemPage(basketId: string, itemId: string) {
  const { month } = useMonthParam();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const live = useMoneyMonth(month);
  const last = useMonthBudget(prevMonth(month));
  const balance = useBalances(live.accounts);
  const lastMonth = useMemo(() => {
    const line = last.budget.items.find((i) => i.itemId === itemId && i.bucketId === basketId);
    if (!line || !(line.actual > 0)) return null;
    let date: Date | null = null;
    let walletId: string | null = null;
    for (const id of line.transactionIds) {
      const t = last.transactionsById.get(id);
      const d = t?.date?.toDate();
      if (t && d && (!date || d > date)) {
        date = d;
        walletId = t.accountId ?? null;
      }
    }
    return date ? { amount: line.actual, date, walletId } : null;
  }, [last.budget.items, last.transactionsById, basketId, itemId]);
  const detail = useMemo(() => itemDetail({ input: live.input, month: live.month, fmt: formatMoney, walletName: live.walletName }, basketId, itemId, balance, lastMonth), [live.input, live.month, live.walletName, basketId, itemId, balance, lastMonth]);

  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const payment = detail?.due ? { name: detail.title, month, due: detail.due, recurring: detail.recurring, amount: 0 } : null;

  async function move(to: Date, scope: MoveScope) {
    if (!uid || !payment || busy) return;
    setBusy(true);
    setError(null);
    try {
      await movePayment(uid, basketId, itemId, payment, to, scope);
      setChanging(false);
      showToast(`${payment.name} moved`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not move this payment.');
    } finally {
      setBusy(false);
    }
  }

  // The item in the month in view, from the basket's month summary (basket
  // edit, Task 1): active or not, its plan and what was recorded. Not
  // planned (not started, retired, another month's): it still opens, with
  // its last plan, Plan for <Month>, Restore when retired, and a way to
  // record against it, which counts as unplanned in its basket.
  const panel = useMemo(() => {
    const basket = live.buckets.find((b) => b.id === basketId);
    if (!basket) return null;
    const summary = basketSummaryFor({ basket, month, ctx: live.ctx, budget: live.budget, storedItems: live.itemsByBucket[basketId] ?? [], incomeLines: live.incomeLines });
    const s = summary.items.find((i) => i.itemId === itemId);
    if (!s) return null;
    const type = (basket.type ?? 'Expense') as FlowType;
    return {
      title: s.name,
      basketId,
      basketName: basket.name,
      type,
      active: s.active,
      planned: s.planned,
      actual: s.actual,
      lastPlan: s.lastPlan,
      retired: s.retired,
      /** "Not planned for December." (income: "Not expected in December."), or null when active. */
      notPlanned: s.active ? null : `${s.retired ? `Retired. ${notPlannedText(type, month, false)}` : notPlannedText(type, month, false)}.`,
    };
  }, [live.buckets, live.ctx, live.budget, live.itemsByBucket, live.incomeLines, basketId, itemId, month]);
  const plan = usePlanActions(basketId, month, live);

  const payHref = detail && !detail.paid ? `/add-transaction?bucketItem=${encodeURIComponent(`${basketId}:${itemId}:${month}`)}&amount=${Math.round(detail.left * 100) / 100}` : null;
  // Archived: no item actions; an archived Income basket's item lives on its line.
  const mode = basketMode(live.buckets.find((b) => b.id === basketId));
  return { month, mode, detail, panel, plan, target: plan.target(itemId), loading: live.loading, payHref, payment, changing, openChange: () => (setError(null), setChanging(true)), closeChange: () => setChanging(false), move, busy, error };
}
