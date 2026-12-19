// The month summary note at the top of a basket's page (brief 19 Dec
// 2026, Task 2.4). Pure. A basket is always shown; this one line says what
// the month in view holds for it, and links to that month's transactions
// for the basket.

import type { FlowType } from '@/src/shared/budget/flow';

export interface BasketMonthNote {
  text: string;
  /** Not planned, but money was recorded: shown on status/warning/bg. */
  tone: 'neutral' | 'warning';
  href: string;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const NOUN: Record<FlowType, [string, string]> = {
  Expense: ['expense', 'expenses'],
  Income: ['income', 'incomes'],
  Savings: ['saving', 'savings'],
  Transfer: ['move', 'moves'],
};

export function basketMonthNote(input: {
  basketId: string;
  month: string; // yyyy-MM
  type: FlowType;
  /** Planned for the basket this month (0: nothing planned). */
  planned: number;
  /** Recorded against its planned lines this month. */
  actual: number;
  /** How many records count against its planned lines. */
  plannedCount: number;
  /** Recorded against its items with no line this month: unplanned. */
  offPlan: { amount: number; count: number };
  fmt: (amount: number) => string;
}): BasketMonthNote {
  const { basketId, month, type, planned, actual, plannedCount, offPlan, fmt } = input;
  const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month;
  const href = `/transactions?month=${month}&bucket=${encodeURIComponent(basketId)}`;
  const count = plannedCount + offPlan.count;
  const [one, many] = NOUN[type];
  // An income basket receives money against what was expected (brief 19 Dec 2026, basket edit, Task 4.2).
  const income = type === 'Income';
  const did = income ? 'received' : 'recorded';
  const plannedWord = income ? 'expected' : 'planned';
  const recorded = `${count} ${count === 1 ? one : many} ${did}`;
  const unplanned = offPlan.amount > 0.004 ? ` (${fmt(offPlan.amount)} ${income ? 'not expected' : 'unplanned'})` : '';
  if (planned > 0.004) {
    if (count > 0) return { text: `${name}: ${recorded}, ${fmt(actual)} of ${fmt(planned)} ${plannedWord}${unplanned}.`, tone: 'neutral', href };
    return { text: `${name}: ${fmt(planned)} ${plannedWord}, nothing ${did} yet.`, tone: 'neutral', href };
  }
  if (count > 0) return { text: `${name}: not ${plannedWord}, ${recorded}${unplanned}.`, tone: 'warning', href };
  return { text: `${name}: nothing ${plannedWord} or ${did} for this basket.`, tone: 'neutral', href };
}
