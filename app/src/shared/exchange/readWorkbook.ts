// Reading an uploaded workbook back (brief 3 Dec 2026, data workflow, 2.6,
// 3.5): which mode it is, its About values, and each editable sheet's rows
// keyed by column. Read-only columns and sheets are set aside (the import
// ignores them); unknown columns are listed, and read as the column the
// person chose for them in the columns step (columnMapping.ts).
//
// Pure: it takes each sheet as rows of raw cell values (SheetJS's
// sheet_to_json with header: 1 and raw: true), so no Date and no time zone
// sits between the file and Dreda.

import { parseRef, REF_PREFIXES, type RefKind } from '@/src/shared/refs/format';
import { normalizeName } from '@/src/shared/import/taskList';
import { TIME_EDITABLE, TIME_READ_ONLY } from './schema/time';
import { MONEY_EDITABLE, MONEY_READ_ONLY } from './schema/money';
import { plainHeader, READ_ONLY_SUFFIX, type ColumnDef, type SheetDef } from './schema/types';

export interface ReadRow {
  /** The row's number in the spreadsheet (the header is row 1). */
  rowNumber: number;
  /** Editable cells by column key, as written. */
  cells: Record<string, unknown>;
  /** Read-only cells by column key, to spot ones that were edited. */
  readOnly: Record<string, unknown>;
}

export interface ReadSheet {
  def: SheetDef;
  rows: ReadRow[];
  /** Headers that match no column, as written. */
  unknownColumns: string[];
  /** Editable columns missing from the file (their cells read as blank: no change). */
  missingColumns: string[];
}

export type FileRead =
  | { ok: true; mode: 'time' | 'money'; about: Record<string, string>; hasAbout: boolean; sheets: ReadSheet[] }
  | { ok: false; reason: string };

const TIME_KINDS = new Set<RefKind>(['area', 'folder', 'project', 'task', 'recurring', 'weekPriority']);
const MONEY_KINDS = new Set<RefKind>(['wallet', 'category', 'basket', 'basketItem', 'transaction', 'debt']);
/** The Money workbook's sheets. */
export const MONEY_SHEET_NAMES = [...MONEY_EDITABLE, ...MONEY_READ_ONLY].map((s) => s.name);
const TIME_SHEET_NAMES = [...TIME_EDITABLE, ...TIME_READ_ONLY].map((s) => s.name);

const cellText = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const sameName = (a: string, b: string) => normalizeName(a) === normalizeName(b);

export const MONEY_FILE = 'This is a Money file. Open it from Money > Import.';
export const MIXED_FILE = 'This file mixes Time and Money. Split it into two files.';
export const NOT_DREDA = 'This does not look like a Dreda Time file: none of its sheets is Areas, Folders, Projects, Tasks, Recurring or Week priorities.';
export const TIME_FILE = 'This is a Time file. Open it from Plan your week, or from Settings > Data > Time.';
export const NOT_DREDA_MONEY = 'This does not look like a Dreda Money file: none of its sheets is Categories, Baskets, Basket items, Transactions or Debts.';

/** The About sheet as label → value. */
function readAbout(rows: unknown[][]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    const label = cellText(r[0]);
    if (label) out[label] = cellText(r[1]);
  }
  return out;
}

/** Which modes a file's sheet names and ID prefixes point to. */
function modesOf(sheets: Record<string, unknown[][]>): { time: boolean; money: boolean } {
  let time = false;
  let money = false;
  for (const [name, rows] of Object.entries(sheets)) {
    if (TIME_SHEET_NAMES.some((n) => sameName(n, name))) time = true;
    if (MONEY_SHEET_NAMES.some((n) => sameName(n, name))) money = true;
    // The first column of a data sheet holds IDs.
    for (const r of rows.slice(1)) {
      const p = parseRef(r[0]);
      if (!p.ok) continue;
      if (TIME_KINDS.has(p.kind)) time = true;
      if (MONEY_KINDS.has(p.kind)) money = true;
    }
  }
  return { time, money };
}

function columnFor(def: SheetDef, header: string): ColumnDef | null {
  const plain = plainHeader(header);
  return def.columns.find((c) => sameName(c.header, plain)) ?? null;
}

function readSheet(def: SheetDef, rows: unknown[][], choices: Record<string, string> = {}): ReadSheet {
  const head = (rows[0] ?? []).map(cellText);
  const unknownColumns: string[] = [];
  const at: { index: number; col: ColumnDef; readOnly: boolean }[] = [];
  head.forEach((h, index) => {
    if (!h) return;
    // A header chosen in the columns step reads as that column; Ignore drops it.
    const chosen = choices[h];
    if (chosen === 'ignore') return;
    const col = columnFor(def, h) ?? (chosen ? def.columns.find((c) => c.key === chosen && !c.readOnly) ?? null : null);
    if (!col) return void unknownColumns.push(h);
    if (at.some((x) => x.col.key === col.key)) return void unknownColumns.push(h);
    // A column is read only by the schema (or by a header that says so).
    const readOnly = Boolean(col.readOnly) || h.toLowerCase().endsWith(READ_ONLY_SUFFIX.trim().toLowerCase());
    at.push({ index, col, readOnly });
  });
  const out: ReadRow[] = [];
  rows.slice(1).forEach((r, i) => {
    if (!r.some((c) => cellText(c) !== '')) return;
    const cells: Record<string, unknown> = {};
    const readOnly: Record<string, unknown> = {};
    for (const { index, col, readOnly: ro } of at) {
      const v = r[index];
      if (ro && !col.inputOnNew) readOnly[col.key] = v;
      else cells[col.key] = v;
    }
    out.push({ rowNumber: i + 2, cells, readOnly });
  });
  const present = new Set(at.map((x) => x.col.key));
  const missingColumns = def.columns.filter((c) => !c.readOnly && !present.has(c.key)).map((c) => c.header);
  return { def, rows: out, unknownColumns, missingColumns };
}

/**
 * Reads a Time or a Money file. Refuses a file of the other mode and a file
 * that mixes the two, with a way forward, and writes nothing either way.
 */
export function readExchangeWorkbook(mode: 'time' | 'money', sheets: Record<string, unknown[][]>, choices: Record<string, Record<string, string>> = {}): FileRead {
  const aboutName = Object.keys(sheets).find((n) => sameName(n, 'About'));
  const about = aboutName ? readAbout(sheets[aboutName]) : {};
  const declared = (about.Mode ?? '').toLowerCase();
  const data = Object.fromEntries(Object.entries(sheets).filter(([n]) => !['about', 'instructions for ai', 'lists'].includes(normalizeName(n))));
  const found = modesOf(data);
  const mixed = (declared === 'time' && found.money) || (declared === 'money' && found.time) || (found.time && found.money);
  if (mode === 'time') {
    if (declared === 'money' && !found.time) return { ok: false, reason: MONEY_FILE };
    if (mixed) return { ok: false, reason: MIXED_FILE };
    if (!declared && found.money) return { ok: false, reason: MONEY_FILE };
    if (!found.time) return { ok: false, reason: NOT_DREDA };
  } else {
    if (declared === 'time' && !found.money) return { ok: false, reason: TIME_FILE };
    if (mixed) return { ok: false, reason: MIXED_FILE };
    if (!declared && found.time) return { ok: false, reason: TIME_FILE };
    if (!found.money) return { ok: false, reason: NOT_DREDA_MONEY };
  }
  const read: ReadSheet[] = [];
  for (const def of mode === 'time' ? TIME_EDITABLE : MONEY_EDITABLE) {
    const name = Object.keys(data).find((n) => sameName(n, def.name));
    if (name) read.push(readSheet(def, data[name], choices[def.name]));
  }
  return { ok: true, mode, about, hasAbout: Boolean(aboutName), sheets: read };
}

/** Reads a Time file (readExchangeWorkbook in Time mode). */
export function readTimeWorkbook(sheets: Record<string, unknown[][]>, choices: Record<string, Record<string, string>> = {}): FileRead {
  return readExchangeWorkbook('time', sheets, choices);
}

/** Reads a Money file (readExchangeWorkbook in Money mode). */
export function readMoneyWorkbook(sheets: Record<string, unknown[][]>, choices: Record<string, Record<string, string>> = {}): FileRead {
  return readExchangeWorkbook('money', sheets, choices);
}

/** Does this ID belong on this sheet? (TX-… on Tasks does not.) */
export function prefixFits(def: SheetDef, ref: string): boolean {
  const p = parseRef(ref);
  if (!p.ok) return true; // read problems are reported on their own
  return (def.prefixes ?? []).includes(REF_PREFIXES[p.kind]);
}
