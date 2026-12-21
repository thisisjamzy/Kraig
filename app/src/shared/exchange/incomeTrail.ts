// Where the money came from and where it went, for the Money file (owner,
// 21 Dec 2026): the Income use and Income trail sheets, and the names
// behind every "paid from" in the file.
//
// A source is an income line (an item in an Income basket) or a loan you
// owe. A loan is keyed `debt:<id>`, or by its Debt financing line while it
// still has one (funding.ts's debtLineKey); both read as the loan here.
//
// Money in: an Income transaction on the line, or the loan's own income
// (linkedDebtId). Money out, the same rule as the income ledger
// (viewmodels/plans/incomeLedger.ts): the transaction's own fundingLineId
// when it was written (null: not from income, left out); when it was never
// written, the item it pays, through the item's link for that month.
//
// Amounts are as recorded, like the Transactions sheet. Planned and
// Expected come from Budget's month (display currency).
//
// Pure.

import type { FirestoreBucket, FirestoreBucketLineItem, FirestoreDebt, FirestoreTransaction, FirestoreTransfer } from '@/src/shared/firestore/types';
import { debtIdOfKey, isDebtKey, storedFundingIn } from '@/src/shared/budget/funding';
import { dateText, localParts } from './dateTime';
import type { CellValue } from './schema/types';

export interface SourceInfo {
  /** 'line:<itemId>' or 'loan:<debtId>'. */
  key: string;
  ref: string;
  name: string;
  type: 'Income' | 'Loan';
}

/** One month of Budget, as the trail needs it. */
export interface TrailMonthItem {
  itemId: string;
  type: string;
  /** Expected (income) or planned (everything else) this month. */
  available: number;
  funding: { lineId: string; amount: number }[];
}

export interface TrailInput {
  from: string;
  to: string;
  timeZone: string;
  buckets: FirestoreBucket[];
  items: FirestoreBucketLineItem[];
  transactions: FirestoreTransaction[];
  transfers: FirestoreTransfer[];
  debts: FirestoreDebt[];
  walletName: (id: string | null | undefined) => string;
  /** Budget's items for each month of the range (absent: no plan figures). */
  months?: Record<string, TrailMonthItem[]>;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export const LINK_WORDS: Record<string, string> = {
  item: 'Planned payment',
  user: 'Chosen',
  suggested: 'Suggested',
};
export const FROM_ITEM_PLAN = 'From the item plan';
export const NOT_FROM_INCOME = 'Not from income';

/** Resolves any funding key (income line, loan line or `debt:<id>`) to its source. */
export function sourceResolver(items: FirestoreBucketLineItem[], buckets: FirestoreBucket[], debts: FirestoreDebt[]) {
  const itemById = new Map(items.map((i) => [i.id, i]));
  const bucketById = new Map(buckets.map((b) => [b.id, b]));
  const debtById = new Map(debts.map((d) => [d.id, d]));
  const loanByLine = new Map(debts.filter((d) => d.incomeLineId).map((d) => [d.incomeLineId!, d]));
  const loan = (d: FirestoreDebt): SourceInfo => ({ key: `loan:${d.id}`, ref: d.ref ?? '', name: d.name, type: 'Loan' });
  return {
    loan,
    of(key: string | null | undefined): SourceInfo | null {
      if (!key) return null;
      if (isDebtKey(key)) {
        const d = debtById.get(debtIdOfKey(key)!);
        return d ? loan(d) : { key: `loan:${debtIdOfKey(key)}`, ref: '', name: 'A loan', type: 'Loan' };
      }
      const viaLine = loanByLine.get(key);
      if (viaLine) return loan(viaLine);
      const line = itemById.get(key);
      if (!line || bucketById.get(line.goalId)?.type !== 'Income') return null;
      return { key: `line:${line.id}`, ref: line.ref ?? '', name: line.name, type: 'Income' };
    },
  };
}

/** "Name (loan)" for a loan, the line's name for income. */
export const sourceLabel = (s: SourceInfo) => (s.type === 'Loan' ? `${s.name} (loan)` : s.name);

interface Move {
  source: SourceInfo;
  month: string;
  date: string;
  time: string;
  at: string;
  moneyIn: number;
  moneyOut: number;
  kind: 'in' | 'planned' | 'unplanned' | 'moved';
  what: string;
  basket: string;
  wallet: string;
  link: string;
  transactionId: string;
}

export function buildIncomeTrail(input: TrailInput): { use: Record<string, CellValue>[]; trail: Record<string, CellValue>[] } {
  const tz = input.timeZone;
  const sources = sourceResolver(input.items, input.buckets, input.debts);
  const itemById = new Map(input.items.map((i) => [i.id, i]));
  const bucketById = new Map(input.buckets.map((b) => [b.id, b]));
  const debtById = new Map(input.debts.map((d) => [d.id, d]));
  const inRange = (month: string) => month >= input.from && month <= input.to;
  const when = (t: { date: { toDate(): Date }; occurredAt?: { toDate(): Date } | null }) => localParts((t.occurredAt ?? t.date).toDate(), tz);

  // What each item is planned from in a month: Budget's shares when given, else its stored link.
  const plannedSources = (itemId: string, month: string): Set<string> => {
    const fromBudget = input.months?.[month]?.find((i) => i.itemId === itemId);
    const keys = fromBudget ? fromBudget.funding.map((f) => f.lineId) : (() => {
      const item = itemById.get(itemId);
      return item ? storedFundingIn(item, month, bucketById.get(item.goalId)).map((e) => e.lineId) : [];
    })();
    return new Set(keys.map((k) => sources.of(k)?.key).filter((k): k is string => Boolean(k)));
  };
  const firstSource = (itemId: string, month: string): SourceInfo | null => {
    const fromBudget = input.months?.[month]?.find((i) => i.itemId === itemId);
    if (fromBudget) return sources.of(fromBudget.funding[0]?.lineId);
    const item = itemById.get(itemId);
    return item ? sources.of(storedFundingIn(item, month, bucketById.get(item.goalId))[0]?.lineId) : null;
  };

  const moves: Move[] = [];
  const base = (p: { date: string; time: string }) => ({ month: p.date.slice(0, 7), date: dateText(p.date), time: p.time, at: `${p.date} ${p.time}` });

  for (const t of input.transactions) {
    if (t.excluded) continue;
    const p = when(t);
    if (!inRange(p.date.slice(0, 7))) continue;
    const item = t.bucketItem ? itemById.get(t.bucketItem.itemId) : undefined;
    const basket = t.bucketItem ? (bucketById.get(t.bucketItem.bucketId)?.name ?? '') : '';
    const common = { ...base(p), basket, wallet: input.walletName(t.accountId), transactionId: t.ref ?? '' };
    if (t.type === 'Income') {
      const debt = t.linkedDebtId ? debtById.get(t.linkedDebtId) : undefined;
      const source = debt && (debt.direction ?? 'owe') === 'owe' ? sources.loan(debt) : sources.of(t.bucketItem?.itemId);
      if (!source) continue;
      moves.push({ ...common, source, moneyIn: r2(t.amount), moneyOut: 0, kind: 'in', what: t.description || item?.name || 'Income', link: 'Received' });
      continue;
    }
    if (t.type !== 'Expense' && t.type !== 'Savings') continue;
    const out = outflow(t.fundingLineId, t.fundingSource, item?.id ?? null, p.date.slice(0, 7));
    if (!out) continue;
    moves.push({ ...common, source: out.source, moneyIn: 0, moneyOut: r2(t.amount), kind: out.planned ? 'planned' : 'unplanned', what: t.description || item?.name || t.type, link: out.link });
  }
  for (const t of input.transfers) {
    const p = when(t);
    if (!inRange(p.date.slice(0, 7))) continue;
    const item = t.bucketItem ? itemById.get(t.bucketItem.itemId) : undefined;
    const out = outflow(t.fundingLineId, t.fundingSource, item?.id ?? null, p.date.slice(0, 7));
    if (!out) continue;
    moves.push({
      ...base(p),
      source: out.source,
      moneyIn: 0,
      moneyOut: r2(t.amount),
      kind: out.planned ? 'planned' : 'moved',
      what: t.description || item?.name || `Moved to ${input.walletName(t.toAccountId)}`,
      basket: t.bucketItem ? (bucketById.get(t.bucketItem.bucketId)?.name ?? '') : '',
      wallet: input.walletName(t.fromAccountId),
      link: out.link,
      transactionId: t.ref ?? '',
    });
  }

  function outflow(fundingLineId: string | null | undefined, fundingSource: string | null | undefined, itemId: string | null, month: string): { source: SourceInfo; planned: boolean; link: string } | null {
    if (fundingLineId === null) return null; // Not from a planned income.
    if (fundingLineId !== undefined) {
      const source = sources.of(fundingLineId);
      if (!source) return null;
      return { source, planned: Boolean(itemId && plannedSources(itemId, month).has(source.key)), link: LINK_WORDS[fundingSource ?? ''] ?? 'Chosen' };
    }
    // Recorded before income tracking: the item's link.
    if (!itemId) return null;
    const source = firstSource(itemId, month);
    return source ? { source, planned: true, link: FROM_ITEM_PLAN } : null;
  }

  // ---- Income trail: by source, then date ------------------------------
  const sourceOrder = (s: SourceInfo) => `${s.type === 'Income' ? 0 : 1}|${s.name.toLowerCase()}|${s.key}`;
  moves.sort((a, b) => sourceOrder(a.source).localeCompare(sourceOrder(b.source)) || a.at.localeCompare(b.at) || b.moneyIn - a.moneyIn);
  const running = new Map<string, number>();
  const trail = moves.map((m) => {
    const left = r2((running.get(m.source.key) ?? 0) + m.moneyIn - m.moneyOut);
    running.set(m.source.key, left);
    return {
      sourceId: m.source.ref,
      source: sourceLabel(m.source),
      sourceType: m.source.type,
      date: m.date,
      time: m.time,
      moneyIn: m.moneyIn || '',
      moneyOut: m.moneyOut || '',
      leftAfter: left,
      what: m.what,
      basket: m.basket,
      wallet: m.wallet,
      plan: m.kind === 'in' ? '' : m.kind === 'planned' ? 'As planned' : 'Without a plan',
      link: m.link,
      transactionId: m.transactionId,
    } as Record<string, CellValue>;
  });

  // ---- Income use: by month, then source --------------------------------
  type Use = { source: SourceInfo; month: string; expected: number; received: number; planned: number; spentPlanned: number; spentUnplanned: number; movedOut: number; paysFor: Map<string, number> };
  const uses = new Map<string, Use>();
  const rowFor = (source: SourceInfo, month: string): Use => {
    const k = `${month}|${source.key}`;
    let u = uses.get(k);
    if (!u) {
      u = { source, month, expected: 0, received: 0, planned: 0, spentPlanned: 0, spentUnplanned: 0, movedOut: 0, paysFor: new Map() };
      uses.set(k, u);
    }
    return u;
  };
  for (const [month, monthItems] of Object.entries(input.months ?? {})) {
    if (!inRange(month)) continue;
    for (const i of monthItems) {
      if (i.type === 'Income') {
        const s = sources.of(i.itemId);
        if (s && i.available > 0.004) rowFor(s, month).expected += i.available;
        continue;
      }
      for (const f of i.funding) {
        const s = sources.of(f.lineId);
        if (!s || f.amount <= 0.004) continue;
        const u = rowFor(s, month);
        u.planned += f.amount;
        const name = itemById.get(i.itemId)?.name ?? '';
        if (name) u.paysFor.set(name, (u.paysFor.get(name) ?? 0) + f.amount);
      }
    }
  }
  // A planned loan with no Debt financing line still expects its money in its month.
  for (const d of input.debts) {
    if ((d.direction ?? 'owe') !== 'owe' || d.status !== 'planned' || !d.expectedDate || !d.expectedAmount) continue;
    const month = localParts(d.expectedDate.toDate(), tz).date.slice(0, 7);
    if (!inRange(month)) continue;
    const u = rowFor(sources.loan(d), month);
    if (u.expected < 0.004) u.expected = d.expectedAmount;
  }
  for (const m of moves) {
    const u = rowFor(m.source, m.month);
    if (m.kind === 'in') u.received += m.moneyIn;
    else if (m.kind === 'planned') u.spentPlanned += m.moneyOut;
    else if (m.kind === 'moved') u.movedOut += m.moneyOut;
    else u.spentUnplanned += m.moneyOut;
  }
  const use = [...uses.values()]
    .sort((a, b) => a.month.localeCompare(b.month) || sourceOrder(a.source).localeCompare(sourceOrder(b.source)))
    .map((u) => {
      const brings = u.received > 0.004 ? u.received : u.expected;
      return {
        month: u.month,
        sourceId: u.source.ref,
        source: sourceLabel(u.source),
        sourceType: u.source.type,
        expected: r2(u.expected),
        received: r2(u.received),
        planned: r2(u.planned),
        notPlanned: r2(brings - u.planned),
        spentPlanned: r2(u.spentPlanned),
        spentUnplanned: r2(u.spentUnplanned),
        movedOut: r2(u.movedOut),
        left: r2(u.received - u.spentPlanned - u.spentUnplanned - u.movedOut),
        paysFor: [...u.paysFor.entries()].map(([name, amount]) => `${name} ${Math.round(amount).toLocaleString('en-US')}`).join(', '),
      } as Record<string, CellValue>;
    });

  return { use, trail };
}
