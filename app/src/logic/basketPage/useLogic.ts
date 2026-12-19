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
import { basketDetail, basketOverview, itemDetail } from '@/src/viewmodels/basketDetail';
import { isRetiredBy, planFor } from '@/src/shared/budget/itemLife';
import { itemCurrencyOf, toDisplay } from '@/src/shared/firestore/currency';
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
  // The basket itself, whatever the month (brief 19 Dec 2026): never a blank page.
  const overview = useMemo(() => {
    const basket = live.buckets.find((b) => b.id === basketId);
    if (!basket) return null;
    const inMonth = new Set(live.input.items.filter((i) => i.basketId === basketId).map((i) => i.id));
    const lineList = live.budget.items.filter((i) => i.bucketId === basketId);
    const offPlan = live.budget.offPlanByBasket[basketId] ?? { amount: 0, count: 0 };
    const otherItems = (live.itemsByBucket[basketId] ?? [])
      .filter((item) => !inMonth.has(item.id))
      // Active items first, then the retired, each by name.
      .sort((a, b) => Number(isRetiredBy(a, month)) - Number(isRetiredBy(b, month)) || a.name.localeCompare(b.name))
      .map((item) => ({
        id: item.id,
        name: item.name,
        amount: toDisplay(live.ctx, planFor(item, month).amount, itemCurrencyOf(item, basket, live.ctx.base)),
        retired: isRetiredBy(item, month),
      }));
    const fundingName = basket.fundingLineId ? (live.input.incomeLines.find((l) => l.id === basket.fundingLineId)?.name ?? null) : null;
    return basketOverview({
      basket,
      month,
      lines: {
        planned: lineList.reduce((s, i) => s + i.planned, 0),
        actual: lineList.reduce((s, i) => s + i.actual, 0),
        count: lineList.reduce((s, i) => s + i.transactionIds.length + i.transferIds.length, 0),
      },
      offPlan,
      otherItems,
      fundingName,
      fmt: formatMoney,
    });
  }, [live.buckets, live.input, live.budget, live.itemsByBucket, live.ctx, basketId, month]);
  function setView(next: BasketView) {
    const q = new URLSearchParams(window.location.search);
    if (next === 'activity') q.set('view', 'activity');
    else q.delete('view');
    const s = q.toString();
    router.replace(`${window.location.pathname}${s ? `?${s}` : ''}`, { scroll: false });
  }
  return { month, detail, overview, loading: live.loading, view, setView, addHref: `/budget/item/new?basket=${encodeURIComponent(basketId)}` };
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

  // Not planned in this month (not started, retired, another month's): the
  // item still opens, with its usual plan and a way to record against it,
  // which counts as unplanned spending in its basket (brief 19 Dec 2026).
  const offMonth = useMemo(() => {
    if (detail) return null;
    const basket = live.buckets.find((b) => b.id === basketId);
    const item = live.itemsByBucket[basketId]?.find((x) => x.id === itemId);
    if (!basket || !item) return null;
    const [y, m] = month.split('-').map(Number);
    const monthName = new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long' });
    return {
      title: item.name,
      basketId,
      basketName: basket.name,
      amount: toDisplay(live.ctx, planFor(item, month).amount, itemCurrencyOf(item, basket, live.ctx.base)),
      line: isRetiredBy(item, month) ? `Retired. Not planned for ${monthName}.` : `Not planned for ${monthName}.`,
      recordHref: `/add-transaction?bucketItem=${encodeURIComponent(`${basketId}:${itemId}:${month}`)}`,
    };
  }, [detail, live.buckets, live.itemsByBucket, live.ctx, basketId, itemId, month]);

  const payHref = detail && !detail.paid ? `/add-transaction?bucketItem=${encodeURIComponent(`${basketId}:${itemId}:${month}`)}&amount=${Math.round(detail.left * 100) / 100}` : null;
  return { month, detail, offMonth, loading: live.loading, payHref, payment, changing, openChange: () => (setError(null), setChanging(true)), closeChange: () => setChanging(false), move, busy, error };
}
