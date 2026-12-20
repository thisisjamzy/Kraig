'use client';

// The Budget pages (money planning brief, revision 4, section 2): the
// Overview and the four area pages share the month, kept in the URL
// (?month=yyyy-mm, replaced in place) so going to an area page and back
// keeps it. ?all=1 shows an area's full list (the overflow rule's See all).

import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMoneyMonth } from '@/src/shared/hooks/useMoneyMonth';
import { useMonthUnaccounted } from '@/src/shared/hooks/useMonthUnaccounted';
import { useGoalOffers } from '@/src/logic/goal/useLogic';
import { useDismissedCard } from '@/src/shared/hooks/useDismissedCard';
import { areaPage, movesBanner, overviewPage, type BudgetArea, type BudgetPageView } from '@/src/viewmodels/budgetPages';
import { monthOf } from '@/src/viewmodels/planning';
import { formatMoney } from '@/src/widgets/Money/Money';

export function useLogic(area: BudgetArea | 'overview') {
  const params = useSearchParams();
  const fromUrl = params.get('month');
  const [month, setMonthState] = useState(() => (fromUrl && /^\d{4}-\d{2}$/.test(fromUrl) ? fromUrl : monthOf(new Date())));
  // Which list is shown alone in full: '1' an area's own, or one of its other lists.
  const all = params.get('all');
  const live = useMoneyMonth(month);
  // Only the Overview (and web Budget) reports it.
  const { unaccounted } = useMonthUnaccounted(month);
  const { offers } = useGoalOffers();
  const offerNames = useMemo(() => offers.map((o) => o.name), [offers]);

  const setMonth = useCallback((next: string) => {
    setMonthState(next);
    const q = new URLSearchParams(window.location.search);
    q.set('month', next);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q.toString()}`);
  }, []);

  const page: BudgetPageView = useMemo(() => {
    const ctx = { input: live.input, month: live.month, fmt: formatMoney, walletName: live.walletName, unaccounted };
    return area === 'overview' ? overviewPage(ctx) : areaPage(area, ctx, live.walletType, Boolean(all), offerNames);
  }, [area, all, live.input, live.month, live.walletName, live.walletType, offerNames, unaccounted]);

  // Hidden for the month with one tap, on every device (with Undo); the
  // Transfers page always has the full list.
  const bannerView = useMemo(() => movesBanner({ input: live.input, month: live.month, fmt: formatMoney, walletName: live.walletName }), [live.input, live.month, live.walletName]);
  const card = useDismissedCard('budgetTransfers', bannerView ? { key: `transfers:${month}` } : null);
  const banner = bannerView && !card.hidden ? { ...bannerView, onHide: () => card.dismiss('Transfers hidden for this month') } : null;

  /** A Budget link that keeps the month. */
  const withMonth = useCallback((href: string) => (href.startsWith('/budget') ? `${href}${href.includes('?') ? '&' : '?'}month=${month}` : href), [month]);

  return { month, setMonth, live, unaccounted, offerNames, page, banner, all, withMonth, loading: live.loading };
}
