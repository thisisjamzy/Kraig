// Income lines in the month budget (money planning brief, revision 4,
// 3.1): every page built on the month budget (the funding picker, the
// income ledger, planned transfers, Budget on wide screens) reads income
// as the budget's Income items. A line from the incomeLines collection
// with no live Income basket item (a new line from B6, or one whose old
// basket is archived) is added here as an Income item with the same id,
// so funding entries keep resolving and nothing else has to change.
//
// Its receipts (transactions with incomeLineId) move from "unplanned
// income" onto the item; the month's received total does not change.

import { itemMonthKey, type ItemMonth, type MonthBudget } from './monthBudget';
import { expectedIn, type IncomeLineView } from '@/src/viewmodels/incomeLines';
import type { Frequency } from '@/src/shared/firestore/types';

export interface LineReceipt {
  lineId: string;
  transactionId: string;
  /** Display currency. */
  amount: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const FREQUENCIES: Frequency[] = ['Once', 'Daily', 'Weekly', 'Monthly', 'Quarterly', 'Yearly'];

/** The line's day in `month` (a monthly line), or its own date when it falls in the month. */
function dueIn(line: IncomeLineView, month: string): Date | null {
  if (line.mode === 'trickle' || !line.expectedOn) return null;
  const [y, m] = month.split('-').map(Number);
  if ((line.cadence ?? '').toLowerCase() === 'once') return line.expectedOn.getFullYear() === y && line.expectedOn.getMonth() === m - 1 ? line.expectedOn : null;
  return new Date(y, m - 1, Math.min(line.expectedOn.getDate(), new Date(y, m, 0).getDate()));
}

export function incomeLineItem(line: IncomeLineView, month: string, receipts: LineReceipt[]): ItemMonth {
  const planned = r2(expectedIn(line, month));
  const actual = r2(receipts.reduce((s, r) => s + r.amount, 0));
  const frequency = FREQUENCIES.find((f) => f.toLowerCase() === (line.cadence ?? 'monthly').toLowerCase()) ?? 'Monthly';
  const due = dueIn(line, month);
  return {
    key: itemMonthKey(line.id, month),
    fundingLineId: null,
    funding: [],
    remainderOf: null,
    remainderItemId: null,
    bucketId: line.legacyBucketId ?? 'income-lines',
    bucketName: 'Income',
    itemId: line.id,
    name: line.name,
    categoryId: null,
    categoryName: 'Income',
    type: 'Income',
    kind: 'Planned',
    incomeSubtype: line.kind === 'other' ? 'other' : 'earned',
    expenseKind: null,
    savingsMode: null,
    necessity: null,
    priority: null,
    automation: { mode: 'off' },
    recurring: frequency !== 'Once',
    due,
    itemKind: null,
    incomeMode: line.mode,
    movedFrom: null,
    dueDates: due ? [due] : [],
    unitAmount: planned,
    occurrences: 1,
    frequency,
    availableFrom: null,
    setAside: null,
    accountId: line.walletId,
    toAccountId: null,
    fee: 0,
    rollover: false,
    month,
    planned,
    isOverride: false,
    allocatedIn: 0,
    allocatedOut: 0,
    available: planned,
    actual,
    borrowed: 0,
    withdrawn: 0,
    remaining: r2(planned - actual),
    status: actual > planned + 0.004 ? 'over' : Math.abs(actual - planned) <= 0.004 ? 'on' : 'under',
    unfunded: 0,
    justified: null,
    settlement: null,
    archived: false,
    closed: false,
    closedItem: null,
    transactionIds: receipts.map((r) => r.transactionId),
    transferIds: [],
    allocationIds: [],
  };
}

/**
 * The budget with every live income line in it: a line with no Income item
 * is added; a line whose old item survives only because its basket is
 * archived (kept for what was recorded) takes the line's plan again.
 */
export function withIncomeLines(budget: MonthBudget, lines: IncomeLineView[], receipts: LineReceipt[]): MonthBudget {
  const live = lines.filter((l) => !l.archived);
  if (!live.length) return budget;
  const byId = new Map(budget.items.filter((i) => i.type === 'Income').map((i) => [i.itemId, i]));
  const receiptsOf = (id: string) => receipts.filter((r) => r.lineId === id);
  let plannedDelta = 0;
  let moved = 0;
  const patched = new Map<string, ItemMonth>();
  const added: ItemMonth[] = [];
  for (const l of live) {
    const own = receiptsOf(l.id);
    const old = byId.get(l.id);
    const fresh = incomeLineItem(l, budget.month, own);
    if (old && !old.archived) {
      // Still read from its basket: only receipts recorded on the line move onto it.
      if (!own.length) continue;
      const actual = r2(old.actual + fresh.actual);
      patched.set(old.key, { ...old, actual, remaining: r2(old.available - actual), transactionIds: [...old.transactionIds, ...fresh.transactionIds] });
      moved += fresh.actual;
      continue;
    }
    if (!old) {
      if (fresh.planned <= 0 && !own.length) continue;
      added.push(fresh);
      plannedDelta += fresh.planned;
      moved += fresh.actual;
      continue;
    }
    const actual = r2(old.actual + fresh.actual);
    patched.set(old.key, {
      ...old,
      name: l.name,
      accountId: l.walletId ?? old.accountId,
      due: fresh.due,
      dueDates: fresh.dueDates,
      planned: fresh.planned,
      unitAmount: fresh.planned,
      available: fresh.planned,
      actual,
      remaining: r2(fresh.planned - actual),
      archived: false,
      transactionIds: [...old.transactionIds, ...fresh.transactionIds],
    });
    plannedDelta += fresh.planned - old.planned;
    moved += fresh.actual;
  }
  if (!added.length && !patched.size) return budget;
  const items = [...budget.items.map((i) => patched.get(i.key) ?? i), ...added];
  return {
    ...budget,
    items,
    itemsByKey: new Map(items.map((i) => [i.key, i])),
    plannedIncome: r2(budget.plannedIncome + plannedDelta),
    flows: { ...budget.flows, unplannedIncome: r2(Math.max(0, budget.flows.unplannedIncome - moved)) },
  };
}
