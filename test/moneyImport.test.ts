// The Money file export and import (app/src/shared/exchange; brief 3 Dec
// 2026, data workflow, 3 to 5 and the tests in 10, Money). Exports a
// month, writes the .xlsx with exceljs, reads it back with SheetJS as the
// app does, edits cells, checks the review, the steps, and runs the steps
// and their undo against a fake store.
// Run: npx tsx --tsconfig app/tsconfig.json --test test/moneyImport.test.ts

process.env.TZ = 'Africa/Douala';

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { Timestamp } from 'firebase/firestore';
import type { FirestoreAccount, FirestoreBucket, FirestoreBucketLineItem, FirestoreCategory, FirestoreDebt, FirestoreTransaction, FirestoreTransfer } from '../app/src/shared/firestore/types';
import { buildMoneyExport, UNACCOUNTED_REF } from '../app/src/shared/exchange/moneyExport';
import { workbookBytes } from '../app/src/shared/exchange/exportWorkbook';
import { localInstant } from '../app/src/shared/exchange/dateTime';
import { MIXED_FILE, readMoneyWorkbook, readTimeWorkbook, TIME_FILE, MONEY_FILE } from '../app/src/shared/exchange/readWorkbook';
import { planMoneyImport, type MoneyLive, type MoneyChoices } from '../app/src/shared/exchange/moneyImport';
import { buildMoneySteps, runMoneySteps, undoMoneySteps, type MoneyIO, type MoneyStep } from '../app/src/shared/exchange/moneyApply';
import { columnQuestions } from '../app/src/shared/exchange/columnMapping';
import { checkChar } from '../app/src/shared/refs/format';
import JSZip from 'jszip';
import { firestoreSize, packSnapshot, PART_LIMIT, unpackSnapshot } from '../app/src/shared/exchange/snapshotStore';
import { ALPHABET } from '../app/src/shared/refs/format';
import { crc32, csvField, workbookAsText, workbookCsvFiles, zipBytes, zipFileName } from '../app/src/shared/exchange/workbookText';

const TZ = 'Africa/Douala';
const at = (date: string, time: string) => Timestamp.fromDate(localInstant(date, time, TZ));
const ref = (prefix: string, body: string) => `${prefix}-${body}${checkChar(body)}`;
const NOW = localInstant('2026-12-04', '12:00', TZ);
const EXPORTED = at('2026-12-01', '09:00');

const R = {
  cash: ref('WL', 'CASH1'),
  momo: ref('WL', 'M0M0A'),
  save: ref('WL', 'SAVE1'),
  food: ref('CT', 'F00DA'),
  rent: ref('CT', 'RENT1'),
  salary: ref('CT', 'SAKRY'),
  bills: ref('BK', 'B1KKS'),
  groc: ref('BK', 'GR0CS'),
  rentItem: ref('BI', 'RENTA'),
  veg: ref('BI', 'VEGGY'),
  tx1: ref('TX', 'TXAA1'),
  tx2: ref('TX', 'TXBB2'),
  tr1: ref('TX', 'TRAN1'),
  debt: ref('DB', 'DEBT1'),
};

function liveData(): MoneyLive {
  const accounts = [
    { id: 'cash', ref: R.cash, name: 'Cash', type: 'Cash', currency: 'XAF', currentBalance: 50000, archived: false },
    { id: 'momo', ref: R.momo, name: 'MoMo', type: 'Mobile Money', currency: 'XAF', currentBalance: 120000, archived: false },
    { id: 'save', ref: R.save, name: 'Savings', type: 'Savings Account', currency: 'XAF', currentBalance: 300000, archived: false },
    { id: 'unjustified', ref: UNACCOUNTED_REF, name: 'Unaccounted money', type: 'System', currency: 'XAF', currentBalance: 0, archived: false },
  ] as unknown as FirestoreAccount[];
  const categories = [
    { id: 'food', ref: R.food, name: 'Food', transactionType: 'Expense', archived: false, notes: '', group: null },
    { id: 'rent', ref: R.rent, name: 'Rent', transactionType: 'Expense', archived: false, notes: '', group: null },
    { id: 'salary', ref: R.salary, name: 'Salary', transactionType: 'Income', archived: false, notes: '', group: null },
  ] as unknown as FirestoreCategory[];
  const buckets = [
    { id: 'bills', ref: R.bills, name: 'Bills', type: 'Expense', kind: 'Fixed', archived: false, repeats: 'monthly', updatedAt: EXPORTED },
    { id: 'groc', ref: R.groc, name: 'Groceries', type: 'Expense', kind: 'Variable', archived: false, repeats: 'monthly', updatedAt: EXPORTED },
  ] as unknown as FirestoreBucket[];
  const items = [
    { id: 'rentItem', ref: R.rentItem, goalId: 'bills', name: 'Rent', amount: 150000, categoryId: 'rent', dueDate: at('2026-01-05', '00:00'), itemKind: 'payment', recurrence: { frequency: 'Monthly', interval: 1 }, notes: '', activeFrom: '2026-01', rank: 0 },
    { id: 'veg', ref: R.veg, goalId: 'groc', name: 'Vegetables', amount: 30000, categoryId: 'food', dueDate: null, itemKind: 'allowance', recurrence: { frequency: 'Monthly', interval: 1 }, notes: '', activeFrom: '2026-01', rank: 0 },
  ] as unknown as FirestoreBucketLineItem[];
  const transactions = [
    { id: 'tx1', ref: R.tx1, date: at('2026-11-03', '00:00'), occurredAt: at('2026-11-03', '10:15'), type: 'Expense', amount: 150000, accountId: 'momo', categoryId: 'rent', description: 'November rent', direction: 'Outflow', bucketItem: { bucketId: 'bills', itemId: 'rentItem' } },
    { id: 'tx2', ref: R.tx2, date: at('2026-11-10', '00:00'), occurredAt: at('2026-11-10', '18:40'), type: 'Expense', amount: 4500, accountId: 'cash', categoryId: 'food', description: 'Market', direction: 'Outflow' },
  ] as unknown as FirestoreTransaction[];
  const transfers = [
    { id: 'tr1', ref: R.tr1, date: at('2026-11-15', '00:00'), occurredAt: at('2026-11-15', '08:00'), amount: 20000, fromAccountId: 'momo', toAccountId: 'save', description: 'Save', kind: 'Wallet to savings', charges: 0 },
  ] as unknown as FirestoreTransfer[];
  const debts = [
    { id: 'debt', ref: R.debt, name: 'Paul', direction: 'owe', principalAmount: 80000, totalRepaid: 0, currentBalance: 80000, status: 'active', notes: '', updatedAt: EXPORTED },
  ] as unknown as FirestoreDebt[];
  return { accounts, categories, buckets, items, transactions, transfers, debts, retired: {} };
}

function exportOf(live: MoneyLive) {
  return buildMoneyExport({
    from: '2026-11', to: '2026-11', timeZone: TZ, currency: 'XAF', exportId: 'exp1', now: NOW, appliesFrom: '2026-12',
    ...live, figures: new Map([['rentItem', { planned: 150000, spent: 150000, left: 0 }]]),
  });
}
async function fileOf(live: MoneyLive) {
  const exp = exportOf(live);
  const wb = XLSX.read(new Uint8Array(await workbookBytes(exp.workbook)), { type: 'array', cellDates: false, raw: true });
  const sheets: Record<string, unknown[][]> = {};
  for (const name of wb.SheetNames) sheets[name] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' });
  return { sheets, snapshot: { sheets: exp.snapshot, from: '2026-11', to: '2026-11', appliesFrom: '2026-12' } };
}
const headerIndex = (rows: unknown[][], header: string) => (rows[0] as string[]).findIndex((h) => h.replace(/ \(read only\)$/, '') === header);
function setCell(sheets: Record<string, unknown[][]>, sheet: string, id: string, header: string, value: unknown) {
  const rows = sheets[sheet];
  const col = headerIndex(rows, header);
  assert.ok(col >= 0, `no ${header} on ${sheet}`);
  const row = rows.find((r, i) => i > 0 && r[0] === id);
  assert.ok(row, `no ${id} on ${sheet}`);
  row[col] = value;
}
function newRow(sheets: Record<string, unknown[][]>, sheet: string, cells: Record<string, unknown>) {
  const rows = sheets[sheet];
  const row = new Array((rows[0] as unknown[]).length).fill('');
  rows.push(row);
  for (const [h, v] of Object.entries(cells)) {
    const col = headerIndex(rows, h);
    assert.ok(col >= 0, `no ${h} on ${sheet}`);
    row[col] = v;
  }
}
function review(sheets: Record<string, unknown[][]>, live: MoneyLive, snapshot: Awaited<ReturnType<typeof fileOf>>['snapshot'] | null, choices?: MoneyChoices) {
  const read = readMoneyWorkbook(sheets);
  assert.ok(read.ok, read.ok ? '' : read.reason);
  return planMoneyImport({ file: read, live, snapshot, timeZone: TZ, currency: 'XAF', now: NOW }, choices);
}
const row = (rv: ReturnType<typeof review>, sheet: string, label: string) => rv.rows.find((r) => r.sheet === sheet && r.label === label)!;

/** A fake store: records every call; creates hand back ids. */
/** A fake store: records every call; creates hand back ids; `read` returns what `store` holds (kind:id). */
function fakeIO(failOn?: (op: string) => boolean, store: Map<string, Record<string, unknown>> = new Map()) {
  const calls: { op: string; args: unknown[] }[] = [];
  const logs: { key: string; status: string }[] = [];
  let n = 0;
  const rec = (op: string) => async (...args: unknown[]) => {
    calls.push({ op, args });
    if (failOn?.(op)) throw new Error(`refused ${op}`);
    if (op === 'writeTransaction') store.set(`transaction:${args[1]}`, { ...(args[2] as object) });
    return op.startsWith('create') ? `new-${++n}` : undefined;
  };
  const io = new Proxy({} as MoneyIO, {
    get(_t, name: string) {
      if (name === 'log') return async (s: MoneyStep, status: string) => void logs.push({ key: s.key, status });
      if (name === 'read') return async (r: { kind: string; id: string }) => store.get(`${r.kind}:${r.id}`) ?? null;
      return rec(name);
    },
  });
  return { io, calls, logs, store };
}

describe('Money export', () => {
  test('sheets, Lists, About and the Unaccounted wallet', async () => {
    const exp = exportOf(liveData());
    assert.equal(exp.workbook.fileName, 'dreda-money-2026-11.xlsx');
    const names = exp.workbook.sheets.map((s) => s.def.name);
    assert.deepEqual(names, ['Categories', 'Baskets', 'Basket items', 'Transactions', 'Debts', 'Wallets', 'Income use', 'Income trail']);
    const wallets = exp.workbook.sheets.find((s) => s.def.name === 'Wallets')!.rows;
    assert.ok(wallets.some((w) => w.id === UNACCOUNTED_REF && w.name === 'Unaccounted money'));
    const tx = exp.workbook.sheets.find((s) => s.def.name === 'Transactions')!.rows;
    assert.equal(tx.length, 3, 'two transactions and a transfer');
    assert.equal(tx.find((t) => t.id === R.tr1)!.type, 'Transfer');
    assert.equal(tx.find((t) => t.id === R.tr1)!.toWallet, 'Savings');
    assert.equal(tx.find((t) => t.id === R.tx2)!.unplanned, 'Yes');
    assert.equal(tx.find((t) => t.id === R.tx1)!.unplanned, 'No');
    assert.equal(tx.find((t) => t.id === R.tx1)!.time, '10:15');
    const about = Object.fromEntries(exp.workbook.about);
    assert.equal(about.Mode, 'Money');
    assert.equal(about['Applies from'], '2026-12');
    const items = exp.workbook.sheets.find((s) => s.def.name === 'Basket items')!.rows;
    assert.equal(items.find((i) => i.id === R.rentItem)!.dueDay, 5);
    assert.equal(items.find((i) => i.id === R.rentItem)!.kind, 'Payment');
  });

  test('a file sent back unchanged changes nothing (zero writes)', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    const rv = review(sheets, live, snapshot);
    const changing = rv.rows.filter((r) => r.kind !== 'unchanged');
    assert.deepEqual(changing.map((r) => `${r.sheet} ${r.label}: ${r.problems.join(' ')}${r.changes.map((c) => c.label).join(',')}`), []);
    assert.equal(buildMoneySteps(rv, live).steps.length, 0);
  });
});

describe('Money import: refusing the wrong file', () => {
  test('a Time file is refused with a way forward', () => {
    const r = readMoneyWorkbook({ About: [['Mode', 'Time']], Tasks: [['ID', 'Task']] });
    assert.deepEqual(r, { ok: false, reason: TIME_FILE });
  });
  test('a file with Time and Money sheets is refused', () => {
    const r = readMoneyWorkbook({ Tasks: [['ID', 'Task']], Transactions: [['ID', 'Date']] });
    assert.deepEqual(r, { ok: false, reason: MIXED_FILE });
  });
  test('the Time import still refuses a Money file', async () => {
    const { sheets } = await fileOf(liveData());
    assert.deepEqual(readTimeWorkbook(sheets), { ok: false, reason: MONEY_FILE });
  });
});

describe('Money import: review', () => {
  test('case 13: a basket item amount with Applies from next month keeps this month', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Basket items', R.rentItem, 'Amount', 175000);
    const rv = review(sheets, live, snapshot);
    const r = row(rv, 'items', 'Rent');
    assert.equal(r.kind, 'changed');
    assert.equal(r.appliesFrom, '2026-12');
    assert.ok(r.notes.some((n) => n.includes('from December 2026')), r.notes.join(' '));
    const { steps } = buildMoneySteps(rv, live);
    assert.equal(steps.length, 1);
    const s = steps[0];
    assert.equal(s.op, 'planItem');
    if (s.op !== 'planItem') return;
    assert.equal(s.month, '2026-12');
    assert.deepEqual(s.change, { amount: 175000 });
    assert.equal(s.current.recurring, true);
    // Undo puts back the month's own change (none before).
    assert.deepEqual(s.before, { 'changesFrom.2026-12': null, 'monthOverrides.2026-12': null });
  });

  test('Retire: the month before Applies from is the last month', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Basket items', R.veg, 'Action', 'Retire');
    setCell(sheets, 'Basket items', R.veg, 'Applies from', '2027-02');
    const rv = review(sheets, live, snapshot);
    const { steps } = buildMoneySteps(rv, live);
    assert.deepEqual(steps.map((s) => s.op), ['retireItem']);
    assert.equal((steps[0] as Extract<MoneyStep, { op: 'retireItem' }>).lastMonth, '2027-01');
  });

  test('Delete is refused for an item with payments', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Basket items', R.rentItem, 'Action', 'Delete');
    const r = row(review(sheets, live, snapshot), 'items', 'Rent');
    assert.equal(r.kind, 'look');
    assert.ok(r.problems.some((p) => p.includes('Retire it instead')));
  });

  test('the wallet rule: a new transaction needs one wallet, a savings account never pays an expense', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    newRow(sheets, 'Transactions', { Date: '20/11/2026', Type: 'Expense', Amount: 2000, Description: 'Bread', Category: 'Food' });
    newRow(sheets, 'Transactions', { Date: '21/11/2026', Type: 'Expense', Amount: 3000, Wallet: 'Savings', Description: 'Taxi', Category: 'Food' });
    newRow(sheets, 'Transactions', { Date: '22/11/2026', Type: 'Expense', Amount: 1000, 'Wallet ID': UNACCOUNTED_REF, Description: 'Unknown', Category: 'Food' });
    const rv = review(sheets, live, snapshot);
    assert.ok(row(rv, 'transactions', 'Bread').problems.some((p) => p.includes('one wallet')));
    assert.ok(row(rv, 'transactions', 'Taxi').problems.some((p) => p.includes('savings account')));
    const unk = row(rv, 'transactions', 'Unknown');
    assert.equal(unk.kind, 'new', unk.problems.join(' '));
    assert.deepEqual(unk.links.wallet, { id: 'unjustified' });
  });

  test('a transaction already in Dreda is a duplicate, never doubled', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    newRow(sheets, 'Transactions', { Date: '10/11/2026', Type: 'Expense', Amount: 4500, Wallet: 'Cash', Description: 'Market', Category: 'Food' });
    const rv = review(sheets, live, snapshot);
    const r = rv.rows.find((x) => x.sheet === 'transactions' && !x.ref)!;
    assert.ok(r.tags.includes('duplicate'));
    assert.equal(r.selected, false);
    assert.equal(buildMoneySteps(rv, live).steps.length, 0);
    // Ticked, it goes through: two identical fares on one day are both real.
    const { steps } = buildMoneySteps(rv, live, { ticked: { [r.key]: true }, conflictPick: {} });
    assert.deepEqual(steps.map((x) => x.op), ['createTransaction']);
  });

  test('two identical new transactions in one file are both added, each noting the other', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    for (let i = 0; i < 2; i++) newRow(sheets, 'Transactions', { Date: '20/11/2026', Type: 'Expense', Amount: 300, Wallet: 'Cash', Description: 'Bus fare', Category: 'Food' });
    const rv = review(sheets, live, snapshot);
    const fares = rv.rows.filter((x) => x.label === 'Bus fare');
    assert.deepEqual(fares.map((x) => [x.kind, x.selected]), [['new', true], ['new', true]]);
    assert.equal(buildMoneySteps(rv, live).steps.length, 2);
    // A note on each, never a block.
    const [a, b] = fares;
    assert.ok(a.notes.includes(`Same as row ${b.rowNumber} in this file.`), a.notes.join(' | '));
    assert.ok(b.notes.includes(`Same as row ${a.rowNumber} in this file.`), b.notes.join(' | '));
    assert.equal(a.problems.length + b.problems.length, 0);
    assert.ok(!a.tags.includes('duplicate'));
  });

  test('Undo of a deleted transaction puts back the same document and TX ID', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Transactions', R.tx2, 'Action', 'Delete');
    const rv = review(sheets, live, snapshot);
    const { steps } = buildMoneySteps(rv, live);
    assert.deepEqual(steps.map((x) => x.op), ['deleteTransaction']);
    const { io, calls } = fakeIO();
    const run = await runMoneySteps(steps, io);
    assert.deepEqual(calls.map((c) => [c.op, c.args[0]]), [['deleteTransaction', 'tx2']]);
    const { io: u, calls: uc } = fakeIO();
    const report = await undoMoneySteps(steps, run, u);
    assert.equal(report.undone, 1);
    const [op, id, tx, ref, saved] = [uc[0].op, ...uc[0].args] as [string, string, { accountId: string; amount: number }, string, Record<string, unknown>];
    assert.equal(op, 'restoreTransaction');
    assert.equal(id, 'tx2', 'the same document');
    assert.equal(ref, R.tx2, 'the same TX ID');
    assert.equal(tx.accountId, 'cash');
    assert.equal(tx.amount, 4500);
    assert.equal(saved.description, 'Market', 'every stored field comes back');
    assert.equal(saved.ref, R.tx2);
  });

  test('Undo leaves a transaction edited in Dreda after Apply and names it', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Transactions', R.tx2, 'Amount', 5200);
    setCell(sheets, 'Transactions', R.tx1, 'Description', 'Rent, November');
    const rv = review(sheets, live, snapshot);
    const { steps } = buildMoneySteps(rv, live);
    assert.equal(steps.length, 2);
    const store = new Map<string, Record<string, unknown>>();
    const { io } = fakeIO(undefined, store);
    const run = await runMoneySteps(steps, io);
    // Edited in Dreda after the import.
    store.set('transaction:tx2', { ...store.get('transaction:tx2'), amount: 6000 });
    const { io: u, calls: uc } = fakeIO(undefined, store);
    const report = await undoMoneySteps(steps, run, u);
    assert.equal(report.undone, 1);
    assert.deepEqual(report.kept.map((k) => [k.label, k.reason]), [['Market', 'Changed in Dreda since the import, so left as it is.']]);
    assert.deepEqual(uc.filter((c) => c.op === 'writeTransaction').map((c) => c.args[1]), ['tx1'], 'only the untouched one is put back');
  });

  test('Debts have no Action column: they are deleted in Dreda only', async () => {
    const exp = exportOf(liveData());
    const debts = exp.workbook.sheets.find((x) => x.def.name === 'Debts')!;
    assert.ok(!debts.def.columns.some((c) => c.key === 'action'));
    assert.ok(!('Debt action' in exp.workbook.lists));
    assert.ok(exp.workbook.instructions.includes('Debts are never deleted from this file'));
    assert.ok(!/Debts: Delete/.test(exp.workbook.instructions));
  });

  test('new basket, item and transaction in one file, linked by name', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    newRow(sheets, 'Categories', { Category: 'School', Type: 'Expense' });
    newRow(sheets, 'Baskets', { Basket: 'Education', Type: 'Expense', Kind: 'Fixed' });
    newRow(sheets, 'Basket items', { Basket: 'Education', Item: 'Fees', Category: 'School', Amount: 60000, 'Due day': 10 });
    newRow(sheets, 'Transactions', { Date: '12/11/2026', Time: '09:30', Type: 'Expense', Amount: 60000, Wallet: 'MoMo', Basket: 'Education', Item: 'Fees', Category: 'School', Description: 'Term fees' });
    const rv = review(sheets, live, snapshot);
    for (const label of ['School', 'Education', 'Fees', 'Term fees']) {
      const r = rv.rows.find((x) => x.label === label)!;
      assert.equal(r.kind, 'new', `${label}: ${r.problems.join(' ')}`);
    }
    const { steps } = buildMoneySteps(rv, live, undefined, () => 'tx-new');
    assert.deepEqual(steps.map((s) => s.op), ['createCategory', 'createBasket', 'createItem', 'createTransaction']);
    const store = new Map<string, Record<string, unknown>>();
    const { io, calls } = fakeIO(undefined, store);
    const run = await runMoneySteps(steps, io);
    assert.equal(run.failed.length, 0);
    const item = calls.find((c) => c.op === 'createItem')!;
    assert.equal(item.args[0], 'new-2', 'the item goes in the basket created just before');
    assert.equal(item.args[2], 'new-1', 'with the category created first');
    const tx = calls.find((c) => c.op === 'writeTransaction')!;
    assert.deepEqual((tx.args[2] as { bucketItem: unknown }).bucketItem, { bucketId: 'new-2', itemId: 'new-3' });
    assert.equal((tx.args[2] as { time: string }).time, '09:30');

    const { io: undoIO, calls: undoCalls } = fakeIO(undefined, store);
    const report = await undoMoneySteps(steps, run, undoIO);
    assert.equal(report.undone, 4);
    assert.deepEqual(undoCalls.map((c) => c.op), ['deleteTransaction', 'deleteItem', 'deleteBasket', 'updateCategory']);
  });

  test('a row pointing at a new record that is not ticked waits', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    newRow(sheets, 'Baskets', { Basket: 'Travel', Type: 'Expense', Kind: 'Variable' });
    newRow(sheets, 'Basket items', { Basket: 'Travel', Item: 'Bus', Category: 'Food', Amount: 5000 });
    const rv = review(sheets, live, snapshot);
    const basket = rv.rows.find((r) => r.label === 'Travel')!;
    const { steps, summary } = buildMoneySteps(rv, live, { ticked: { [basket.key]: false }, conflictPick: {} });
    assert.equal(steps.length, 0);
    assert.equal(summary.waiting.length, 1);
  });

  test('debt amount changes need a look; notes go through', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Debts', R.debt, 'Amount', 90000);
    let r = row(review(sheets, live, snapshot), 'debts', 'Paul');
    assert.equal(r.kind, 'look');
    setCell(sheets, 'Debts', R.debt, 'Amount', 80000);
    setCell(sheets, 'Debts', R.debt, 'Notes', 'Pay by March');
    const rv = review(sheets, live, snapshot);
    r = row(rv, 'debts', 'Paul');
    assert.equal(r.kind, 'changed', r.problems.join(' '));
    assert.deepEqual(buildMoneySteps(rv, live).steps.map((s) => s.op), ['updateDebt']);
  });

  test('editing a transaction amount and undoing it puts the old values back', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Transactions', R.tx2, 'Amount', 5200);
    const rv = review(sheets, live, snapshot);
    const { steps } = buildMoneySteps(rv, live);
    assert.deepEqual(steps.map((s) => s.op), ['updateTransaction']);
    const store = new Map<string, Record<string, unknown>>();
    const { io, calls } = fakeIO(undefined, store);
    const run = await runMoneySteps(steps, io);
    assert.equal((calls[0].args[2] as { amount: number }).amount, 5200);
    const { io: u, calls: uc } = fakeIO(undefined, store);
    await undoMoneySteps(steps, run, u);
    assert.equal((uc[0].args[2] as { amount: number; accountId: string; day: string }).amount, 4500);
    assert.equal((uc[0].args[2] as { accountId: string }).accountId, 'cash');
  });

  test('a failed step is listed and the rest go on', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Debts', R.debt, 'Notes', 'x');
    setCell(sheets, 'Transactions', R.tx2, 'Description', 'Market day');
    const rv = review(sheets, live, snapshot);
    const { steps } = buildMoneySteps(rv, live);
    const { io } = fakeIO((op) => op === 'updateDebt');
    const run = await runMoneySteps(steps, io);
    assert.equal(run.failed.length, 1);
    assert.equal(run.done.length, 1);
  });

  test('renamed columns get suggestions (Amount as Value, Wallet as Account)', async () => {
    const { sheets } = await fileOf(liveData());
    const rows = sheets['Transactions'];
    rows[0][headerIndex(rows, 'Amount')] = 'Value';
    rows[0][headerIndex(rows, 'Wallet')] = 'Account';
    const read = readMoneyWorkbook(sheets);
    assert.ok(read.ok);
    const qs = columnQuestions(read, sheets, {});
    const byHeader = Object.fromEntries(qs.map((q) => [q.header, q.suggested]));
    assert.equal(byHeader.Value, 'amount');
    assert.equal(byHeader.Account, 'wallet');
  });
});

describe('CSV zip and Copy for AI', () => {
  test('CSV fields: commas, quotes, line breaks and formula starts', () => {
    assert.equal(csvField('Market'), 'Market');
    assert.equal(csvField('Rent, November'), '"Rent, November"');
    assert.equal(csvField('Say "hi"'), '"Say ""hi"""');
    assert.equal(csvField('a\nb'), '"a\nb"');
    assert.equal(csvField('=SUM(A1)'), "'=SUM(A1)");
    assert.equal(csvField('-4500'), '-4500', 'a negative number stays a number');
  });

  test('crc32 matches the standard check value', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  });

  test('the zip opens and holds about.csv and one CSV per sheet', async () => {
    const exp = exportOf(liveData());
    const files = workbookCsvFiles(exp.workbook);
    const names = files.map((f) => f.name);
    assert.equal(names[0], 'about.csv');
    assert.ok(names.includes('basket-items.csv'));
    assert.ok(names.includes('transactions.csv'));
    assert.equal(zipFileName(exp.workbook), exp.workbook.fileName.replace('.xlsx', '-csv.zip'));
    const zip = await JSZip.loadAsync(zipBytes(files));
    assert.deepEqual(Object.keys(zip.files), names);
    const about = (await zip.file('about.csv')!.async('string')).replace(/^\uFEFF/, '');
    assert.ok(about.startsWith('Field,Value\r\nMode,Money'));
    const tx = (await zip.file('transactions.csv')!.async('string')).replace(/^\uFEFF/, '');
    const head = tx.split('\r\n')[0];
    assert.ok(head.startsWith('ID'));
    assert.ok(tx.includes('Market'));
  });

  test('Copy for AI: instructions, About, Lists and every sheet as a table', () => {
    const exp = exportOf(liveData());
    const text = workbookAsText(exp.workbook);
    assert.ok(text.includes('## Instructions for AI'));
    assert.ok(text.includes(exp.workbook.instructions.split('\n')[0]));
    for (const sh of exp.workbook.sheets) assert.ok(text.includes(`## ${sh.def.name}`), sh.def.name);
    assert.match(text, /\| ID \|/);
    assert.ok(text.includes('Market'));
    assert.ok(/Export ID/.test(text), 'the export ID travels with the text');
  });
});

describe('Export snapshot size', () => {
  /** 3,000 transactions over the 24 months to November 2026, plus the usual records. */
  function longLive(): MoneyLive {
    const live = liveData();
    const body = (n: number) => Array.from({ length: 5 }, (_, i) => ALPHABET[Math.floor(n / ALPHABET.length ** i) % ALPHABET.length]).join('');
    const extra = Array.from({ length: 3000 }, (_, n) => {
      const month = n % 24; // December 2024 to November 2026
      const y = 2024 + Math.floor((11 + month) / 12);
      const m = ((11 + month) % 12) + 1;
      const day = String((n % 28) + 1).padStart(2, '0');
      const date = `${y}-${String(m).padStart(2, '0')}-${day}`;
      return {
        id: `long${n}`, ref: ref('TX', body(n + 100)), date: at(date, '00:00'), occurredAt: at(date, '12:30'), type: 'Expense', amount: 1000 + (n % 50) * 250,
        accountId: n % 2 ? 'cash' : 'momo', categoryId: 'food', description: `Lunch at the canteen near the office, ticket ${n}`, direction: 'Outflow',
        bucketItem: { bucketId: 'groc', itemId: 'veg' }, updatedAt: EXPORTED,
      };
    }) as unknown as FirestoreTransaction[];
    return { ...live, transactions: [...live.transactions, ...extra] };
  }
  const exportLong = (live: MoneyLive) =>
    buildMoneyExport({ from: '2024-12', to: '2026-11', timeZone: TZ, currency: 'XAF', exportId: 'long', now: NOW, appliesFrom: '2026-12', ...live, figures: new Map() });

  test('a 24-month export of 3,000 transactions is kept in pages under 1 MiB, and conflicts still work', async () => {
    const live = longLive();
    const exp = exportLong(live);
    assert.equal(exp.snapshot.transactions.length, 3003, '3,000 + the two transactions and the transfer');
    const whole = firestoreSize(exp.snapshot);
    // About 880 KB unpaged: one document would sit just under 1 MiB, and a
    // few hundred more rows (or longer descriptions) would pass it.
    assert.ok(whole > PART_LIMIT, `big enough to be paged (${whole} bytes)`);

    const packed = packSnapshot(exp.snapshot);
    assert.deepEqual(packed.sheets, {}, 'the export document keeps no rows');
    assert.ok(packed.parts.length >= 3);
    for (const p of packed.parts) assert.ok(firestoreSize(p) <= PART_LIMIT && firestoreSize(p) < 1_048_576, `page ${p.sheet} ${p.index}: ${firestoreSize(p)}`);
    const docFields = { mode: 'money', schema: 'dreda-money/1', week: null, range: 'December 2024 to November 2026', from: '2024-12', to: '2026-11', appliesFrom: '2026-12', timeZone: TZ, counts: exp.counts, sheets: packed.sheets, parts: packed.parts.length };
    assert.ok(firestoreSize(docFields) < 10_000);
    const back = unpackSnapshot(packed.sheets, [...packed.parts].reverse());
    assert.deepEqual(back, exp.snapshot, 'pages read in any order give the same snapshot');

    // Conflicts through the paged snapshot: one transaction changed in both
    // Dreda and the file, one changed only in Dreda (kept), one only in the file.
    const wb = XLSX.read(new Uint8Array(await workbookBytes(exp.workbook)), { type: 'array', cellDates: false, raw: true });
    const sheets: Record<string, unknown[][]> = {};
    for (const name of wb.SheetNames) sheets[name] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' });
    const [a, b, c] = [live.transactions[10], live.transactions[1500], live.transactions[2900]];
    setCell(sheets, 'Transactions', a.ref!, 'Amount', 9999);
    setCell(sheets, 'Transactions', c.ref!, 'Amount', 7777);
    const changed = { ...live, transactions: live.transactions.map((t) => (t.id === a.id ? { ...t, amount: 8888 } : t.id === b.id ? { ...t, amount: 6666 } : t)) };
    const rv = review(sheets, changed, { sheets: back, from: '2024-12', to: '2026-11', appliesFrom: '2026-12' });
    const of = (t: FirestoreTransaction) => rv.rows.find((r) => r.sheet === 'transactions' && r.ref === t.ref)!;
    assert.deepEqual(of(a).conflicts.map((x) => x.key), ['amount'], 'changed in both: a conflict');
    assert.equal(of(b).changes.length, 0, 'changed only in Dreda: Dreda kept, no change');
    assert.equal(of(b).conflicts.length, 0);
    assert.equal(of(c).changes.length, 1, 'changed only in the file: a change');
    assert.equal(of(c).conflicts.length, 0);
  });

  test('a short export stays in one document', () => {
    const exp = exportOf(liveData());
    const packed = packSnapshot(exp.snapshot);
    assert.equal(packed.parts.length, 0);
    assert.equal(packed.sheets, exp.snapshot);
  });
});

describe('Paid from line (brief "income links", 7 Dec 2026, Part 8)', () => {
  function withSalary() {
    const live = liveData();
    const salaryRef = ref('BI', 'SAKR2');
    live.buckets.push({ id: 'pay', ref: ref('BK', 'PAYBK'), name: 'Income', type: 'Income', kind: 'Fixed', archived: false, repeats: 'monthly', updatedAt: EXPORTED } as never);
    live.items.push({ id: 'salaryLine', ref: salaryRef, goalId: 'pay', name: 'Salary', amount: 400000, categoryId: 'salary', dueDate: at('2026-01-25', '00:00'), recurrence: { frequency: 'Monthly', interval: 1 }, notes: '', activeFrom: '2026-01', rank: 0 } as never);
    return { live, salaryRef };
  }

  test('exports Paid from line ID, Paid from line and Split; the instructions say how to link', async () => {
    const { live, salaryRef } = withSalary();
    (live.items.find((i) => i.id === 'rentItem') as { funding?: unknown }).funding = [{ lineId: 'salaryLine', amount: null }];
    (live.items.find((i) => i.id === 'veg') as { funding?: unknown }).funding = [{ lineId: 'salaryLine', amount: 10000 }, { lineId: 'other', amount: null }];
    const { sheets } = await fileOf(live);
    const items = sheets['Basket items'];
    const rent = items.find((r) => r[0] === R.rentItem)!;
    const veg = items.find((r) => r[0] === R.veg)!;
    assert.equal(rent[headerIndex(items, 'Paid from line ID')], salaryRef);
    assert.equal(rent[headerIndex(items, 'Paid from line')], 'Salary');
    assert.equal(rent[headerIndex(items, 'Split')], '');
    assert.equal(veg[headerIndex(items, 'Split')], 'Yes');
    assert.ok(headerIndex(sheets['Transactions'], 'Paid from line ID') >= 0);
    const about = JSON.stringify(sheets);
    assert.ok(about.includes("Link each basket item to the income line that pays for it, using the line's ID from the Basket items of the Income baskets,"));
    assert.ok(about.includes('or to a loan you owe, using its ID from Debts.'));
  });

  test('a Paid from line ID on an item links it from Applies from; undo puts the month back', async () => {
    const { live, salaryRef } = withSalary();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Basket items', R.rentItem, 'Paid from line ID', salaryRef);
    const rv = review(sheets, live, snapshot);
    const r = row(rv, 'items', 'Rent');
    assert.deepEqual(r.problems, []);
    assert.ok(r.notes.some((n) => n.includes('Paid from Salary from December 2026')), r.notes.join(' '));
    const { steps } = buildMoneySteps(rv, live);
    const s = steps.find((x) => x.key.endsWith(':funding'))!;
    assert.equal(s.op, 'updateItem');
    if (s.op !== 'updateItem') return;
    assert.deepEqual(s.patch['changesFrom.2026-12'], { funding: [{ lineId: 'salaryLine', amount: null }] });
    assert.deepEqual(s.before, { 'changesFrom.2026-12': null, 'fundingOverrides.2026-12': null });
  });

  test('a loan you owe (DB-) can pay for an item; one owed to you cannot', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Basket items', R.rentItem, 'Paid from line ID', R.debt);
    const rv = review(sheets, live, snapshot);
    const r = row(rv, 'items', 'Rent');
    assert.deepEqual(r.problems, []);
    assert.ok(r.notes.some((n) => n.includes('Paid from Paul (loan) from December 2026')), r.notes.join(' '));
    const s = buildMoneySteps(rv, live).steps.find((x) => x.key.endsWith(':funding'))!;
    if (s.op !== 'updateItem') return assert.fail(s.op);
    assert.deepEqual(s.patch['changesFrom.2026-12'], { funding: [{ debtId: 'debt', amount: null }] });

    const owed = liveData();
    owed.debts = owed.debts.map((d) => ({ ...d, direction: 'owed' as const }));
    const file = await fileOf(owed);
    setCell(file.sheets, 'Basket items', R.rentItem, 'Paid from line ID', R.debt);
    const refused = row(review(file.sheets, owed, file.snapshot), 'items', 'Rent');
    assert.ok(refused.problems.some((p) => p.includes('while you owe it')), refused.problems.join(' '));
  });

  test('a line ID that is not an income line is refused', async () => {
    const { live } = withSalary();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Basket items', R.rentItem, 'Paid from line ID', R.veg);
    const r = row(review(sheets, live, snapshot), 'items', 'Rent');
    assert.ok(r.problems.some((p) => p.startsWith('Paid from line ID')), r.problems.join(' '));
  });
});
