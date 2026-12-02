// Basket links whose stored month disagrees with the month of their date
// (brief 2 Dec 2026, Task 2). Totals now take the month from the date
// (monthBudget.ts's resolveLink), so a transaction dated 30 Aug that was
// linked to September's line now counts in August. This finds them. Pure:
// the Settings tool and scripts/checkStaleBasketLinks.ts both use it.

export interface LinkedRecord {
  id: string;
  kind: 'transaction' | 'transfer';
  date: Date;
  description?: string;
  amount?: number;
  bucketItem?: { bucketId: string; itemId: string; month?: string | null } | null;
}

export interface StaleLink {
  id: string;
  kind: LinkedRecord['kind'];
  date: Date;
  description: string;
  amount: number;
  bucketId: string;
  itemId: string;
  /** The month the link named. */
  storedMonth: string;
  /** The month it counts in now: the month of its date. */
  dateMonth: string;
}

export function staleLinks(records: LinkedRecord[], monthOf: (date: Date) => string): StaleLink[] {
  const out: StaleLink[] = [];
  for (const record of records) {
    const link = record.bucketItem;
    if (!link?.month) continue;
    const dateMonth = monthOf(record.date);
    if (link.month === dateMonth) continue;
    out.push({
      id: record.id,
      kind: record.kind,
      date: record.date,
      description: record.description ?? '',
      amount: record.amount ?? 0,
      bucketId: link.bucketId,
      itemId: link.itemId,
      storedMonth: link.month,
      dateMonth,
    });
  }
  return out.sort((a, b) => b.date.getTime() - a.date.getTime());
}

/** Every stored link month, stale or not: what the Fix removes. */
export function linksWithMonth(records: LinkedRecord[]): LinkedRecord[] {
  return records.filter((record) => Boolean(record.bucketItem?.month));
}
