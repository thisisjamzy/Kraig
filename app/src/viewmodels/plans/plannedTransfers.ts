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
