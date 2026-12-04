// Where an export's snapshot is kept (brief 3 Dec 2026, data workflow, 3.3).
//
// The import compares each cell of the returned file with the value it was
// exported with, so the snapshot keeps every editable value of every row.
// A long Money export (24 months, thousands of transactions) would pass
// Firestore's 1 MiB document limit, so past PART_LIMIT the rows go into
// pages in users/{uid}/exports/{exportId}/parts/{n} (one sheet per page),
// the way the import log pages its items. The export document then has
// `sheets: {}` and `parts: n`. Small exports stay in one document.
//
// Pure: sizes follow Firestore's storage size rules
// (https://firebase.google.com/docs/firestore/storage-size).

import type { CellValue } from './schema/types';

export interface SnapshotRow {
  id: string;
  values: Record<string, CellValue>;
}
export type SnapshotSheets = Record<string, SnapshotRow[]>;
export interface SnapshotPart {
  sheet: string;
  /** The page's place in its sheet, from 0. */
  index: number;
  rows: SnapshotRow[];
}

/**
 * The most a snapshot (inline) or one page may take. Well under 1 MiB,
 * leaving room for the export document's other fields and the size rules'
 * rounding.
 */
export const PART_LIMIT = 400_000;

const utf8 = (s: string) => new TextEncoder().encode(s).length;

/** A value's size in Firestore: strings UTF-8 + 1, numbers 8, null and booleans 1, maps by key and value. */
export function firestoreSize(v: unknown): number {
  if (v === null || v === undefined || typeof v === 'boolean') return 1;
  if (typeof v === 'number') return 8;
  if (typeof v === 'string') return utf8(v) + 1;
  if (Array.isArray(v)) return v.reduce((n: number, x) => n + firestoreSize(x), 0);
  if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).reduce((n, [k, x]) => n + utf8(k) + 1 + firestoreSize(x), 0);
  return 8;
}

/** Inline when the whole snapshot fits; otherwise every row in pages of at most `limit`. */
export function packSnapshot(sheets: SnapshotSheets, limit = PART_LIMIT): { sheets: SnapshotSheets; parts: SnapshotPart[] } {
  if (firestoreSize(sheets) <= limit) return { sheets, parts: [] };
  const parts: SnapshotPart[] = [];
  for (const [sheet, rows] of Object.entries(sheets)) {
    // The page's own fields: "sheet", "index", "rows" and the sheet name.
    const base = firestoreSize({ sheet, index: 0, rows: [] });
    let page: SnapshotRow[] = [];
    let size = base;
    let index = 0;
    for (const row of rows) {
      const n = firestoreSize(row);
      if (page.length && size + n > limit) {
        parts.push({ sheet, index: index++, rows: page });
        page = [];
        size = base;
      }
      page.push(row);
      size += n;
    }
    if (page.length || !rows.length) parts.push({ sheet, index, rows: page });
  }
  return { sheets: {}, parts };
}

/** The snapshot again, from the export document's sheets and its pages (any order). */
export function unpackSnapshot(inline: SnapshotSheets | undefined | null, parts: SnapshotPart[]): SnapshotSheets {
  const out: SnapshotSheets = {};
  for (const [k, rows] of Object.entries(inline ?? {})) out[k] = [...rows];
  for (const p of [...parts].sort((a, b) => (a.sheet === b.sheet ? a.index - b.index : a.sheet < b.sheet ? -1 : 1))) {
    (out[p.sheet] ??= []).push(...p.rows);
  }
  return out;
}

/**
 * The snapshot's rows by sheet and ID, for the planners (a long export has
 * thousands of rows; a lookup per row must not scan them all).
 */
export function snapshotIndex(sheets: Record<string, { id: string; values: Record<string, unknown> }[]> | undefined | null) {
  const bySheet = new Map<string, Map<string, Record<string, unknown>>>();
  return (sheet: string, id: string): Record<string, unknown> | null => {
    let m = bySheet.get(sheet);
    if (!m) {
      m = new Map((sheets?.[sheet] ?? []).map((r) => [r.id, r.values]));
      bySheet.set(sheet, m);
    }
    return m.get(id) ?? null;
  };
}
