// The Money workbook's rows (brief 3 Dec 2026, data workflow, 2.5, 6.2):
// categories, baskets, basket items, transactions (transfers included, Type
// Transfer), debts and wallets for a range of months, with the About values
// and the snapshot the import compares against. exportWorkbook.ts writes
// the file.
//
// Plan figures (Amount, Due day, Kind) are each item's plan in the Applies
// from month, so a file sent back unchanged changes nothing. Planned this
// month, Spent and Left are Budget's figures for the last month of the
// range (the caller passes them from buildMonthBudget).
//
// Pure.

import type { FirestoreAccount, FirestoreBucket, FirestoreBucketLineItem, FirestoreCategory, FirestoreDebt, FirestoreTransaction, FirestoreTransfer } from '@/src/shared/firestore/types';
import { planFor } from '@/src/shared/budget/itemLife';
import { storedFundingIn } from '@/src/shared/budget/funding';
import { dateText, dateTimeText, isoWeekOf, localParts } from './dateTime';
import { BASKET_ITEMS_SHEET, BASKETS_SHEET, CATEGORIES_SHEET, DEBTS_SHEET, DEBT_STATUS_WORDS, DIRECTION_WORDS, ITEM_KIND_WORDS, MONEY_LISTS, MONEY_SCHEMA, moneyInstructions, TRANSACTIONS_SHEET, WALLETS_SHEET } from './schema/money';
import type { BuiltSheet, BuiltWorkbook, CellValue } from './schema/types';

/** The Unaccounted money wallet's id and its reserved ref. */
export const UNACCOUNTED_ID = 'unjustified';
export const UNACCOUNTED_REF = 'WL-000000';

export const MONEY_SHEET_KEYS: Record<string, string> = {
  [CATEGORIES_SHEET.name]: 'categories',
  [BASKETS_SHEET.name]: 'baskets',
  [BASKET_ITEMS_SHEET.name]: 'items',
  [TRANSACTIONS_SHEET.name]: 'transactions',
  [DEBTS_SHEET.name]: 'debts',
};

export interface MoneyExportInput {
  /** First and last month, yyyy-mm. */
  from: string;
  to: string;
  timeZone: string;
  currency: string;
  exportId: string;
  now: Date;
  /** Plan changes in the file apply from this month (Default: the month after the range). */
  appliesFrom: string;
  accounts: FirestoreAccount[];
  categories: FirestoreCategory[];
  buckets: FirestoreBucket[];
  items: FirestoreBucketLineItem[];
  transactions: FirestoreTransaction[];
  transfers: FirestoreTransfer[];
  debts: FirestoreDebt[];
  /** Budget's figures for `to`, by item id. */
  figures: Map<string, { planned: number; spent: number; left: number }>;
}

export interface MoneyExport {
  workbook: BuiltWorkbook;
  snapshot: Record<string, { id: string; values: Record<string, CellValue> }[]>;
  counts: Record<string, number>;
}

/** The month after `month`. */
export function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function moneyFileName(from: string, to: string): string {
  return from === to ? `dreda-money-${from}.xlsx` : `dreda-money-${from}-to-${to}.xlsx`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function buildMoneyExport(input: MoneyExportInput): MoneyExport {
  const tz = input.timeZone;
  const changed = (d: { updatedAt?: { toDate(): Date } | null; createdAt?: { toDate(): Date } | null }) => {
    const at = d.updatedAt || d.createdAt || null;
    return at ? dateTimeText(at.toDate(), tz) : '';
  };
  const inRange = (month: string) => month >= input.from && month <= input.to;

  const accountById = new Map(input.accounts.map((a) => [a.id, a]));
  const walletRef = (id: string | null | undefined) => (id === UNACCOUNTED_ID ? UNACCOUNTED_REF : (id && accountById.get(id)?.ref) || '');
  const walletName = (id: string | null | undefined) => (id === UNACCOUNTED_ID ? 'Unaccounted money' : (id && accountById.get(id)?.name) || '');
  const categoryById = new Map(input.categories.map((c) => [c.id, c]));
  const bucketById = new Map(input.buckets.map((b) => [b.id, b]));
  const itemById = new Map(input.items.map((i) => [i.id, i]));

  // ---- Categories, Baskets ------------------------------------------------
  const categories = input.categories
    .filter((c) => !c.archived)
    .sort((a, b) => a.transactionType.localeCompare(b.transactionType) || a.name.localeCompare(b.name))
    .map((c) => ({ id: c.ref ?? '', name: c.name, type: c.transactionType, lastChanged: changed(c as never), action: '' }));
  const buckets = input.buckets.filter((b) => !b.archived && !b.managed).sort((a, b) => a.name.localeCompare(b.name));
  const baskets = buckets.map((b) => ({
    id: b.ref ?? '',
    name: b.name,
    type: b.type ?? 'Expense',
    kind: b.kind ?? 'Variable',
    month: b.repeats === 'once' ? (b.startMonth ?? '') : '',
    lastChanged: changed(b),
    action: '',
  }));

  // ---- Basket items -------------------------------------------------------
  // Paid from: the line, and Split (read only) when more than one income pays for it.
  const paidFrom = (entries: { lineId: string; amount: number | null }[]) => {
    const split = entries.length > 1 || (entries.length === 1 && entries[0].amount !== null);
    const line = entries[0] ? itemById.get(entries[0].lineId) : undefined;
    return { paidFromLineId: split ? '' : (line?.ref ?? ''), paidFromLine: split ? entries.map((e) => itemById.get(e.lineId)?.name ?? '').filter(Boolean).join(', ') : (line?.name ?? ''), split: split ? 'Yes' : '' };
  };
  const liveBuckets = new Set(buckets.map((b) => b.id));
  const items = input.items
    .filter((i) => liveBuckets.has(i.goalId) && !(i.retiredAfter && i.retiredAfter < input.from))
    .sort((a, b) => (bucketById.get(a.goalId)?.name ?? '').localeCompare(bucketById.get(b.goalId)?.name ?? '') || (a.rank ?? 0) - (b.rank ?? 0) || a.name.localeCompare(b.name))
    .map((i) => {
      const plan = planFor(i, input.appliesFrom);
      const cat = i.categoryId ? categoryById.get(i.categoryId) : undefined;
      const fig = input.figures.get(i.id);
      return {
        id: i.ref ?? '',
        basketId: bucketById.get(i.goalId)?.ref ?? '',
        basket: bucketById.get(i.goalId)?.name ?? '',
        name: i.name,
        categoryId: cat?.ref ?? '',
        category: cat?.name ?? '',
        amount: r2(plan.amount),
        dueDay: plan.dueDay ?? '',
        kind: plan.kind ? (ITEM_KIND_WORDS[plan.kind] ?? '') : '',
        appliesFrom: input.appliesFrom,
        note: i.notes ?? '',
        ...paidFrom(storedFundingIn(i, input.appliesFrom, bucketById.get(i.goalId))),
        activeFrom: i.activeFrom ?? '',
        retiredAfter: i.retiredAfter ?? '',
        planned: fig ? r2(fig.planned) : '',
        spent: fig ? r2(fig.spent) : '',
        left: fig ? r2(fig.left) : '',
        lastChanged: changed(i as never),
        action: '',
      } as Record<string, CellValue>;
    });

  // ---- Paid from (brief "income links", 7 Dec 2026, Part 8) -----------------
  function lineCells(lineId: string | null | undefined) {
    const line = lineId ? itemById.get(lineId) : undefined;
    return { paidFromLineId: line?.ref ?? '', paidFromLine: line?.name ?? '' };
  }

  // ---- Transactions and transfers ----------------------------------------
  const when = (t: { date: { toDate(): Date }; occurredAt?: { toDate(): Date } | null }) => localParts((t.occurredAt ?? t.date).toDate(), tz);
  const link = (l: { bucketId: string; itemId: string } | null | undefined) => {
    const item = l ? itemById.get(l.itemId) : undefined;
    const bucket = l ? bucketById.get(l.bucketId) : undefined;
    return { basketId: bucket?.ref ?? '', basket: bucket?.name ?? '', itemId: item?.ref ?? '', item: item?.name ?? '' };
  };
  const txRows: { at: string; row: Record<string, CellValue> }[] = [];
  for (const t of input.transactions) {
    if (t.excluded) continue;
    const p = when(t);
    const month = p.date.slice(0, 7);
    if (!inRange(month)) continue;
    const cat = t.categoryId ? categoryById.get(t.categoryId) : undefined;
    txRows.push({
      at: `${p.date} ${p.time}`,
      row: {
        id: t.ref ?? '',
        date: dateText(p.date),
        time: p.time,
        type: t.type,
        amount: r2(t.amount),
        walletId: walletRef(t.accountId),
        wallet: walletName(t.accountId),
        toWalletId: '',
        toWallet: '',
        ...link(t.bucketItem),
        categoryId: cat?.ref ?? '',
        category: cat?.name ?? '',
        description: t.description ?? '',
        ...lineCells(t.fundingLineId),
        debtId: t.linkedDebtId ? (input.debts.find((d) => d.id === t.linkedDebtId)?.ref ?? '') : '',
        unplanned: t.type === 'Expense' ? (t.bucketItem ? 'No' : 'Yes') : '',
        month,
        week: isoWeekOf(p.date),
        lastChanged: changed(t as never),
        action: '',
      },
    });
  }
  for (const t of input.transfers) {
    const p = when(t);
    const month = p.date.slice(0, 7);
    if (!inRange(month)) continue;
    txRows.push({
      at: `${p.date} ${p.time}`,
      row: {
        id: t.ref ?? '',
        date: dateText(p.date),
        time: p.time,
        type: 'Transfer',
        amount: r2(t.amount),
        walletId: walletRef(t.fromAccountId),
        wallet: walletName(t.fromAccountId),
        toWalletId: walletRef(t.toAccountId),
        toWallet: walletName(t.toAccountId),
        ...link(t.bucketItem),
        categoryId: '',
        category: '',
        description: t.description ?? '',
        ...lineCells(t.fundingLineId),
        debtId: '',
        unplanned: '',
        month,
        week: isoWeekOf(p.date),
        lastChanged: changed(t as never),
        action: '',
      },
    });
  }
  txRows.sort((a, b) => a.at.localeCompare(b.at));

  // ---- Debts, Wallets -----------------------------------------------------
  const debts = input.debts
    .filter((d) => !d.archivedAt)
    .map((d) => ({
      id: d.ref ?? '',
      person: d.name,
      direction: DIRECTION_WORDS[d.direction ?? 'owe'],
      amount: r2(d.principalAmount),
      due: d.expectedDate ? dateText(localParts(d.expectedDate.toDate(), tz).date) : '',
      status: DEBT_STATUS_WORDS[d.status ?? 'active'],
      notes: d.notes ?? '',
      paid: r2(d.totalRepaid ?? 0),
      left: r2(d.currentBalance ?? 0),
      lastChanged: changed(d),
      action: '',
    }));
  const wallets = [
    ...input.accounts
      .filter((a) => !a.archived && a.id !== UNACCOUNTED_ID)
      .map((a) => ({ id: a.ref ?? '', name: a.name, type: a.type, currency: a.currency, balance: r2(a.currentBalance) })),
    { id: UNACCOUNTED_REF, name: 'Unaccounted money', type: 'System', currency: input.currency, balance: r2(accountById.get(UNACCOUNTED_ID)?.currentBalance ?? 0) },
  ];

  const sheets: BuiltSheet[] = [
    { def: CATEGORIES_SHEET, rows: categories },
    { def: BASKETS_SHEET, rows: baskets },
    { def: BASKET_ITEMS_SHEET, rows: items },
    { def: TRANSACTIONS_SHEET, rows: txRows.map((x) => x.row) },
    { def: DEBTS_SHEET, rows: debts },
    { def: WALLETS_SHEET, rows: wallets },
  ];
  const range = input.from === input.to ? monthLabel(input.from) : `${monthLabel(input.from)} to ${monthLabel(input.to)}`;
  const workbook: BuiltWorkbook = {
    mode: 'money',
    fileName: moneyFileName(input.from, input.to),
    about: [
      ['Mode', 'Money'],
      ['Schema', MONEY_SCHEMA],
      ['Exported at', dateTimeText(input.now, tz)],
      ['Range', range],
      ['From', input.from],
      ['To', input.to],
      ['Applies from', input.appliesFrom],
      ['Export ID', input.exportId],
      ['Time zone', tz],
      ['Currency', input.currency],
    ],
    instructions: moneyInstructions({ range, appliesFrom: input.appliesFrom, timeZone: tz, currency: input.currency }),
    lists: MONEY_LISTS,
    sheets,
  };

  const snapshot: MoneyExport['snapshot'] = {};
  const counts: Record<string, number> = {};
  for (const s of sheets) {
    counts[s.def.name] = s.rows.length;
    const key = MONEY_SHEET_KEYS[s.def.name];
    if (!key) continue;
    const editable = s.def.columns.filter((c) => !c.readOnly && c.key !== 'id' && c.key !== 'action');
    snapshot[key] = s.rows.filter((r) => r.id).map((r) => ({ id: String(r.id), values: Object.fromEntries(editable.map((c) => [c.key, r[c.key] ?? null])) }));
  }
  return { workbook, snapshot, counts };
}
