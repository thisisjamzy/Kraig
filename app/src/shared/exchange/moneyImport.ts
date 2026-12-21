// The Money file import's review (brief 3 Dec 2026, data workflow, 3 and
// 4, Money): matching by ID, the diff against Dreda and the export's
// snapshot, conflicts, duplicates, the single wallet rule, plan changes
// from Applies from, and the starting selection. moneyApply.ts turns the
// ticked rows into writes made through the app's own Money functions.
//
// Rules on top of the Time import's (timeImport.ts):
//   - A pair of columns (Wallet ID, Wallet) resolves by ID, then by name.
//     The ID wins; a name that disagrees is a note. Wallets are never
//     created; categories, baskets and items can be new rows elsewhere in
//     the same file.
//   - Anything that would move money outside the ledger's own rules needs
//     a look: a debt's amount, direction, due date or status (change them
//     on the debt), a debt payment, an item moved between baskets, a
//     transaction turned into a transfer or back.
//   - A new transaction matching one already in Dreda is a Duplicate: same
//     wallet, type, amount (to the cent), day in the user's zone and
//     description (case and spaces ignored); a transfer, same from wallet,
//     amount, day and description. It starts unticked, so a file sent back
//     twice never doubles the money; ticking it adds it (two identical fares
//     on one day). Identical new rows within the file are both added, each
//     with the note "Same as row N in this file." (a note, not a block).
//
// Pure.

import { storedFundingIn } from '@/src/shared/budget/funding';
import { snapshotIndex } from './snapshotStore';
import type { FirestoreAccount, FirestoreBucket, FirestoreBucketLineItem, FirestoreCategory, FirestoreDebt, FirestoreTransaction, FirestoreTransfer } from '@/src/shared/firestore/types';
import { parseRef, refProblemText } from '@/src/shared/refs/format';
import { isNear, normalizeName } from '@/src/shared/import/taskList';
import { dateText, localInstant, localParts, readDate } from './dateTime';
import { prefixFits, type FileRead, type ReadRow, type ReadSheet } from './readWorkbook';
import { BASKET_ITEMS_SHEET, BASKETS_SHEET, CATEGORIES_SHEET, DEBTS_SHEET, MONEY_LISTS, TRANSACTIONS_SHEET } from './schema/money';
import { CLEAR, type ColumnDef, type SheetDef } from './schema/types';
import { buildMoneyExport, MONEY_SHEET_KEYS, monthLabel, nextMonth, UNACCOUNTED_ID, UNACCOUNTED_REF } from './moneyExport';
import { canonOf, readCell, shown, type Canon, type Change, type FieldConflict, type Tag } from './timeImport';

export type MoneySheetKey = 'categories' | 'baskets' | 'items' | 'transactions' | 'debts';
export type MoneyKind = 'category' | 'basket' | 'item' | 'transaction' | 'transfer' | 'debt';

/** A record an import row points at: an existing id, or a new row's key in the same file. */
export type Ref = { id: string } | { newKey: string };

export interface MoneyRow {
  /** "transactions:12" */
  key: string;
  sheet: MoneySheetKey;
  rowNumber: number;
  label: string;
  ref: string | null;
  kind: 'new' | 'changed' | 'unchanged' | 'look';
  tags: Tag[];
  changes: Change[];
  problems: string[];
  softLook: string | null;
  notes: string[];
  conflicts: FieldConflict[];
  duplicate: { what: 'self'; ref: string; name: string; id: string } | null;
  action: string | null;
  /** The record it updates. A basket item carries its basket's id. */
  target: { kind: MoneyKind; id: string; bucketId?: string } | null;
  /** The file's canonical values for the fields it changes (or sets, on a new row). */
  values: Record<string, Canon>;
  /** Resolved parents: category, basket, item, wallet, to wallet. */
  links: Partial<Record<'category' | 'basket' | 'item' | 'wallet' | 'toWallet', Ref | null>>;
  /** A basket item's plan change (or Retire) applies from this month. */
  appliesFrom: string | null;
  /** A new row's own key, for rows that point at it. */
  creates: string | null;
  selectable: boolean;
  selected: boolean;
  /** Kept so the review's widgets can share the Time row's shape. */
  block: null;
  oldBlock: null;
}

export interface MoneyLive {
  accounts: FirestoreAccount[];
  categories: FirestoreCategory[];
  buckets: FirestoreBucket[];
  items: FirestoreBucketLineItem[];
  transactions: FirestoreTransaction[];
  transfers: FirestoreTransfer[];
  debts: FirestoreDebt[];
  retired: Record<string, Date | null>;
}

export interface MoneySnapshot {
  sheets: Record<string, { id: string; values: Record<string, unknown> }[]>;
  from?: string | null;
  to?: string | null;
  appliesFrom?: string | null;
}

export interface MoneyImportInput {
  file: Extract<FileRead, { ok: true }>;
  live: MoneyLive;
  snapshot: MoneySnapshot | null;
  timeZone: string;
  currency: string;
  now: Date;
}

export interface MoneyReview {
  from: string;
  to: string;
  appliesFrom: string;
  timeZone: string;
  notes: string[];
  rows: MoneyRow[];
}

export interface MoneyChoices {
  duplicates: Record<string, 'existing' | 'new'>;
}
export const NO_MONEY_CHOICES: MoneyChoices = { duplicates: {} };

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const SHEET_OF: Record<string, MoneySheetKey> = MONEY_SHEET_KEYS as Record<string, MoneySheetKey>;
const DEFS: Record<MoneySheetKey, SheetDef> = { categories: CATEGORIES_SHEET, baskets: BASKETS_SHEET, items: BASKET_ITEMS_SHEET, transactions: TRANSACTIONS_SHEET, debts: DEBTS_SHEET };
/** Parent pairs: the ID column, its name column, what it points at. */
const PAIRS: Record<MoneySheetKey, { link: keyof MoneyRow['links']; id: string; name: string; label: string }[]> = {
  categories: [],
  baskets: [],
  items: [
    { link: 'basket', id: 'basketId', name: 'basket', label: 'Basket' },
    { link: 'category', id: 'categoryId', name: 'category', label: 'Category' },
  ],
  transactions: [
    { link: 'wallet', id: 'walletId', name: 'wallet', label: 'Wallet' },
    { link: 'toWallet', id: 'toWalletId', name: 'toWallet', label: 'To wallet' },
    { link: 'item', id: 'itemId', name: 'item', label: 'Item' },
    { link: 'category', id: 'categoryId', name: 'category', label: 'Category' },
  ],
  debts: [],
};
const PAIR_KEYS = new Set(Object.values(PAIRS).flatMap((ps) => ps.flatMap((p) => [p.id, p.name])));

const monthBefore = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const thisMonth = (now: Date, tz: string) => localParts(now, tz).date.slice(0, 7);

export function planMoneyImport(input: MoneyImportInput, choices: MoneyChoices = NO_MONEY_CHOICES): MoneyReview {
  const { file, live, timeZone } = input;
  const notes: string[] = [];
  const todayIso = localParts(input.now, timeZone).date;
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const today = { y: ty, m: tm, d: td };
  const read = (col: ColumnDef, v: unknown) => readCell(col, v, today, MONEY_LISTS);
  const canon = (col: ColumnDef, v: unknown) => canonOf(col, v, today, MONEY_LISTS);

  // The range and Applies from: the file's About, else the export's.
  const month = (v: string | undefined | null) => (v && /^\d{4}-\d{2}$/.test(v) ? v : null);
  const to = month(file.about.To) ?? month(input.snapshot?.to) ?? thisMonth(input.now, timeZone);
  const from = month(file.about.From) ?? month(input.snapshot?.from) ?? to;
  const appliesFrom = month(file.about['Applies from']) ?? month(input.snapshot?.appliesFrom) ?? nextMonth(to);
  if (!file.hasAbout) notes.push('This file has no About sheet, so it was read as a Money file from its sheets and IDs.');

  // Every live record as the export writes it, by ref (every month).
  const liveAll = buildMoneyExport({
    from: '0000-01', to: '9999-12', timeZone, currency: input.currency, exportId: '', now: input.now, appliesFrom,
    accounts: live.accounts, categories: live.categories, buckets: live.buckets, items: live.items,
    transactions: live.transactions, transfers: live.transfers, debts: live.debts, figures: new Map(),
  });
  const liveRows = new Map<string, Map<string, Record<string, unknown>>>();
  for (const s of liveAll.workbook.sheets) {
    const key = SHEET_OF[s.def.name];
    if (key) liveRows.set(key, new Map(s.rows.filter((r) => r.id).map((r) => [String(r.id), r])));
  }
  const snapIndex = snapshotIndex(input.snapshot?.sheets as Parameters<typeof snapshotIndex>[0]);
  const snapshotRow = (sheet: MoneySheetKey, ref: string) => snapIndex(sheet, ref) as Record<string, unknown> | null;

  // Records by ref, archived ones included (they need a look, not a create).
  const byRef = <T extends { ref?: string | null }>(xs: T[]) => new Map(xs.filter((x) => x.ref).map((x) => [x.ref as string, x]));
  const accountByRef = byRef(live.accounts);
  const categoryByRef = byRef(live.categories);
  const bucketByRef = byRef(live.buckets);
  const itemByRef = byRef(live.items);
  const txByRef = byRef(live.transactions);
  const transferByRef = byRef(live.transfers);
  const debtByRef = byRef(live.debts);

  const rows: MoneyRow[] = [];
  const idCount = new Map<string, number>();
  const newByName: Record<'category' | 'basket' | 'item', Map<string, MoneyRow>> = { category: new Map(), basket: new Map(), item: new Map() };

  const baseRow = (sheet: MoneySheetKey, r: ReadRow, label: string): MoneyRow => ({
    key: `${sheet}:${r.rowNumber}`, sheet, rowNumber: r.rowNumber, label, ref: null, kind: 'unchanged', tags: [], changes: [], problems: [], softLook: null,
    notes: [], conflicts: [], duplicate: null, action: null, target: null, values: {}, links: {}, appliesFrom: null, creates: null, selectable: false, selected: false, block: null, oldBlock: null,
  });

  function readId(def: SheetDef, r: ReadRow, row: MoneyRow): string | null {
    const raw = text(r.cells.id);
    if (!raw) return null;
    const p = parseRef(raw);
    if (!p.ok) {
      row.problems.push(refProblemText(p.problem));
      return null;
    }
    row.ref = p.ref;
    idCount.set(`${def.name}|${p.ref}`, (idCount.get(`${def.name}|${p.ref}`) ?? 0) + 1);
    if (!prefixFits(def, p.ref)) {
      row.problems.push(`This ID (${p.ref}) does not belong on the ${def.name} sheet.`);
      return null;
    }
    return p.ref;
  }
  function missing(row: MoneyRow, ref: string) {
    const when = live.retired[ref];
    if (when) row.problems.push(`This was deleted on ${dateText(localParts(when, timeZone).date).slice(0, 5)}.`);
    else row.problems.push('This ID is not in your Dreda.');
  }
  /** The row's cells read; problems on the row. */
  function cellsOf(def: SheetDef, r: ReadRow, row: MoneyRow) {
    const out: Record<string, { blank: true } | { blank: false; value: Canon }> = {};
    for (const col of def.columns) {
      if (col.readOnly || col.key === 'id') continue;
      const v = read(col, r.cells[col.key]);
      if ('problem' in v) {
        row.problems.push(v.problem);
        out[col.key] = { blank: true };
      } else out[col.key] = v.blank ? { blank: true } : { blank: false, value: v.value };
    }
    return out;
  }
  const val = (cells: ReturnType<typeof cellsOf>, key: string): Canon | undefined => {
    const c = cells[key];
    return c && !c.blank ? c.value : undefined;
  };

  /** The fields a row changes on an existing record, with conflicts (the Time import's rule). */
  function diff(sheet: MoneySheetKey, r: ReadRow, row: MoneyRow, cells: ReturnType<typeof cellsOf>, ref: string, updatedAt: Date | null) {
    const def = DEFS[sheet];
    const liveRow = liveRows.get(sheet)?.get(ref) ?? {};
    const snap = snapshotRow(sheet, ref);
    let late = false;
    if (!snap && updatedAt) {
      const last = readDate(r.readOnly.lastChanged, today);
      if (last.ok && last.date) late = updatedAt.getTime() - localInstant(last.date, last.time ?? '00:00', timeZone).getTime() > 60_000;
    }
    for (const col of def.columns) {
      // Paid from line (the name) only explains its ID column.
      if (col.readOnly || col.key === 'id' || col.key === 'action' || col.key === 'appliesFrom' || col.key === 'paidFromLine' || PAIR_KEYS.has(col.key)) continue;
      const fileValue = val(cells, col.key);
      if (fileValue === undefined) continue;
      const now = canon(col, liveRow[col.key]);
      if (fileValue === now) continue;
      if (snap) {
        const before = canon(col, snap[col.key]);
        if (fileValue === before) continue; // only Dreda moved: keep Dreda
        if (now !== before) row.conflicts.push({ key: col.key, label: col.header, dreda: shown(col, now), file: shown(col, fileValue) });
      } else if (late) row.conflicts.push({ key: col.key, label: col.header, dreda: shown(col, now), file: shown(col, fileValue) });
      row.values[col.key] = fileValue;
      row.changes.push({ key: col.key, label: col.header, from: shown(col, now), to: fileValue === '' ? 'empty' : shown(col, fileValue) });
    }
  }

  // ---- Parents: by ID, else by name --------------------------------------
  function findParent(row: MoneyRow, pair: (typeof PAIRS)[MoneySheetKey][number], r: ReadRow, scope: { bucket?: Ref | null; type?: string | null }): Ref | null | undefined {
    const idRaw = text(r.cells[pair.id]);
    const name = text(r.cells[pair.name]);
    if (idRaw && idRaw.toUpperCase() !== CLEAR) {
      const p = parseRef(idRaw);
      if (!p.ok) {
        row.problems.push(`${pair.label} ID: ${refProblemText(p.problem)}`);
        return undefined;
      }
      const found = pair.link === 'wallet' || pair.link === 'toWallet'
        ? p.ref === UNACCOUNTED_REF ? { id: UNACCOUNTED_ID, name: 'Unaccounted money' } : accountByRef.get(p.ref)
        : pair.link === 'category' ? categoryByRef.get(p.ref)
        : pair.link === 'basket' ? bucketByRef.get(p.ref)
        : itemByRef.get(p.ref);
      if (!found) {
        row.problems.push(`${pair.label} ID ${p.ref} is not in your Dreda.`);
        return undefined;
      }
      if (name && normalizeName(name) !== normalizeName(found.name)) row.notes.push(`${pair.label} name did not match; used ${found.name}.`);
      return { id: found.id };
    }
    if (idRaw.toUpperCase() === CLEAR || (!idRaw && name.toUpperCase() === CLEAR)) return null;
    if (!name) return undefined; // blank: no change
    const n = normalizeName(name);
    if (pair.link === 'wallet' || pair.link === 'toWallet') {
      if (n === normalizeName('Unaccounted money')) return { id: UNACCOUNTED_ID };
      const hit = live.accounts.find((a) => !a.archived && a.id !== UNACCOUNTED_ID && normalizeName(a.name) === n);
      if (hit) return { id: hit.id };
      row.problems.push(`${pair.label}: there is no wallet called ${name}. Use a wallet from the Wallets sheet.`);
      return undefined;
    }
    if (pair.link === 'category') {
      const hits = live.categories.filter((c) => !c.archived && normalizeName(c.name) === n);
      const hit = hits.find((c) => !scope.type || c.transactionType === scope.type) ?? hits[0];
      if (hit) return { id: hit.id };
      const inFile = newByName.category.get(n);
      if (inFile) return { newKey: inFile.key };
      row.problems.push(`${pair.label}: there is no category called ${name}. Add it on the Categories sheet.`);
      return undefined;
    }
    if (pair.link === 'basket') {
      const hit = live.buckets.find((b) => !b.archived && normalizeName(b.name) === n);
      if (hit) return { id: hit.id };
      const inFile = newByName.basket.get(n);
      if (inFile) return { newKey: inFile.key };
      row.problems.push(`${pair.label}: there is no basket called ${name}. Add it on the Baskets sheet.`);
      return undefined;
    }
    // An item, within its basket when the row names one.
    const basket = scope.bucket;
    const hit = live.items.find((i) => normalizeName(i.name) === n && (!basket || ('id' in basket && i.goalId === basket.id)) && !i.retiredAfter);
    if (hit) return { id: hit.id };
    const inFile = newByName.item.get(n);
    if (inFile) return { newKey: inFile.key };
    row.problems.push(`${pair.label}: there is no item called ${name}${basket ? ' in that basket' : ''}. Add it on the Basket items sheet.`);
    return undefined;
  }
  const refName = (ref: Ref | null | undefined, kind: 'category' | 'basket' | 'item' | 'wallet'): string => {
    if (!ref) return 'none';
    if ('newKey' in ref) return rows.find((x) => x.key === ref.newKey)?.label ?? 'new';
    if (kind === 'wallet') return ref.id === UNACCOUNTED_ID ? 'Unaccounted money' : (live.accounts.find((a) => a.id === ref.id)?.name ?? '?');
    if (kind === 'category') return live.categories.find((c) => c.id === ref.id)?.name ?? '?';
    if (kind === 'basket') return live.buckets.find((b) => b.id === ref.id)?.name ?? '?';
    return live.items.find((i) => i.id === ref.id)?.name ?? '?';
  };
  /** A parent the file changes on an existing record. */
  function parentChange(row: MoneyRow, link: keyof MoneyRow['links'], label: string, next: Ref | null | undefined, current: string | null, kind: 'category' | 'basket' | 'item' | 'wallet') {
    if (next === undefined) return;
    const same = next === null ? !current : 'id' in next && next.id === current;
    row.links[link] = next;
    if (same) return;
    row.changes.push({ key: link, label, from: current ? refName({ id: current }, kind) : 'none', to: refName(next, kind) });
  }

  const sheetOf = (key: MoneySheetKey): ReadSheet | undefined => file.sheets.find((s) => SHEET_OF[s.def.name] === key);
  const actionOf = (cells: ReturnType<typeof cellsOf>) => val(cells, 'action') || null;

  // ---- Categories ----------------------------------------------------------
  for (const r of sheetOf('categories')?.rows ?? []) {
    const def = CATEGORIES_SHEET;
    const row = baseRow('categories', r, text(r.cells.name) || 'Category');
    const cells = cellsOf(def, r, row);
    const ref = readId(def, r, row);
    row.action = actionOf(cells);
    if (ref) {
      const c = categoryByRef.get(ref);
      if (!c) missing(row, ref);
      else {
        row.target = { kind: 'category', id: c.id };
        row.label = c.name;
        if (c.archived && !row.action) row.problems.push('This category is archived in Dreda. Restore it there first.');
        diff('categories', r, row, cells, ref, null);
      }
    } else if (!text(r.cells.id) && !row.problems.length) {
      const name = val(cells, 'name');
      const type = val(cells, 'type');
      if (!name) row.problems.push('A new category needs a name.');
      if (!type) row.problems.push('A new category needs a Type: Expense, Income or Savings.');
      if (name && type) {
        row.values = { name, type };
        const same = live.categories.find((c) => !c.archived && c.transactionType === type && normalizeName(c.name) === normalizeName(name));
        const sameInFile = newByName.category.get(normalizeName(name));
        if (same) row.duplicate = { what: 'self', ref: same.ref ?? '', name: same.name, id: same.id };
        else if (sameInFile) row.duplicate = { what: 'self', ref: '', name: `${sameInFile.label} (row ${sameInFile.rowNumber})`, id: sameInFile.key };
        else {
          row.creates = row.key;
          newByName.category.set(normalizeName(name), row);
        }
      }
    }
    rows.push(row);
  }

  // ---- Baskets -----------------------------------------------------------
  for (const r of sheetOf('baskets')?.rows ?? []) {
    const def = BASKETS_SHEET;
    const row = baseRow('baskets', r, text(r.cells.name) || 'Basket');
    const cells = cellsOf(def, r, row);
    const ref = readId(def, r, row);
    row.action = actionOf(cells);
    if (ref) {
      const b = bucketByRef.get(ref);
      if (!b) missing(row, ref);
      else {
        row.target = { kind: 'basket', id: b.id };
        row.label = b.name;
        if (b.archived && !row.action) row.problems.push('This basket is archived in Dreda. Restore it there first.');
        if (b.managed) row.problems.push('Dreda keeps this basket in step with your debts. Change it from Debts.');
        diff('baskets', r, row, cells, ref, b.updatedAt?.toDate() ?? null);
        if (row.values.month !== undefined && b.repeats !== 'once') row.problems.push('Month is for one-time baskets only.');
      }
    } else if (!text(r.cells.id) && !row.problems.length) {
      const name = val(cells, 'name');
      if (!name) row.problems.push('A new basket needs a name.');
      else {
        row.values = { name, type: val(cells, 'type') ?? 'Expense', kind: val(cells, 'kind') ?? 'Variable', month: val(cells, 'month') ?? '' };
        const same = live.buckets.find((b) => !b.archived && normalizeName(b.name) === normalizeName(name));
        const sameInFile = newByName.basket.get(normalizeName(name));
        if (same) row.duplicate = { what: 'self', ref: same.ref ?? '', name: same.name, id: same.id };
        else if (sameInFile) row.duplicate = { what: 'self', ref: '', name: `${sameInFile.label} (row ${sameInFile.rowNumber})`, id: sameInFile.key };
        else {
          row.creates = row.key;
          newByName.basket.set(normalizeName(name), row);
        }
      }
    }
    rows.push(row);
  }

  // ---- Basket items ------------------------------------------------------
  const linkedPayments = new Set([...live.transactions, ...live.transfers].map((t) => t.bucketItem?.itemId).filter(Boolean) as string[]);
  for (const r of sheetOf('items')?.rows ?? []) {
    const def = BASKET_ITEMS_SHEET;
    const row = baseRow('items', r, text(r.cells.name) || 'Item');
    const cells = cellsOf(def, r, row);
    const ref = readId(def, r, row);
    row.action = actionOf(cells);
    row.appliesFrom = val(cells, 'appliesFrom') ?? appliesFrom;
    const basket = findParent(row, PAIRS.items[0], r, {});
    const bucketType = basket && 'id' in basket ? (live.buckets.find((b) => b.id === basket.id)?.type ?? 'Expense') : basket && 'newKey' in basket ? (rows.find((x) => x.key === basket.newKey)?.values.type ?? 'Expense') : null;
    const category = findParent(row, PAIRS.items[1], r, { type: bucketType === 'Transfer' ? null : bucketType });
    if (ref) {
      const i = itemByRef.get(ref);
      if (!i) missing(row, ref);
      else {
        row.target = { kind: 'item', id: i.id, bucketId: i.goalId };
        row.label = i.name;
        diff('items', r, row, cells, ref, (i as { updatedAt?: { toDate(): Date } }).updatedAt?.toDate() ?? null);
        parentChange(row, 'basket', 'Basket', basket, i.goalId, 'basket');
        parentChange(row, 'category', 'Category', category, i.categoryId ?? null, 'category');
        if (row.changes.some((c) => c.key === 'basket')) row.problems.push('Moving an item to another basket is done in Dreda (its payments move with it).');
        const planChange = ['amount', 'dueDay', 'kind'].some((k) => row.values[k] !== undefined);
        if (planChange || row.action === 'Retire') {
          const recurring = Boolean(i.recurrence?.frequency && i.recurrence.frequency !== 'Once');
          if (row.action === 'Retire') row.notes.push(`Retired from ${monthLabel(row.appliesFrom)}: ${monthLabel(monthBefore(row.appliesFrom))} is its last month.`);
          else if (recurring) row.notes.push(`Amount, Due day and Kind change from ${monthLabel(row.appliesFrom)}; earlier months keep what they had.`);
          else row.notes.push('A one-time item: the new values replace the old ones.');
          if (recurring && row.appliesFrom < appliesFrom) row.notes.push(`${monthLabel(row.appliesFrom)} is before ${monthLabel(appliesFrom)}, so months already recorded change too.`);
          if (i.activeFrom && row.appliesFrom < i.activeFrom) row.problems.push(`Applies from ${row.appliesFrom} is before the item starts (${i.activeFrom}).`);
        }
        // Paid from (brief "income links", 7 Dec 2026): an Income basket item's ID, or CLEAR.
        if (row.values.paidFromLineId !== undefined) {
          const raw = String(row.values.paidFromLineId);
          const entries = storedFundingIn(i, row.appliesFrom, live.buckets.find((b) => b.id === i.goalId));
          if (entries.length > 1 || (entries.length === 1 && entries[0].amount !== null)) row.problems.push('This item is split between incomes. Change its links in Dreda.');
          else if (raw) {
            const p = parseRef(raw);
            const line = p.ok ? itemByRef.get(p.ref) : undefined;
            const loan = p.ok && !line ? debtByRef.get(p.ref) : undefined;
            if (loan) {
              if (!isLoanSource(loan)) row.problems.push('Paid from line ID: a loan pays for items only while you owe it, planned or received.');
              else row.notes.push(`Paid from ${loan.name} (loan) from ${monthLabel(row.appliesFrom)}; earlier months keep what they had.`);
            } else if (!line || live.buckets.find((b) => b.id === line.goalId)?.type !== 'Income') row.problems.push('Paid from line ID: use the ID of an item in an Income basket, or of a loan you owe.');
            else row.notes.push(`Paid from ${line.name} from ${monthLabel(row.appliesFrom)}; earlier months keep what they had.`);
          } else row.notes.push(`Not linked to an income from ${monthLabel(row.appliesFrom)}.`);
        }
        if (row.action === 'Delete' && linkedPayments.has(i.id)) row.problems.push('This item has payments, so it cannot be deleted. Retire it instead.');
        if (i.retiredAfter && row.action !== 'Delete' && (row.changes.length || row.action)) row.problems.push(`This item was retired after ${i.retiredAfter}. Restore it in Dreda first.`);
      }
    } else if (!text(r.cells.id) && !row.problems.length) {
      const name = val(cells, 'name');
      const amount = val(cells, 'amount');
      if (!name) row.problems.push('A new item needs a name.');
      if (amount === undefined) row.problems.push('A new item needs an Amount.');
      if (!basket) row.problems.push('A new item needs its basket: a Basket ID, or a Basket name.');
      if (basket && bucketType !== 'Transfer' && !category) row.problems.push('A new item needs a category: a Category ID, or a Category name.');
      if (name && amount !== undefined && basket) {
        row.links = { basket, category: category ?? null };
        row.values = { name, amount, dueDay: val(cells, 'dueDay') ?? '', kind: val(cells, 'kind') ?? '', note: val(cells, 'note') ?? '' };
        const same = 'id' in basket ? live.items.find((i) => i.goalId === basket.id && !i.retiredAfter && normalizeName(i.name) === normalizeName(name)) : undefined;
        if (same) row.duplicate = { what: 'self', ref: same.ref ?? '', name: same.name, id: same.id };
        else {
          row.creates = row.key;
          newByName.item.set(normalizeName(name), row);
          if (row.appliesFrom) row.notes.push(`Starts in ${monthLabel(row.appliesFrom)}.`);
        }
      }
    }
    rows.push(row);
  }

  // ---- Debts -------------------------------------------------------------
  for (const r of sheetOf('debts')?.rows ?? []) {
    const def = DEBTS_SHEET;
    const row = baseRow('debts', r, text(r.cells.person) || 'Debt');
    const cells = cellsOf(def, r, row);
    const ref = readId(def, r, row);
    row.action = actionOf(cells);
    if (ref) {
      const d = debtByRef.get(ref);
      if (!d) missing(row, ref);
      else {
        row.target = { kind: 'debt', id: d.id };
        row.label = d.name;
        diff('debts', r, row, cells, ref, d.updatedAt?.toDate() ?? null);
        const moving = row.changes.filter((c) => ['direction', 'amount', 'due', 'status'].includes(c.key)).map((c) => c.label);
        if (moving.length) row.problems.push(`${moving.join(', ')} ${moving.length === 1 ? 'is' : 'are'} changed on the debt in Dreda, because it can move money.`);
      }
    } else if (!text(r.cells.id) && !row.problems.length) {
      const person = val(cells, 'person');
      const amount = val(cells, 'amount');
      if (!person) row.problems.push('A new debt needs a Person.');
      if (amount === undefined) row.problems.push('A new debt needs an Amount.');
      if (person && amount !== undefined) {
        row.values = { person, amount, direction: val(cells, 'direction') ?? 'I owe', due: val(cells, 'due') ?? '', status: val(cells, 'status') ?? 'Active', notes: val(cells, 'notes') ?? '' };
        if (row.values.status !== 'Active') row.problems.push('A new debt starts as Active.');
        const dir = row.values.direction === 'Owed to me' ? 'owed' : 'owe';
        const same = live.debts.find((d) => !d.archivedAt && (d.direction ?? 'owe') === dir && normalizeName(d.name) === normalizeName(person) && (d.status ?? 'active') === 'active');
        if (same) row.duplicate = { what: 'self', ref: same.ref ?? '', name: same.name, id: same.id };
        else row.creates = row.key;
        row.notes.push('Recorded as a debt only: no wallet changes. Record money received or paid on the debt in Dreda.');
      }
    }
    rows.push(row);
  }

  // ---- Transactions ------------------------------------------------------
  const savings = new Set(live.accounts.filter((a) => a.type === 'Savings Account').map((a) => a.id));
  const sameNewRows = new Map<string, MoneyRow[]>();
  for (const r of sheetOf('transactions')?.rows ?? []) {
    const def = TRANSACTIONS_SHEET;
    const row = baseRow('transactions', r, text(r.cells.description) || 'Transaction');
    const cells = cellsOf(def, r, row);
    const ref = readId(def, r, row);
    row.action = actionOf(cells);
    const wallet = findParent(row, PAIRS.transactions[0], r, {});
    const toWallet = findParent(row, PAIRS.transactions[1], r, {});
    const basketName = text(r.cells.basket);
    const basketHint = text(r.cells.basketId) ? undefined : basketName ? live.buckets.find((b) => normalizeName(b.name) === normalizeName(basketName)) : undefined;
    const item = findParent(row, PAIRS.transactions[2], r, { bucket: basketHint ? { id: basketHint.id } : null });
    const fileType = val(cells, 'type');
    const category = findParent(row, PAIRS.transactions[3], r, { type: fileType && fileType !== 'Transfer' ? fileType : null });
    if (ref) {
      const t = txByRef.get(ref);
      const tr = t ? undefined : transferByRef.get(ref);
      if (!t && !tr) missing(row, ref);
      else if (t) {
        row.target = { kind: 'transaction', id: t.id };
        row.label = t.description || `${t.type} ${t.amount}`;
        diff('transactions', r, row, cells, ref, (t as { updatedAt?: { toDate(): Date } }).updatedAt?.toDate() ?? null);
        parentChange(row, 'wallet', 'Wallet', wallet, t.accountId, 'wallet');
        parentChange(row, 'item', 'Item', item, t.bucketItem?.itemId ?? null, 'item');
        parentChange(row, 'category', 'Category', category, t.categoryId, 'category');
        if (toWallet) row.problems.push('To wallet is for transfers only.');
        if (row.values.type === 'Transfer') row.problems.push('A transaction cannot become a transfer here. Delete it and add the transfer as a new row.');
        if (t.linkedDebtId || t.isDebtRepayment) {
          if (row.changes.length || row.action) row.problems.push('This belongs to a debt. Change or delete it from the debt in Dreda.');
        }
        if ((t.isHistoricBackfill || t.isUnjustifiedAdjustment) && (row.changes.length || row.action)) row.problems.push('This was made by a backfill or a reconciliation. Change it there in Dreda.');
      } else if (tr) {
        row.target = { kind: 'transfer', id: tr.id };
        row.label = tr.description || `Transfer ${tr.amount}`;
        diff('transactions', r, row, cells, ref, null);
        parentChange(row, 'wallet', 'Wallet', wallet, tr.fromAccountId, 'wallet');
        parentChange(row, 'toWallet', 'To wallet', toWallet, tr.toAccountId, 'wallet');
        parentChange(row, 'item', 'Item', item, tr.bucketItem?.itemId ?? null, 'item');
        if (row.values.type && row.values.type !== 'Transfer') row.problems.push('A transfer cannot become another type here. Delete it and add the transaction as a new row.');
        if (category) row.notes.push('Transfers have no category; Category is ignored.');
        if (tr.isHistoricBackfill && (row.changes.length || row.action)) row.problems.push('This was made by a backfill. Change it there in Dreda.');
      }
    } else if (!text(r.cells.id) && !row.problems.length) {
      const date = val(cells, 'date');
      const amount = val(cells, 'amount');
      const type = fileType;
      if (!date) row.problems.push('A new transaction needs a Date.');
      if (!type) row.problems.push('A new transaction needs a Type.');
      if (amount === undefined || Number(amount) <= 0) row.problems.push('A new transaction needs an Amount above 0.');
      if (!wallet) row.problems.push('Every transaction needs one wallet: a real wallet, or Unaccounted money (WL-000000).');
      if (type === 'Transfer' && !toWallet) row.problems.push('A transfer needs a To wallet.');
      if (type && type !== 'Transfer' && toWallet) row.problems.push('To wallet is for transfers only.');
      if (date && type && amount !== undefined && wallet) {
        row.links = { wallet, toWallet: toWallet ?? null, item: item ?? null, category: type === 'Transfer' ? null : (category ?? null) };
        row.values = { date, time: val(cells, 'time') ?? '', type, amount, description: val(cells, 'description') ?? '' };
        if (!row.values.time) row.notes.push('No time given: it takes the time it is imported.');
        if (type === 'Expense' && 'id' in wallet && savings.has(wallet.id)) row.problems.push('A savings account cannot pay an expense. Move the money to a spending wallet first.');
        if ('id' in wallet && toWallet && 'id' in toWallet && wallet.id === toWallet.id) row.problems.push('A transfer needs two different wallets.');
        // The same transaction already in Dreda: never doubled.
        const desc = normalizeName(row.values.description);
        const same = type === 'Transfer'
          ? live.transfers.find((x) => 'id' in wallet && x.fromAccountId === wallet.id && Math.abs(x.amount - Number(amount)) < 0.005 && localParts(x.date.toDate(), timeZone).date === date && normalizeName(x.description ?? '') === desc)
          : live.transactions.find((x) => 'id' in wallet && x.accountId === wallet.id && x.type === type && Math.abs(x.amount - Number(amount)) < 0.005 && localParts(x.date.toDate(), timeZone).date === date && normalizeName(x.description ?? '') === desc);
        if (same) row.duplicate = { what: 'self', ref: same.ref ?? '', name: `${same.description || type} on ${dateText(date)}`, id: same.id };
        else row.creates = row.key;
        // Identical new rows in this file: both go through (two fares on one
        // day), each noting the other so a pasted-twice row is easy to spot.
        const twin = JSON.stringify([row.values, row.links]);
        const seen = sameNewRows.get(twin);
        if (seen) seen.push(row);
        else sameNewRows.set(twin, [row]);
      }
    }
    rows.push(row);
  }
  for (const group of sameNewRows.values()) {
    if (group.length < 2) continue;
    for (const row of group) {
      const others = group.filter((x) => x !== row).map((x) => x.rowNumber);
      row.notes.push(`Same as ${others.length === 1 ? 'row' : 'rows'} ${others.join(', ')} in this file.`);
    }
  }

  // ---- The same ID twice, duplicates chosen, tags and selection ------------
  for (const row of rows) {
    if (row.ref && (idCount.get(`${DEFS[row.sheet].name}|${row.ref}`) ?? 0) > 1) row.problems.push('This ID is on more than one row.');
  }
  for (const row of rows) {
    if (row.duplicate) {
      // A transaction already in Dreda has nothing to update: it starts
      // unticked, and ticking it adds it again (two identical fares on one day).
      if (row.sheet === 'transactions') row.creates = row.key;
      else row.creates = (choices.duplicates[row.key] ?? 'existing') === 'new' ? row.key : null;
    }
    // A near name: "Did you mean" before anything new is made.
    if (row.creates && !row.duplicate && (row.sheet === 'categories' || row.sheet === 'baskets')) {
      const name = row.values.name ?? '';
      const pool = row.sheet === 'categories' ? live.categories.filter((c) => !c.archived).map((c) => ({ id: c.id, ref: c.ref ?? '', name: c.name })) : live.buckets.filter((b) => !b.archived).map((b) => ({ id: b.id, ref: b.ref ?? '', name: b.name }));
      const near = pool.find((p) => isNear(normalizeName(p.name), normalizeName(name)));
      if (near) row.duplicate = { what: 'self', ref: near.ref, name: near.name, id: near.id };
      if (near && (choices.duplicates[row.key] ?? 'existing') === 'existing') row.creates = null;
    }
  }
  for (const row of rows) {
    const isNew = !row.target && !text(sheetOf(row.sheet)?.rows.find((x) => x.rowNumber === row.rowNumber)?.cells.id);
    if (row.problems.length) row.kind = 'look';
    else if (isNew) row.kind = 'new';
    else if (row.changes.length || row.action) row.kind = 'changed';
    else row.kind = 'unchanged';
    const tags = new Set<Tag>();
    tags.add(row.kind === 'look' ? 'look' : row.kind);
    if (row.conflicts.length) tags.add('conflict');
    if (row.duplicate) tags.add('duplicate');
    row.tags = (['new', 'changed', 'unchanged', 'conflict', 'duplicate', 'look'] as Tag[]).filter((t) => tags.has(t));
    row.selectable = row.kind !== 'look' && row.kind !== 'unchanged';
    row.selected = row.selectable && !row.conflicts.length && !row.duplicate;
  }
  // Rows that point at a new record whose own row isn't applied wait for it (moneyApply checks the tick).
  return { from, to, appliesFrom, timeZone, notes, rows };
}

/** Counts per tab: rows that change something. */
export function moneyTabCounts(review: MoneyReview): Record<MoneySheetKey, number> {
  const out: Record<MoneySheetKey, number> = { categories: 0, baskets: 0, items: 0, transactions: 0, debts: 0 };
  for (const r of review.rows) if (r.kind !== 'unchanged') out[r.sheet]++;
  return out;
}

export { monthBefore };

/** A debt that can pay for items (Debts, "paid from" a loan): one you owe, planned or received and not archived. */
export function isLoanSource(d: FirestoreDebt): boolean {
  return (d.direction ?? 'owe') === 'owe' && !d.archivedAt && ((d.status ?? 'active') === 'planned' || (d.status ?? 'active') === 'active');
}
