// A loan that was planned, after it came in (owner, 20 Dec 2026): what it
// was planned to pay for against what has been paid. Each item the loan
// funds (its share of the item, from the funding links) is compared with
// what was paid on the item; an item the loan only partly funds counts the
// same part of what was paid. What came in beyond the plan is "not planned
// for anything". Pure; tested in test/loanUse.test.ts.

import { BASKET_TONES, type BasketTone } from './plannedDebtPage';

type Format = (n: number) => string;
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface LoanUseItem {
  bucketId: string;
  bucketName: string;
  itemId: string;
  name: string;
  /** The item's whole plan and what was paid on it, this month. */
  planned: number;
  actual: number;
  /** The loan's part of the plan. */
  share: number;
}

export interface LoanUse {
  tiles: { label: string; value: string; sub: string }[];
  planned: number;
  spent: number;
  groups: { bucketId: string; name: string; tone: BasketTone; planned: number; spent: number; items: { key: string; name: string; planned: number; spent: number; line: string; over: boolean }[] }[];
  /** What came in beyond the plan (0 when the plan uses all of it). */
  notPlanned: number;
}

function itemLine(planned: number, spent: number, format: Format): { line: string; over: boolean } {
  if (spent <= 0.005) return { line: 'Not paid yet', over: false };
  if (spent > planned + 0.5) return { line: `${format(spent - planned)} more than planned`, over: true };
  if (spent >= planned - 0.5) return { line: 'Paid as planned', over: false };
  return { line: `${format(spent)} of ${format(planned)} paid`, over: false };
}

export function loanUse(input: { received: number; items: LoanUseItem[] }, format: Format): LoanUse {
  const groups: LoanUse['groups'] = [];
  const byBucket = new Map<string, LoanUse['groups'][number]>();
  for (const i of input.items) {
    if (i.share <= 0.005) continue;
    const part = i.planned > 0.005 ? Math.min(1, i.share / i.planned) : 1;
    const spent = r2(i.actual * part);
    let g = byBucket.get(i.bucketId);
    if (!g) {
      g = { bucketId: i.bucketId, name: i.bucketName, tone: BASKET_TONES[groups.length % BASKET_TONES.length], planned: 0, spent: 0, items: [] };
      byBucket.set(i.bucketId, g);
      groups.push(g);
    }
    g.planned = r2(g.planned + i.share);
    g.spent = r2(g.spent + spent);
    g.items.push({ key: `${i.bucketId}/${i.itemId}`, name: i.name, planned: i.share, spent, ...itemLine(i.share, spent, format) });
  }
  const planned = r2(groups.reduce((s, g) => s + g.planned, 0));
  const spent = r2(groups.reduce((s, g) => s + g.spent, 0));
  // Item by item: an item paid beyond its plan never makes another one look paid.
  const items = groups.flatMap((g) => g.items);
  const left = r2(items.reduce((s, i) => s + Math.max(0, i.planned - i.spent), 0));
  const over = r2(items.reduce((s, i) => s + Math.max(0, i.spent - i.planned), 0));
  const overCount = items.filter((i) => i.over).length;
  const notPlanned = r2(Math.max(0, input.received - planned));
  return {
    tiles: [
      { label: 'Planned', value: format(planned), sub: `of ${format(input.received)} that came in` },
      { label: 'Spent', value: format(spent), sub: planned > 0 ? `${Math.round((spent / planned) * 100)}% of the plan` : 'Nothing planned' },
      left <= 0.005 && over > 0.005
        ? { label: 'Over plan', value: format(over), sub: 'Spent beyond the plan' }
        : { label: 'Left to spend', value: format(left), sub: over > 0.005 ? `${format(over)} over on ${overCount === 1 ? '1 item' : `${overCount} items`}` : left > 0.005 ? 'Still planned' : 'All spent' },
    ],
    planned,
    spent,
    groups,
    notPlanned,
  };
}
