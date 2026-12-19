// The one sum over a basket's month lines (brief 19 Dec 2026, basket edit,
// Task 1): the basket page's month note and item rows
// (viewmodels/basketMonthSummary.ts) and the Baskets list card
// (itemKinds.ts basketMonthView) both add up through here. Pure.

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface TotalLine {
  planned: number;
  /** Planned plus budget moved in, less moved out (Reallocate, Cover). */
  available?: number;
  actual: number;
  transactionIds: string[];
  transferIds: string[];
}

export function lineTotals(lines: TotalLine[]) {
  return {
    planned: r2(lines.reduce((s, l) => s + l.planned, 0)),
    available: r2(lines.reduce((s, l) => s + (l.available ?? l.planned), 0)),
    actual: r2(lines.reduce((s, l) => s + l.actual, 0)),
    count: lines.reduce((s, l) => s + l.transactionIds.length + l.transferIds.length, 0),
  };
}
