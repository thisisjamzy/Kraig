// Planned transfers between wallets (brief "funding and planned debt",
// Part 2). When an income line lands in one wallet and the items it funds
// are paid from another, the money has to move first. For one month this
// works out each move: from the line's wallet to the item's wallet, how
// much, the fee, and by when. A plan only: nothing here records anything.
// Pure; tested in test/plannedTransfers.test.ts.
//
// Rules:
//   - Each active item in the month with a funding line whose wallet
//     differs from the item's wallet needs what is still to pay on it
//     (planned less already paid) moved from the line's wallet to its own.
//   - Grouped by from wallet, to wallet and funding line, summed; needBy is
//     the earliest due date in the group.
//   - The fee comes from the sending wallet's fee schedule for that amount,
//     added on top, so the full amount reaches the paying wallet.
//   - Transfers already recorded that month between the same two wallets
//     count against it: those linked to the same funding line first, then
//     unlinked ones made after the income arrived. What remains is to do.
//   - Items with no wallet, or funded by a line with no wallet, are skipped
//     and counted, so the page can say why.

import { waysToMove, type FeeWallet, type MoveWay, type WayToMove } from '../walletFees';

export interface TransferLine {
  itemId: string;
  name: string;
  /** The wallet it lands in (null: "Choose when it arrives"). */
  walletId: string | null;
  /** Expected date this month. */
  due: Date | null;
  /** Received so far this month, and when it last arrived. */
  received: number;
  receivedAt: Date | null;
}

export interface TransferItem {
  itemId: string;
  name: string;
  bucketName: string;
  fundingLineId: string | null;
  /** The wallet it's paid from (its own, else its basket's default). */
  walletId: string | null;
  /** Still to pay this month: planned less paid. */
  amount: number;
  due: Date | null;
}

export interface RecordedTransfer {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  date: Date;
  fundingLineId?: string | null;
}

export interface PlannedTransfer {
  key: string;
  fromWalletId: string;
  toWalletId: string;
  /** Still to move, after recorded transfers. */
  amount: number;
  /** What the items need in all. */
  needed: number;
  /** Already moved this month towards it. */
  recorded: number;
  fee: number;
  needBy: Date | null;
  fundingLineId: string;
  lineName: string;
  itemIds: string[];
  itemNames: string[];
  /** The funding income hasn't arrived yet: it shows under "Waiting for income". */
  waiting: boolean;
  expectedDate: Date | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function plannedTransfers(input: {
  lines: TransferLine[];
  items: TransferItem[];
  recorded: RecordedTransfer[];
  /** The fee the sending wallet charges for moving `amount`. */
  feeOf: (fromWalletId: string, amount: number) => number;
}): { transfers: PlannedTransfer[]; skipped: number; skippedItems: string[] } {
  const lineById = new Map(input.lines.map((l) => [l.itemId, l]));
  const groups = new Map<string, PlannedTransfer>();
  const skippedItems: string[] = [];
  for (const item of input.items) {
    if (!item.fundingLineId || item.amount <= 0.004) continue;
    const line = lineById.get(item.fundingLineId);
    if (!line) continue;
    if (!item.walletId || !line.walletId) {
      skippedItems.push(item.name);
      continue;
    }
    if (item.walletId === line.walletId) continue;
    const key = `${line.walletId}>${item.walletId}@${line.itemId}`;
    const g =
      groups.get(key) ??
      ({
        key,
        fromWalletId: line.walletId,
        toWalletId: item.walletId,
        amount: 0,
        needed: 0,
        recorded: 0,
        fee: 0,
        needBy: null,
        fundingLineId: line.itemId,
        lineName: line.name,
        itemIds: [],
        itemNames: [],
        waiting: line.received <= 0.004,
        expectedDate: line.due,
      } satisfies PlannedTransfer);
    g.needed = r2(g.needed + item.amount);
    g.itemIds.push(item.itemId);
    g.itemNames.push(item.name);
    if (item.due && (!g.needBy || item.due < g.needBy)) g.needBy = item.due;
    groups.set(key, g);
  }

  // Recorded transfers: linked to the line first, then unlinked ones after the income arrived.
  const pool = input.recorded.map((t) => ({ ...t, left: t.amount }));
  const all = [...groups.values()];
  for (const pass of ['linked', 'unlinked'] as const) {
    for (const g of all) {
      const line = lineById.get(g.fundingLineId)!;
      for (const t of pool) {
        const still = r2(g.needed - g.recorded);
        if (still <= 0.004) break;
        if (t.left <= 0.004 || t.fromAccountId !== g.fromWalletId || t.toAccountId !== g.toWalletId) continue;
        if (pass === 'linked' && t.fundingLineId !== g.fundingLineId) continue;
        if (pass === 'unlinked' && (t.fundingLineId || (line.receivedAt && t.date < startOfDay(line.receivedAt)))) continue;
        const take = Math.min(t.left, still);
        t.left = r2(t.left - take);
        g.recorded = r2(g.recorded + take);
      }
    }
  }

  const transfers = all
    .map((g) => {
      const amount = r2(Math.max(0, g.needed - g.recorded));
      return { ...g, amount, fee: amount > 0 ? r2(input.feeOf(g.fromWalletId, amount)) : 0 };
    })
    .filter((g) => g.amount > 0.004)
    .sort((a, b) => (a.needBy?.getTime() ?? Infinity) - (b.needBy?.getTime() ?? Infinity) || b.amount - a.amount);
  return { transfers, skipped: skippedItems.length, skippedItems };
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** "For Rent and Electricity, from Salary" */
export function transferPurpose(t: Pick<PlannedTransfer, 'itemNames' | 'lineName'>): string {
  const names = t.itemNames.length <= 2 ? t.itemNames.join(' and ') : `${t.itemNames.slice(0, 2).join(', ')} and ${t.itemNames.length - 2} more`;
  return `For ${names}, from ${t.lineName}`;
}

// ---------------------------------------------------------------------------
// One move per pair of wallets per month (money planning brief, revision 4,
// 5.1 and section 2). Extends the planner above:
//   - A move is the sum of the planned shares of the items it serves (an
//     item paid from one wallet, funded by money landing in another), less
//     what was paid another way (5.3, moveResolutions). Paid another way
//     leaves the total and adds no charge.
//   - Recorded moves count for the month they are for (`forMonth`, default
//     the month of their date), so the 30 Nov move for December's bills is
//     December's.
//   - The charge is the chosen way's (the pair's setting, else the cheapest
//     known) for what is left to move; charges paid are the fees on the
//     recorded moves.
// The per-line `transfers` above stay for Payments until Phase 2's screens.
// ---------------------------------------------------------------------------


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
  lines: Pick<TransferLine, 'itemId' | 'name' | 'walletId' | 'received'>[];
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
