// Which income paid for a spend (brief "income links", 7 Dec 2026, 4.2).
// Pure; tested in test/incomeLinks.test.ts.
//
// A planned payment takes its item's link for the month of its date
// (funding.ts's fundingFor); for a split item, the line with the most of
// its linked amount still unspent. Unplanned spending (no item, or over
// the item's plan) is suggested by suggestFunding:
//   1. a line received into that wallet this month that still has money
//      not yet planned (the most of it first);
//   2. otherwise the most recent line received into that wallet;
//   3. otherwise none.
// The user can always change it, or choose "Not from a planned income".

import type { FundingShare } from '@/src/shared/budget/funding';

export interface SuggestLine {
  lineId: string;
  name: string;
  /** Money received into each wallet, with when it last arrived. */
  receipts: { walletId: string; amount: number; date: Date }[];
  /** Planned from it this month (the funding view's assigned). */
  planned: number;
}

export interface Suggestion {
  lineId: string;
  /** Why: it still has money not yet planned, or it is the latest into the wallet. */
  why: 'unplanned_money' | 'most_recent';
}

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * `spent`: per line, the unplanned spending already put on it this month
 * (so a second phone repair does not count the same spare money twice).
 */
export function suggestFunding(walletId: string | null, date: Date, lines: SuggestLine[], spent: Map<string, number> | Record<string, number> = {}): Suggestion | null {
  if (!walletId) return null;
  const spentOn = (id: string) => (spent instanceof Map ? spent.get(id) : spent[id]) ?? 0;
  const month = monthKey(date);
  const intoWallet = lines
    .map((l) => {
      const here = l.receipts.filter((r) => r.walletId === walletId && r.date.getTime() <= endOfDay(date).getTime());
      const thisMonth = here.filter((r) => monthKey(r.date) === month);
      const received = thisMonth.reduce((s, r) => s + r.amount, 0);
      const latest = here.reduce<Date | null>((d, r) => (!d || r.date > d ? r.date : d), null);
      // What it brought in this month, all wallets, less what is planned and already taken.
      const allThisMonth = l.receipts.filter((r) => monthKey(r.date) === month).reduce((s, r) => s + r.amount, 0);
      return { line: l, received, latest, free: r2(Math.min(received, allThisMonth - l.planned - spentOn(l.lineId))) };
    })
    .filter((x) => x.latest);
  const withSpare = intoWallet.filter((x) => x.received > 0.004 && x.free > 0.004).sort((a, b) => b.free - a.free || b.latest!.getTime() - a.latest!.getTime());
  if (withSpare.length) return { lineId: withSpare[0].line.lineId, why: 'unplanned_money' };
  const recent = [...intoWallet].sort((a, b) => b.latest!.getTime() - a.latest!.getTime());
  return recent.length ? { lineId: recent[0].line.lineId, why: 'most_recent' } : null;
}

/** A split item's payment: the line with the most of its linked amount still unspent. */
export function lineForPayment(shares: FundingShare[], spentByLine: Map<string, number> | Record<string, number> = {}): string | null {
  if (!shares.length) return null;
  const spentOn = (id: string) => (spentByLine instanceof Map ? spentByLine.get(id) : spentByLine[id]) ?? 0;
  return [...shares].sort((a, b) => b.amount - spentOn(b.lineId) - (a.amount - spentOn(a.lineId)))[0].lineId;
}

/**
 * The one line under the field: what the spend takes from.
 *   "Takes 30,000 from Salary's money not yet planned."
 *   "Takes 30,000 from Salary's money for Rent."
 * `free` is the line's money not yet planned (and not yet taken); `uses`
 * its planned uses with what is still unspent on each, biggest first.
 */
export function takesFromText(amount: number, lineName: string, free: number, uses: { name: string; unspent: number }[], fmt: (n: number) => string): string {
  if (free + 0.004 >= amount || !uses.length) return `Takes ${fmt(amount)} from ${lineName}'s money not yet planned.`;
  const use = [...uses].filter((u) => u.unspent > 0.004).sort((a, b) => b.unspent - a.unspent)[0];
  return use ? `Takes ${fmt(amount)} from ${lineName}'s money for ${use.name}.` : `Takes ${fmt(amount)} from ${lineName}'s money.`;
}

function endOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}
