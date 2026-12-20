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
