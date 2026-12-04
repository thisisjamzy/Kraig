// The workbook as text (brief 3 Dec 2026, data workflow, 2.1): CSV files
// for the .zip download (each sheet one file, the About sheet as
// about.csv), and Copy for AI (the Instructions for AI text and every
// sheet as a table, for pasting into a chat). The .xlsx file is still the
// way back in.
//
// Pure: built from the same BuiltWorkbook as the .xlsx, so they cannot drift.

import { headerText, type BuiltSheet, type BuiltWorkbook, type CellValue } from './schema/types';

const cellText = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v));

/** One CSV field: quoted when it holds a comma, quote or line break; a leading = + - @ is kept as text. */
export function csvField(value: string): string {
  const safe = /^[=+\-@]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function csvText(rows: string[][]): string {
  return rows.map((r) => r.map(csvField).join(',')).join('\r\n') + '\r\n';
}

function sheetRows(sheet: BuiltSheet): string[][] {
  const { def, rows } = sheet;
  return [def.columns.map((c) => headerText(c, def)), ...rows.map((r) => def.columns.map((c) => cellText(r[c.key])))];
}

/** "Basket items" → "basket-items.csv" */
export function csvFileName(sheet: string): string {
  return `${sheet.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.csv`;
}

/** Every file in the .zip, in workbook order: about, instructions, lists, then the sheets. */
export function workbookCsvFiles(book: BuiltWorkbook): { name: string; text: string }[] {
  const listNames = Object.keys(book.lists);
  const longest = Math.max(0, ...listNames.map((n) => book.lists[n].length));
  const lists = [listNames, ...Array.from({ length: longest }, (_, i) => listNames.map((n) => book.lists[n][i] ?? ''))];
  return [
    { name: 'about.csv', text: csvText([['Field', 'Value'], ...book.about.map(([k, v]) => [k, v])]) },
    { name: 'instructions-for-ai.csv', text: csvText(book.instructions.split('\n').map((line) => [line])) },
    { name: 'lists.csv', text: csvText(lists) },
    ...book.sheets.map((s) => ({ name: csvFileName(s.def.name), text: csvText(sheetRows(s)) })),
  ];
}

/** The .zip's name: the workbook's, with .zip. */
export const zipFileName = (book: BuiltWorkbook) => book.fileName.replace(/\.xlsx$/i, '') + '-csv.zip';

/** The toast after an export. `what`: "12 tasks". */
export function exportToast(format: 'xlsx' | 'csv' | 'copy', ok: boolean, book: BuiltWorkbook, what: string): string {
  if (format === 'csv') return `${zipFileName(book)} downloaded with ${what}.`;
  if (format === 'copy') return ok ? `Copied with ${what}. Paste it into your AI chat; bring the changes back in the .xlsx file.` : 'Could not copy. Download the file instead.';
  return `${book.fileName} downloaded with ${what}.`;
}

/** A Markdown table cell: pipes escaped, line breaks as spaces. */
const mdCell = (v: string) => v.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

function mdTable(rows: string[][]): string {
  if (!rows.length) return '';
  const [head, ...body] = rows;
  const line = (r: string[]) => `| ${r.map(mdCell).join(' | ')} |`;
  return [line(head), `| ${head.map(() => '---').join(' | ')} |`, ...body.map(line)].join('\n');
}

/** Copy for AI: the instructions, the About values, the Lists and every sheet as a table. */
export function workbookAsText(book: BuiltWorkbook): string {
  const parts: string[] = [];
  parts.push(`# ${book.fileName}`);
  parts.push('## Instructions for AI', book.instructions);
  parts.push('## About', mdTable([['Field', 'Value'], ...book.about.map(([k, v]) => [k, v])]));
  parts.push('## Lists', Object.entries(book.lists).map(([name, values]) => `- ${name}: ${values.join(', ')}`).join('\n'));
  for (const s of book.sheets) {
    parts.push(`## ${s.def.name}${s.def.readOnly ? ' (read only)' : ''}`, s.rows.length ? mdTable(sheetRows(s)) : `${mdTable(sheetRows(s))}\n\n(no rows)`);
  }
  parts.push('Return the changes as the .xlsx file with the same sheets and column headers (or, if you cannot make files, as these tables with the same headers).');
  return parts.join('\n\n') + '\n';
}

// ---------------------------------------------------------------------------
// A plain .zip (stored, no compression: CSV files are small), so the app
// needs no zip package for this one download.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** DOS date and time fields for a zip entry, from local parts. */
function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function zipBytes(files: { name: string; text: string }[], now = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const { time, date } = dosTime(now);
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    // A byte order mark so Excel reads the CSV as UTF-8 (accents, the franc sign).
    const data = enc.encode('﻿' + f.text);
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // names in UTF-8
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(data, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
