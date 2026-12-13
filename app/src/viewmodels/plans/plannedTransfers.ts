// Money to move between wallets (money planning brief, revision 4, 5.1 and
// section 2): one move per pair of wallets per month. When an income line
// lands in one wallet and the items it funds are paid from another, the
// money has to move first. A plan only: nothing here records anything.
// Pure; tested in test/plannedTransfers.test.ts.
//
// Rules:
//   - A move is the sum of the planned shares of the items it serves (an
//     item paid from one wallet, funded by money landing in another), less
//     what was paid another way (5.3, moveResolutions). Paid another way
//     leaves the total and adds no charge.
//   - Recorded moves count for the month they are for (`forMonth`, default
//     the month of their date), so the 30 Nov move for December's bills is
//     December's.
//   - The charge is the chosen way's (the pair's setting, else the cheapest
//     known) for what is left to move; charges paid are the fees on the
//     recorded moves. Fees are added on top, so the full amount arrives.
//   - By when: the first share, soonest due, that what was moved or paid
//     another way does not cover yet.
//   - Every line paying for it not yet received: the move waits for money.

import { waysToMove, type FeeWallet, type MoveWay, type WayToMove } from '../walletFees';

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface TransferLine {
  itemId: string;
  name: string;
  /** The wallet it lands in (null: "Choose when it arrives"). */
  walletId: string | null;
  /** Received so far this month. */
  received: number;
}

export interface TransferItem {
  itemId: string;
  name: string;
  fundingLineId: string | null;
  /** The wallet it's paid from (its own, else its basket's default). */
  walletId: string | null;
  amount: number;
  due: Date | null;
}

export interface MoveRecorded {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  date: Date;
  forMonth?: string | null;
  charges?: number | null;
}

export interface MoveResolutionInput {
  fromWalletId: string;
  toWalletId: string;
  month: string;
  amount: number;
  how: string;
  itemIds?: string[] | null;
}

export interface MoveShare {
  itemId: string;
  name: string;
  /** The item's planned share funded by this line. */
  amount: number;
  due: Date | null;
  lineId: string;
  lineName: string;
  savings: boolean;
}

export interface PairMove {
  key: string;
  month: string;
  fromWalletId: string;
  toWalletId: string;
  /** Planned shares less paid another way: the money to move. */
  total: number;
  moved: number;
  resolved: number;
  /** Left to move. */
  toGo: number;
  needBy: Date | null;
  shares: MoveShare[];
  /** Every line paying for it has not arrived yet. */
  waiting: boolean;
  /** Only savings items: not part of "Needs a move". */
  savingsOnly: boolean;
  ways: WayToMove[];
  chosen: WayToMove | null;
  /** The chosen way's charge for what is left (0 when not known). */
  chargeDue: number;
  chargesPaid: number;
}

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** The month a recorded move counts for (section 2). */
export const moveMonth = (t: { date: Date; forMonth?: string | null }) => t.forMonth || monthKey(t.date);

export function movesForMonth(input: {
  month: string;
  lines: TransferLine[];
  /** One entry per item and funding line, with its planned share (`planned`, else `amount`). */
  items: (TransferItem & { planned?: number; savings?: boolean })[];
  recorded: MoveRecorded[];
  resolutions?: MoveResolutionInput[];
  wallet: (id: string) => FeeWallet | null | undefined;
  /** The pair's chosen way, when set. */
  preferFor?: (fromWalletId: string, toWalletId: string) => 'cheapest' | MoveWay;
}): PairMove[] {
  const lineById = new Map(input.lines.map((l) => [l.itemId, l]));
  const pairs = new Map<string, PairMove>();
  for (const item of input.items) {
    const share = item.planned ?? item.amount;
    if (!item.fundingLineId || !(share > 0.004)) continue;
    const line = lineById.get(item.fundingLineId);
    if (!line?.walletId || !item.walletId || line.walletId === item.walletId) continue;
    const key = `${line.walletId}>${item.walletId}`;
    const p =
      pairs.get(key) ??
      ({ key, month: input.month, fromWalletId: line.walletId, toWalletId: item.walletId, total: 0, moved: 0, resolved: 0, toGo: 0, needBy: null, shares: [], waiting: true, savingsOnly: true, ways: [], chosen: null, chargeDue: 0, chargesPaid: 0 } satisfies PairMove);
    p.total = r2(p.total + share);
    p.shares.push({ itemId: item.itemId, name: item.name, amount: share, due: item.due, lineId: line.itemId, lineName: line.name, savings: Boolean(item.savings) });
    if (line.received > 0.004) p.waiting = false;
    if (!item.savings) p.savingsOnly = false;
    if (item.due && (!p.needBy || item.due < p.needBy)) p.needBy = item.due;
    pairs.set(key, p);
  }
  for (const r of input.resolutions ?? []) {
    const p = r.month === input.month ? pairs.get(`${r.fromWalletId}>${r.toWalletId}`) : undefined;
    if (p) p.resolved = r2(p.resolved + r.amount);
  }
  for (const t of input.recorded) {
    const p = moveMonth(t) === input.month ? pairs.get(`${t.fromAccountId}>${t.toAccountId}`) : undefined;
    if (!p) continue;
    p.moved = r2(p.moved + t.amount);
    p.chargesPaid = r2(p.chargesPaid + (t.charges ?? 0));
  }
  return [...pairs.values()]
    .map((p) => {
      const total = r2(Math.max(0, p.total - p.resolved));
      const toGo = r2(Math.max(0, total - p.moved));
      // By when: the first share, by due date, that what was moved or paid another way does not cover yet.
      const resolvedIds = new Set((input.resolutions ?? []).filter((r) => r.month === input.month && `${r.fromWalletId}>${r.toWalletId}` === p.key).flatMap((r) => r.itemIds ?? []));
      let cover = p.moved + (resolvedIds.size ? 0 : p.resolved);
      let needBy: Date | null = null;
      for (const sh of [...p.shares].filter((x) => !resolvedIds.has(x.itemId)).sort((a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity))) {
        if (cover >= sh.amount - 0.004) {
          cover = r2(cover - sh.amount);
          continue;
        }
        needBy = sh.due;
        break;
      }
      const { ways, chosen } = toGo > 0 ? waysToMove(input.wallet(p.fromWalletId), input.wallet(p.toWalletId), toGo, input.preferFor?.(p.fromWalletId, p.toWalletId) ?? 'cheapest') : { ways: [], chosen: null };
      return { ...p, total, toGo, needBy: toGo > 0 ? needBy : null, ways, chosen, chargeDue: chosen?.known ? chosen.fee : 0 };
    })
    .sort((a, b) => (a.needBy?.getTime() ?? Infinity) - (b.needBy?.getTime() ?? Infinity) || b.toGo - a.toGo);
}
