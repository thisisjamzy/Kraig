// One definition per sheet (brief 3 Dec 2026, data workflow, section 9):
// columns, editable or read only, and the allowed values. The export, the
// template, the importer and the Instructions sheet are all built from
// these, so they cannot drift.
//
// Pure: no Firestore, no exceljs.

export type ExchangeMode = 'time' | 'money';

export type CellValue = string | number | null;

export interface ColumnDef {
  /** The row field this column shows. */
  key: string;
  /** The header text, without "(read only)". */
  header: string;
  /** Grey, locked, "(read only)" in the header; the import ignores it. */
  readOnly?: boolean;
  /**
   * Read only on existing rows but read as input on a new row (a new
   * task's Area and Folder, which name a new project's place). Grey on
   * existing rows only, never locked, plain header.
   */
  inputOnNew?: boolean;
  /** A Lists sheet column: the cell gets a dropdown of its values. */
  list?: string;
  /** Kept as text so a spreadsheet never turns it into a serial number. */
  text?: boolean;
  /** Column width in characters. */
  width?: number;
  /** A cell note on the header. */
  note?: string;
  /** How the import reads the cell (plain text when absent). */
  type?: CellType;
}

/** How the import reads a cell and compares it with Dreda's value. */
export type CellType = 'date' | 'time' | 'number' | 'tags' | 'subtasks' | 'refs' | 'week' | 'month' | 'amount';

export interface SheetDef {
  name: string;
  /** Every column read only; the import ignores the sheet. */
  readOnly?: boolean;
  /** Short words for the Instructions sheet's list of sheets. */
  purpose: string;
  columns: ColumnDef[];
  /** The ref prefixes an ID on this sheet may have. */
  prefixes?: string[];
}

export interface BuiltSheet {
  def: SheetDef;
  rows: Record<string, CellValue>[];
}

export interface BuiltWorkbook {
  mode: ExchangeMode;
  fileName: string;
  /** The About sheet: label and value, in order. */
  about: [string, string][];
  /** The Instructions for AI text, one line per row. */
  instructions: string;
  /** The Lists sheet: one column per list. */
  lists: Record<string, string[]>;
  sheets: BuiltSheet[];
}

export const READ_ONLY_SUFFIX = ' (read only)';

export function headerText(col: ColumnDef, sheet: SheetDef): string {
  return sheet.readOnly || col.readOnly ? `${col.header}${READ_ONLY_SUFFIX}` : col.header;
}

/** A header as written in a file back to its column ("Status (read only)" → "Status"). */
export function plainHeader(text: string): string {
  return text.replace(/\s*\(read only\)\s*$/i, '').trim();
}

/** Written in a cell to empty a field (a blank cell means no change). */
export const CLEAR = 'CLEAR';
