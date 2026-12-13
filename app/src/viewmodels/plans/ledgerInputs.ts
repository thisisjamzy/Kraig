// The month budget and its records, shaped for incomeLedger (brief "income
// links", 7 Dec 2026, 6.1). Pure.
//
//   - lines: the month's income lines (expected, date, wallet);
//   - items: the month's outflow lines with their links (monthBudget.ts
//     fills `funding` through fundingFor), in Priorities order;
//   - transactions: income received against a line (the budget's own
//     matching, so an income recorded without picking its line still
//     counts), spending, and transfers (a transfer that settles a Transfer
//     item is that item's spending; any other is a transfer out).

import { isBorrowing } from '@/src/viewmodels/incomeLines';
import type { MonthBudget } from '@/src/shared/budget/monthBudget';
import type { LedgerItem, LedgerLine, LedgerTransaction } from './incomeLedger';

type Tx = {
  id: string;
  date: { toDate(): Date };
  amount: number;
  direction: 'Inflow' | 'Outflow';
  type: string;
  accountId: string;
  description?: string;
  bucketItem?: { itemId: string } | null;
  fundingLineId?: string | null;
  fundingSource?: 'item' | 'suggested' | 'user' | null;
};
type Tr = {
  id: string;
  date: { toDate(): Date };
  amount: number;
  fromAccountId: string;
  toAccountId: string;
  description?: string;
  bucketItem?: { itemId: string } | null;
  fundingLineId?: string | null;
  fundingSource?: 'item' | 'suggested' | 'user' | null;
};

const RANK: Record<string, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3 };

export function ledgerInputs(
  budget: Pick<MonthBudget, 'items'>,
  transactions: Tx[],
  transfers: Tr[],
  toDisplay: (amount: number, accountId: string) => number
): { lines: LedgerLine[]; items: LedgerItem[]; transactions: LedgerTransaction[] } {
  const lines: LedgerLine[] = budget.items
    .filter((i) => i.type === 'Income' && !i.archived)
    .map((i) => ({ lineId: i.itemId, name: i.name, expected: i.planned, expectedDate: i.due, expectedWallet: i.accountId }));
  const outflow = budget.items
    .filter((i) => i.type !== 'Income')
    .sort(
      (a, b) =>
        Number(b.necessity === 'MustHave') - Number(a.necessity === 'MustHave') ||
        (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity) ||
        (RANK[a.priority ?? 'Medium'] ?? 2) - (RANK[b.priority ?? 'Medium'] ?? 2) ||
        a.name.localeCompare(b.name)
    );
  const items: LedgerItem[] = outflow.map((i) => ({ itemId: i.itemId, bucketId: i.bucketId, name: i.name, planned: i.planned, funding: i.funding, due: i.due, walletId: i.accountId }));
  const incomeOf = new Map<string, string>();
  for (const i of budget.items) if (i.type === 'Income') for (const id of i.transactionIds) incomeOf.set(id, i.itemId);

  const out: LedgerTransaction[] = [];
  for (const t of transactions) {
    const amount = toDisplay(t.amount, t.accountId);
    const base = {
      id: t.id,
      date: t.date.toDate(),
      amount,
      accountId: t.accountId,
      description: t.description,
      ...(t.fundingLineId !== undefined ? { fundingLineId: t.fundingLineId } : {}),
      fundingSource: t.fundingSource ?? null,
    };
    if (t.type === 'Income') {
      const lineItem = incomeOf.get(t.id) ?? t.bucketItem?.itemId ?? null;
      // A loan's money with no income line (3.3) is borrowing, not income.
      if (!lineItem && isBorrowing(t)) continue;
      if (t.direction === 'Inflow') out.push({ ...base, kind: 'income', itemId: lineItem });
      continue;
    }
    if (t.direction !== 'Outflow') continue;
    out.push({ ...base, kind: 'spend', itemId: t.bucketItem?.itemId ?? null });
  }
  for (const t of transfers) {
    out.push({
      id: t.id,
      date: t.date.toDate(),
      amount: toDisplay(t.amount, t.fromAccountId),
      accountId: t.fromAccountId,
      toAccountId: t.toAccountId,
      description: t.description,
      ...(t.fundingLineId !== undefined ? { fundingLineId: t.fundingLineId } : {}),
      fundingSource: t.fundingSource ?? null,
      kind: t.bucketItem ? 'spend' : 'transfer_out',
      itemId: t.bucketItem?.itemId ?? null,
    });
  }
  return { lines, items, transactions: out };
}
