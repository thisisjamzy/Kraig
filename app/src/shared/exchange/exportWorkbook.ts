// Writes a built workbook (timeExport.ts, later moneyExport.ts) as an .xlsx
// (brief 3 Dec 2026, data workflow, 2.1). exceljs is loaded only here, when
// someone exports (owner decision); reading files stays on SheetJS.
//
// - About, Instructions for AI and Lists come first.
// - Read-only columns and sheets: grey header, "(read only)", locked. The
//   sheet is protected without a password, so editable cells stay open and
//   rows can still be added, sorted and filtered.
// - Columns that hold dates and times are text (number format "@"), so a
//   spreadsheet never turns 09/12/2026 into a serial or shifts 14:30.
// - A dropdown from the Lists sheet on the whole of a list column, and the
//   editable columns' empty cells open (and text where dates and times go)
//   by column style. No empty rows are written, so a row added by hand or
//   by a script comes straight after the data and the row numbers in the
//   import's review match the sheet.
//
// The colours are the file's own (a spreadsheet cannot read CSS tokens).

import type { DataValidation, Worksheet } from 'exceljs';
import { headerText, type BuiltWorkbook } from './schema/types';

/** Excel's last row: a list column's dropdown runs to it. */
const LAST_ROW = 1048576;

/** exceljs has this (lib/doc/worksheet.js) but its types leave it out. */
type WithValidations = Worksheet & { dataValidations: { add(range: string, validation: DataValidation): void } };
const HEADER_FILL = 'FFF3F4F6';
const READ_ONLY_FILL = 'FFE5E7EB';
const READ_ONLY_TEXT = 'FF6B7280';

const PROTECTION = {
  selectLockedCells: true,
  selectUnlockedCells: true,
  formatColumns: true,
  formatRows: true,
  insertRows: true,
  deleteRows: true,
  sort: true,
  autoFilter: true,
};

/** "A", "B" … "AA" for a 1-based column number. */
function columnLetter(n: number): string {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export async function workbookBytes(book: BuiltWorkbook): Promise<ArrayBuffer> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Dreda';
  wb.created = new Date();

  // About
  const about = wb.addWorksheet('About');
  about.columns = [{ width: 18 }, { width: 60 }];
  for (const [label, value] of book.about) {
    const row = about.addRow([label, value]);
    row.getCell(1).font = { bold: true };
    row.getCell(2).numFmt = '@';
  }
  await about.protect('', PROTECTION);

  // Instructions for AI
  const instr = wb.addWorksheet('Instructions for AI');
  instr.columns = [{ width: 110 }];
  for (const line of book.instructions.split('\n')) instr.addRow([line]).getCell(1).alignment = { wrapText: true, vertical: 'top' };
  instr.getRow(1).font = { bold: true };
  await instr.protect('', PROTECTION);

  // Lists
  const lists = wb.addWorksheet('Lists');
  const listNames = Object.keys(book.lists);
  const listRange = new Map<string, string>();
  listNames.forEach((name, i) => {
    const col = i + 1;
    const letter = columnLetter(col);
    lists.getColumn(col).width = Math.max(14, name.length + 2);
    const head = lists.getCell(1, col);
    head.value = name;
    head.font = { bold: true };
    book.lists[name].forEach((v, r) => {
      const cell = lists.getCell(r + 2, col);
      cell.value = v;
      cell.numFmt = '@';
    });
    listRange.set(name, `Lists!$${letter}$2:$${letter}$${book.lists[name].length + 1}`);
  });
  await lists.protect('', PROTECTION);

  // Data sheets
  for (const { def, rows } of book.sheets) {
    const ws: Worksheet = wb.addWorksheet(def.name, { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
    // Column styles reach the cells of rows added later: editable columns
    // are open on the protected sheet, and date and time columns are text.
    ws.columns = def.columns.map((c) => {
      const locked = Boolean(def.readOnly || c.readOnly);
      return { key: c.key, width: c.width ?? 14, style: { protection: { locked }, ...(c.text ? { numFmt: '@' } : {}) } };
    });
    const header = ws.getRow(1);
    def.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1);
      const locked = Boolean(def.readOnly || c.readOnly);
      cell.value = headerText(c, def);
      cell.font = { bold: true, color: locked ? { argb: READ_ONLY_TEXT } : undefined };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: locked ? READ_ONLY_FILL : HEADER_FILL } };
      cell.protection = { locked: true };
      if (c.note) cell.note = c.note;
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: def.columns.length } };

    const last = rows.length + 1;
    for (let r = 2; r <= last; r++) {
      const data = rows[r - 2];
      const row = ws.getRow(r);
      def.columns.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        const locked = Boolean(def.readOnly || c.readOnly);
        const value = data ? data[c.key] : null;
        if (value !== null && value !== undefined && value !== '') cell.value = c.text ? String(value) : value;
        if (c.text) cell.numFmt = '@';
        cell.protection = { locked };
        if (locked && data) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: READ_ONLY_FILL } };
          cell.font = { color: { argb: READ_ONLY_TEXT } };
        }
        // A new row's Area and Folder are input; an existing row's come from its project.
        if (c.inputOnNew && data) cell.font = { color: { argb: READ_ONLY_TEXT } };
      });
    }
    // One dropdown per list column, from row 2 to the end of the sheet.
    def.columns.forEach((c, i) => {
      if (!c.list || def.readOnly || c.readOnly) return;
      const range = listRange.get(c.list);
      if (!range) return;
      const letter = ws.getColumn(i + 1).letter;
      (ws as WithValidations).dataValidations.add(`${letter}2:${letter}${LAST_ROW}`, { type: 'list', allowBlank: true, formulae: [range], showErrorMessage: true, errorTitle: c.header, error: `Choose a value from the list (Lists sheet, ${c.list}).` });
    });
    await ws.protect('', PROTECTION);
  }

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** Saves bytes as a file download in the browser. */
export function saveFile(bytes: BlobPart, name: string, type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** How an export is handed over: the .xlsx (the way back in), the CSV .zip, or Copy for AI. */
export type ExportFormat = 'xlsx' | 'csv' | 'copy';

/**
 * Starts a copy inside the click (Safari refuses a copy started after the
 * export's awaits), filled in once the text is built.
 */
export function startCopy(): { fill(text: string): Promise<boolean>; cancel(): void } {
  let resolve: (b: Blob) => void = () => undefined;
  let reject: (e: unknown) => void = () => undefined;
  const pending = new Promise<Blob>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  let started: Promise<void> | null = null;
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      started = navigator.clipboard.write([new ClipboardItem({ 'text/plain': pending })]);
      started.catch(() => undefined);
    }
  } catch {
    started = null;
  }
  return {
    async fill(text) {
      if (started) {
        resolve(new Blob([text], { type: 'text/plain' }));
        try {
          await started;
          return true;
        } catch {
          // fall through to writeText
        }
      }
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
    cancel() {
      reject(new Error('cancelled'));
    },
  };
}

/** Hands the built workbook over in the chosen format. False: the copy was refused. */
export async function deliverWorkbook(book: BuiltWorkbook, format: ExportFormat, copy?: ReturnType<typeof startCopy>): Promise<boolean> {
  if (format === 'xlsx') {
    saveFile(await workbookBytes(book), book.fileName);
    return true;
  }
  const { workbookAsText, workbookCsvFiles, zipBytes, zipFileName } = await import('./workbookText');
  if (format === 'csv') {
    saveFile(zipBytes(workbookCsvFiles(book)) as BlobPart, zipFileName(book), 'application/zip');
    return true;
  }
  return (copy ?? startCopy()).fill(workbookAsText(book));
}
