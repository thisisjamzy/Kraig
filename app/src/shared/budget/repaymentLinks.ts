// A dated repayment recorded from the debt's Repay form used to leave its
// budget line (the Debt repayments basket's item) unlinked, so the month
// counted it twice: the line still to pay and the repayment paid (owner, 20
// Dec 2026). New ones are linked when saved (logic/debtRepay); this reads
// the old ones as linked, with no writes. Pure; tested in
// test/repaymentLinks.test.ts.
//
// A recorded scheduled repayment keeps the amount paid (recordRepayment
// sets it), so its expense is the unlinked repayment of that debt for that
// amount. A line something is already linked to is left alone.

import { REPAYMENTS_BASKET as REPAYMENTS_BASKET_ID } from '@/src/viewmodels/moneyMonth';
import type { BucketItemLink, FirestoreDebt, FirestoreTransaction } from '@/src/shared/firestore/types';

type Tx = Pick<FirestoreTransaction, 'id' | 'type' | 'amount' | 'isDebtRepayment' | 'linkedDebtId' | 'bucketItem'>;
type Debt = Pick<FirestoreDebt, 'id' | 'paymentPlan'>;

/** Transaction id to the budget line it paid. */
export function scheduledLineLinks(transactions: Tx[], debts: Debt[], linkedItemIds: Set<string> = new Set()): Map<string, BucketItemLink> {
  const out = new Map<string, BucketItemLink>();
  const taken = new Set(linkedItemIds);
  for (const t of transactions) if (t.bucketItem) taken.add(t.bucketItem.itemId);
  for (const debt of debts) {
    for (const s of debt.paymentPlan?.scheduled ?? []) {
      if (!s.repaymentId || !s.itemId || taken.has(s.itemId) || s.amount == null) continue;
      const t = transactions.find(
        (x) => !out.has(x.id) && !x.bucketItem && x.type === 'Expense' && x.isDebtRepayment && x.linkedDebtId === debt.id && Math.abs(x.amount - s.amount!) < 0.005
      );
      if (!t) continue;
      out.set(t.id, { bucketId: REPAYMENTS_BASKET_ID, itemId: s.itemId });
      taken.add(s.itemId);
    }
  }
  return out;
}

/** The transactions with those links filled in. */
export function withScheduledLineLinks<T extends Tx>(transactions: T[], debts: Debt[], linkedItemIds?: Set<string>): T[] {
  const links = scheduledLineLinks(transactions, debts, linkedItemIds);
  if (!links.size) return transactions;
  return transactions.map((t) => (links.has(t.id) ? { ...t, bucketItem: links.get(t.id)! } : t));
}

/** A debt with nothing left to pay: paid off, forgiven or cancelled. */
export function debtIsClosed(debt: Pick<FirestoreDebt, 'status' | 'currentBalance' | 'paidOffAt'>): boolean {
  return debt.status === 'forgiven' || debt.status === 'cancelled' || Boolean(debt.paidOffAt) || ((debt.status ?? 'active') === 'active' && debt.currentBalance <= 0.005);
}

type Line = { id: string; debtId?: string | null; completed?: boolean | null; payments?: unknown[] | null };

/**
 * The Debt repayments lines still worth showing: a line nothing was paid
 * against, for a debt that is paid off, settled, archived or deleted, is
 * no longer a payment to make (owner, 20 Dec 2026: a repaid debt still
 * showed upcoming payments). Paid lines stay, as real spending. With
 * `debtsReady` false (still loading) nothing is dropped.
 */
export function withoutClosedDebtLines<T extends Line>(
  itemsByBucket: Record<string, T[]>,
  debts: Pick<FirestoreDebt, 'id' | 'status' | 'currentBalance' | 'paidOffAt'>[],
  paidItemIds: Set<string>,
  debtsReady: boolean
): Record<string, T[]> {
  const lines = itemsByBucket[REPAYMENTS_BASKET_ID];
  if (!debtsReady || !lines?.length) return itemsByBucket;
  const byId = new Map(debts.map((d) => [d.id, d]));
  const keep = lines.filter((item) => {
    if (!item.debtId || item.completed || item.payments?.length || paidItemIds.has(item.id)) return true;
    const debt = byId.get(item.debtId);
    return Boolean(debt) && !debtIsClosed(debt!);
  });
  return keep.length === lines.length ? itemsByBucket : { ...itemsByBucket, [REPAYMENTS_BASKET_ID]: keep };
}
