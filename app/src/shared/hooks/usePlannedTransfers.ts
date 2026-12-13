'use client';

// The month's moves between wallets, live (money planning brief, revision
// 4, 5.1): one per pair of wallets, from the money month (useMoneyMonth),
// so Payments' "Moves to make", the basket page and Budget's Transfers
// page read the same figures.

import { useMemo } from 'react';
import { useMoneyMonth } from '@/src/shared/hooks/useMoneyMonth';
import { walletSolid } from '@/src/viewmodels/wallets';

export function usePlannedTransfers(month: string) {
  const live = useMoneyMonth(month);
  const moves = live.month.transfers.moves;
  const accountColour = useMemo(() => {
    const colours = new Map(live.accounts.map((a) => [a.id, walletSolid(a)]));
    return (id: string) => colours.get(id) ?? null;
  }, [live.accounts]);
  return {
    /** Every move this month, soonest first. */
    moves,
    /** Money has arrived and something is left to move. */
    toMake: moves.filter((m) => m.toGo > 0.004 && !m.waiting),
    /** Left to move, but the income paying for it has not arrived. */
    waiting: moves.filter((m) => m.toGo > 0.004 && m.waiting),
    accountName: live.walletName,
    accountColour,
    loading: live.loading,
  };
}
