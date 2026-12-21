// A Dredda transfer's control figures and warnings (dreda-transfer v1,
// docs/DREDA-TRANSFER-FORMAT.md), worked out from the records as read.
// Controls let Dredda prove nothing was lost; warnings name problems in
// the data without changing or dropping anything.
//
// Pure: records are plain objects (Timestamps are recognised by shape).

import { computeAudit } from '@/src/shared/firestore/balanceAudit';
import type { FirestoreAccount } from '@/src/shared/firestore/types';
import { encodeValue, type Encoded } from './encode';

/** One document as read: its path under users/{uid}, and its data. */
export interface TransferDoc {
  /** e.g. "goals/abc/lineItems/xyz". */
  path: string;
  /** The collection path without ids, e.g. "goals/lineItems". */
  collection: string;
  id: string;
  /** The parent document's id; null at the top level. */
  parentId: string | null;
  data: Record<string, unknown>;
}

export type Docs = Map<string, TransferDoc[]>;

export interface TransferWarning {
  kind: 'balance_mismatch' | 'missing_link' | 'repaid_mismatch' | 'no_ref';
  path: string;
  field: string;
  detail: string;
}

export interface MonthControl {
  income: { count: number; total: number };
  expense: { count: number; total: number };
  savings: { count: number; total: number };
  transfers: { count: number; total: number };
  /** Excluded transactions, kept out of the four above. */
  excluded: { count: number; total: number };
  /** Transactions of any other type, by type (none expected). */
  other?: Record<string, { count: number; total: number }>;
}

export interface TransferControls {
  wallets: Record<string, { startingBalance: number; currentBalance: number; transactions: number; transfers: number }>;
  debts: Record<string, { principalAmount: number; currentBalance: number; totalRepaid: number; repayments: number }>;
  months: Record<string, MonthControl>;
  baskets: Record<string, { lineItems: number }>;
  stats: { stats: Record<string, Encoded>; statsMonthly: Record<string, Encoded>; statsBudgetProgress: Record<string, Encoded> };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const byId = <T>(entries: [string, T][]): Record<string, T> => Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** A Firestore Timestamp (or anything with toDate) as a Date. */
export function dateOf(v: unknown): Date | null {
  if (v && typeof v === 'object' && typeof (v as { toDate?: unknown }).toDate === 'function') return (v as { toDate(): Date }).toDate();
  return null;
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();
/** yyyy-mm-dd of an instant in a time zone. */
export function dayIn(at: Date, timeZone: string): string {
  let f = dayFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    dayFormats.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function transferControls(docs: Docs, stats: { stats: TransferDoc[]; statsMonthly: TransferDoc[]; statsBudgetProgress: TransferDoc[] }, timeZone: string): TransferControls {
  const list = (c: string) => docs.get(c) ?? [];
  const transactions = list('transactions');
  const transfers = list('transfers');

  const wallets = byId(
    list('accounts').map((a) => [
      a.id,
      {
        startingBalance: num(a.data.startingBalance),
        currentBalance: num(a.data.currentBalance),
        transactions: transactions.filter((t) => t.data.accountId === a.id).length,
        transfers: transfers.filter((t) => t.data.fromAccountId === a.id || t.data.toAccountId === a.id).length,
      },
    ])
  );

  const repayments = list('debts/repayments');
  const debts = byId(
    list('debts').map((d) => [
      d.id,
      { principalAmount: num(d.data.principalAmount), currentBalance: num(d.data.currentBalance), totalRepaid: num(d.data.totalRepaid), repayments: repayments.filter((r) => r.parentId === d.id).length },
    ])
  );

  const months = new Map<string, MonthControl>();
  const monthOf = (data: Record<string, unknown>) => {
    const at = dateOf(data.date);
    return at ? dayIn(at, timeZone).slice(0, 7) : 'no date';
  };
  const control = (month: string) => {
    let m = months.get(month);
    if (!m) {
      m = { income: { count: 0, total: 0 }, expense: { count: 0, total: 0 }, savings: { count: 0, total: 0 }, transfers: { count: 0, total: 0 }, excluded: { count: 0, total: 0 } };
      months.set(month, m);
    }
    return m;
  };
  const add = (slot: { count: number; total: number }, amount: unknown) => {
    slot.count += 1;
    slot.total = r2(slot.total + num(amount));
  };
  const TYPE_SLOT: Record<string, 'income' | 'expense' | 'savings'> = { Income: 'income', Expense: 'expense', Savings: 'savings' };
  for (const t of transactions) {
    const m = control(monthOf(t.data));
    if (t.data.excluded) add(m.excluded, t.data.amount);
    else if (TYPE_SLOT[String(t.data.type)]) add(m[TYPE_SLOT[String(t.data.type)]], t.data.amount);
    else {
      m.other ??= {};
      const key = String(t.data.type ?? 'none');
      m.other[key] ??= { count: 0, total: 0 };
      add(m.other[key], t.data.amount);
    }
  }
  for (const t of transfers) add(control(monthOf(t.data)).transfers, t.data.amount);

  const lineItems = list('goals/lineItems');
  const baskets = byId(list('goals').map((g) => [g.id, { lineItems: lineItems.filter((i) => i.parentId === g.id).length }]));

  const asIs = (rows: TransferDoc[]) => byId(rows.map((d) => [d.id, encodeValue(d.data, d.path)]));
  return {
    wallets,
    debts,
    months: byId([...months.entries()]),
    baskets,
    stats: { stats: asIs(stats.stats), statsMonthly: asIs(stats.statsMonthly), statsBudgetProgress: asIs(stats.statsBudgetProgress) },
  };
}

/** The collections whose records carry a ref (shared/refs/format.ts's money kinds). */
export const REF_COLLECTIONS = ['accounts', 'categories', 'goals', 'goals/lineItems', 'transactions', 'transfers', 'debts'];
/** Has a reserved ref the app never stores (moneyExport.ts's UNACCOUNTED_REF). */
const UNACCOUNTED_ID = 'unjustified';

export function transferWarnings(docs: Docs): TransferWarning[] {
  const list = (c: string) => docs.get(c) ?? [];
  const out: TransferWarning[] = [];
  const ids = (c: string) => new Set(list(c).map((d) => d.id));
  const accounts = ids('accounts');
  const goals = ids('goals');
  const lineItems = new Map(list('goals/lineItems').map((d) => [d.id, d]));
  const incomeLines = ids('incomeLines');
  const debts = ids('debts');
  const transactions = ids('transactions');
  const transfers = ids('transfers');
  const missing = (d: TransferDoc, field: string, detail: string) => out.push({ kind: 'missing_link', path: d.path, field, detail });

  // An income line is an item in an Income basket, or (money planning 3.1) an incomeLines record; a loan is "debt:<id>".
  const lineExists = (key: string) => (key.startsWith('debt:') ? debts.has(key.slice(5)) : lineItems.has(key) || incomeLines.has(key));

  // Wallet balances: the balance audit, as Settings runs it.
  const reconciled = new Set<string>();
  for (const r of list('reconciliations')) Object.keys((r.data.reportedBalances as Record<string, unknown> | undefined) ?? {}).forEach((id) => reconciled.add(id));
  const audit = computeAudit(
    list('accounts').map((a) => ({ ...a.data, id: a.id }) as unknown as FirestoreAccount),
    list('transactions').map((t) => ({ ...t.data, id: t.id }) as never),
    list('transfers').map((t) => ({ ...t.data, id: t.id }) as never),
    reconciled
  );
  for (const a of audit.accounts) {
    if (a.difference === 0) continue;
    out.push({ kind: 'balance_mismatch', path: `accounts/${a.accountId}`, field: 'currentBalance', detail: `Stored ${a.storedBalance}, the ledger gives ${a.expectedBalance} (difference ${a.difference}).` });
  }

  for (const c of ['transactions', 'transfers']) {
    for (const t of list(c)) {
      const d = t.data;
      for (const field of c === 'transactions' ? ['accountId'] : ['fromAccountId', 'toAccountId']) {
        const id = str(d[field]);
        if (id && !accounts.has(id)) missing(t, field, `No wallet ${id}.`);
      }
      const bi = d.bucketItem as { bucketId?: unknown; itemId?: unknown } | null | undefined;
      if (bi && typeof bi === 'object') {
        const goalId = str(bi.bucketId);
        const itemId = str(bi.itemId);
        if (goalId && !goals.has(goalId)) missing(t, 'bucketItem.bucketId', `No basket ${goalId}.`);
        if (itemId && !lineItems.has(itemId)) missing(t, 'bucketItem.itemId', `No basket item ${itemId}.`);
        else if (itemId && goalId && lineItems.get(itemId)!.parentId !== goalId) missing(t, 'bucketItem', `Basket item ${itemId} is not in basket ${goalId}.`);
      }
      const debtId = str(d.linkedDebtId);
      if (debtId && !debts.has(debtId)) missing(t, 'linkedDebtId', `No debt ${debtId}.`);
      const line = str(d.fundingLineId);
      if (line && !lineExists(line)) missing(t, 'fundingLineId', `No income line or loan ${line}.`);
      const income = str(d.incomeLineId);
      if (income && !lineExists(income)) missing(t, 'incomeLineId', `No income line ${income}.`);
      const paired = str(d.pairedTransferId);
      if (paired && !transfers.has(paired)) missing(t, 'pairedTransferId', `No transfer ${paired}.`);
    }
  }

  for (const d of list('debts')) {
    const tx = str(d.data.borrowingTransactionId);
    if (tx && !transactions.has(tx)) missing(d, 'borrowingTransactionId', `No transaction ${tx}.`);
    const line = str(d.data.incomeLineId);
    if (line && !lineExists(line)) missing(d, 'incomeLineId', `No income line ${line}.`);
    const reps = list('debts/repayments').filter((r) => r.parentId === d.id);
    const repaid = r2(reps.reduce((s, r) => s + num(r.data.amount), 0));
    if (Math.abs(repaid - num(d.data.totalRepaid)) > 0.005)
      out.push({ kind: 'repaid_mismatch', path: d.path, field: 'totalRepaid', detail: `Stored ${num(d.data.totalRepaid)}, its ${reps.length} ${reps.length === 1 ? 'repayment adds' : 'repayments add'} up to ${repaid}.` });
  }
  for (const r of list('debts/repayments')) {
    const tx = str(r.data.transactionId);
    if (tx && !transactions.has(tx)) missing(r, 'transactionId', `No transaction ${tx}.`);
  }

  for (const i of list('goals/lineItems')) {
    const goalId = str(i.data.goalId);
    if (goalId && !goals.has(goalId)) missing(i, 'goalId', `No basket ${goalId}.`);
    else if (goalId && goalId !== i.parentId) missing(i, 'goalId', `Says basket ${goalId} but sits under basket ${i.parentId}.`);
    const line = str(i.data.fundingLineId);
    if (line && !lineExists(line)) missing(i, 'fundingLineId', `No income line or loan ${line}.`);
    const funding = Array.isArray(i.data.funding) ? (i.data.funding as { lineId?: unknown; debtId?: unknown }[]) : [];
    funding.forEach((f, n) => {
      const debt = str(f?.debtId);
      const lineId = str(f?.lineId);
      if (debt && !debts.has(debt)) missing(i, `funding[${n}].debtId`, `No debt ${debt}.`);
      if (lineId && !lineExists(lineId)) missing(i, `funding[${n}].lineId`, `No income line or loan ${lineId}.`);
    });
  }
  for (const b of list('goals')) {
    const line = str(b.data.fundingLineId);
    if (line && !lineExists(line)) missing(b, 'fundingLineId', `No income line or loan ${line}.`);
  }

  for (const c of REF_COLLECTIONS) {
    for (const d of list(c)) {
      if (c === 'accounts' && d.id === UNACCOUNTED_ID) continue;
      if (!str(d.data.ref)) out.push({ kind: 'no_ref', path: d.path, field: 'ref', detail: 'This record has no ref yet.' });
    }
  }

  const order = (w: TransferWarning) => `${w.kind}\u0000${w.path}\u0000${w.field}`;
  return out.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0));
}
