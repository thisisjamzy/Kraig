// Reading a returned Time file against Dreda (brief 3 Dec 2026, data
// workflow, 3 and 4): every row matched to its record, compared cell by
// cell, and tagged for the review: New, Changed, Unchanged, Conflict,
// Duplicate, Needs a look, Time clash, Outside hours.
//
//   - Matching (3.1): an ID updates its record; an unknown, deleted or
//     mistyped ID needs a look and is never created; a blank ID is new, its
//     parents found by ID, then by name, then created. A new row named like
//     a record in the same parent is a Duplicate (Use existing by default).
//   - Blank cells (3.2): no change. CLEAR empties a field; CLEAR in Start
//     clears the block.
//   - Changes and conflicts (3.3): with the export's snapshot, a cell
//     counts as changed only when the file differs from both the snapshot
//     and Dreda; it is a Conflict when Dreda also moved on since the
//     export. Without a snapshot, a cell differing from Dreda is a change,
//     and the row is a Conflict when the record changed after its Last
//     changed.
//   - Time checks (3.4) on the week as it will be after the import
//     (blockChecks.ts).
//
// Pure: the records, the file and the choices come in; the review comes out.

import { snapshotIndex } from './snapshotStore';
import type {
  FirestoreArea,
  FirestoreCalendarEvent,
  FirestoreExportSnapshot,
  FirestoreProject,
  FirestoreSection,
  FirestoreTask,
  FirestoreWeekPriority,
  TaskStatus,
  TimeMode,
} from '@/src/shared/firestore/types';
import { parseRef, refProblemText } from '@/src/shared/refs/format';
import { isNear, normalizeName, parseRepeats } from '@/src/shared/import/taskList';
import { isRecurring, occurrenceFor, occurrencesInRange, type TaskItem } from '@/src/shared/tasks/recurringTasks';
import { effectiveTimeMode } from '@/src/viewmodels/scheduling';
import { checkBlocks, type DayLoad, type FixedEvent, type PlannedBlock } from './blockChecks';
import { addDaysTo, dateText, isoWeekday, isoWeekOf, localInstant, localParts, minutesOf, readDate, readTime, timeOf, weekDates, weekMonday } from './dateTime';
import { prefixFits, type FileRead, type ReadRow, type ReadSheet } from './readWorkbook';
import { TIME_LISTS } from './schema/time';
import { CLEAR, type ColumnDef, type SheetDef } from './schema/types';
import { SHEET_KEYS, SHORTEST_BLOCK, timeRowBuilder } from './timeExport';
import { DAY_SHORT, parseWeekHours, type WeekHours } from './workingHours';

export type SheetKey = 'areas' | 'folders' | 'projects' | 'recurring' | 'tasks' | 'priorities';
export type Tag = 'new' | 'changed' | 'unchanged' | 'conflict' | 'duplicate' | 'look' | 'clash' | 'outside';

export const TAG_LABELS: Record<Tag, string> = {
  new: 'New',
  changed: 'Changed',
  unchanged: 'Unchanged',
  conflict: 'Conflict',
  duplicate: 'Duplicate',
  look: 'Needs a look',
  clash: 'Time clash',
  outside: 'Outside hours',
};

/** A cell's value as the import reads it: canonical text, '' when empty. */
export type Canon = string;

export interface Change {
  key: string;
  label: string;
  /** Dreda's value, as the file shows it. */
  from: string;
  /** The file's value. */
  to: string;
}

export interface FieldConflict {
  key: string;
  label: string;
  dreda: string;
  file: string;
}

/** The record a row updates. */
export type Target =
  | { kind: 'area' | 'folder' | 'project' | 'priority'; id: string }
  | { kind: 'task'; id: string }
  | { kind: 'occurrence'; seriesId: string; key: string }
  | { kind: 'recurring'; id: string };

/** Where a record sits: an existing id, or a new place the import creates (by its key). */
export type PlaceRef = { id: string } | { newKey: string };

export interface NewPlace {
  key: string;
  kind: 'area' | 'folder' | 'project';
  name: string;
  /** A folder's area; a project's folder (and area). */
  area: PlaceRef | null;
  folder: PlaceRef | null;
  /** The sheet row that names it, if any (its own values). */
  rowKey: string | null;
}

export interface Block {
  date: string | null;
  start: string | null;
  end: string | null;
  mode: TimeMode;
}

export interface ReviewRow {
  /** "tasks:12" */
  key: string;
  sheet: SheetKey;
  rowNumber: number;
  label: string;
  /** The ID as written, in its stored form when it reads. */
  ref: string | null;
  kind: 'new' | 'changed' | 'unchanged' | 'look';
  tags: Tag[];
  changes: Change[];
  /** Needs a look: can't be ticked until fixed. */
  problems: string[];
  /** Needs a look but can be ticked to keep (a block outside the week). */
  softLook: string | null;
  notes: string[];
  conflicts: FieldConflict[];
  /** A new row named like an existing record (or a near name for its parent). */
  duplicate: { what: 'self' | 'area' | 'folder' | 'project'; ref: string; name: string; id: string } | null;
  /** Action column: Done, Delete (Tasks), Archive, End (Recurring), Drop (Week priorities). */
  action: string | null;
  target: Target | null;
  /** The file's canonical values for the fields it changes (or sets, on a new row). */
  values: Record<string, Canon>;
  /** A task, project or recurring row's project / folder / area. */
  place: { area: PlaceRef | null; folder: PlaceRef | null; project: PlaceRef | null };
  /** A task row's block after the import, and before it. */
  block: Block | null;
  oldBlock: Block | null;
  /** The row's own new place (a new Areas, Folders or Projects row). */
  creates: string | null;
  /** A recurring change applies from this date (the first copy after the week). */
  appliesFrom: string | null;
  selectable: boolean;
  /** The starting selection (4: New and Changed ticked, the rest per 3.4). */
  selected: boolean;
}

export interface WeekView {
  days: string[];
  events: { date: string; start: string | null; end: string | null; title: string; allDay: boolean }[];
  /** Blocks in Dreda the file doesn't touch. */
  others: { date: string; start: string; end: string; title: string; mode: TimeMode }[];
}

export interface TimeReview {
  week: string;
  /** The zone the file is read in. */
  timeZone: string;
  shortest: number;
  hours: WeekHours;
  /** Said once at the top of the review. */
  notes: string[];
  rows: ReviewRow[];
  places: Record<string, NewPlace>;
  days: DayLoad[];
  weekView: WeekView;
}

export interface TimeLive {
  areas: FirestoreArea[];
  folders: FirestoreSection[];
  projects: FirestoreProject[];
  tasks: FirestoreTask[];
  priorities: FirestoreWeekPriority[];
  events: FirestoreCalendarEvent[];
  /** Refs in the file not found among the records: when the registry says each was deleted (null: never there). */
  retired: Record<string, Date | null>;
}

export interface TimeImportInput {
  file: Extract<FileRead, { ok: true }>;
  live: TimeLive;
  snapshot: Pick<FirestoreExportSnapshot, 'week' | 'sheets' | 'timeZone'> | null;
  /** The user's time zone now. */
  timeZone: string;
  /** Working hours from settings (the About sheet's win). */
  hours: WeekHours;
  now: Date;
  /** The week Plan your week exported, if any. */
  exportedWeek: string | null;
}

export interface ReviewChoices {
  /** Duplicate rows: use the existing record (default) or create a new one. */
  duplicates: Record<string, 'existing' | 'new'>;
  /** Block edits made in the review (dragging, or fixing in place). */
  overrides: Record<string, { date?: string | null; start?: string | null; end?: string | null }>;
}

export const NO_CHOICES: ReviewChoices = { duplicates: {}, overrides: {} };

// ---------------------------------------------------------------------------
// Cells

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const isClear = (v: unknown) => text(v).toUpperCase() === CLEAR;

type Read = { blank: true } | { blank: false; value: Canon; time?: string | null } | { problem: string };

/** One cell as the import reads it. A date cell can carry a time ("05/12/2026 14:00"). */
export function readCell(col: ColumnDef, value: unknown, today: { y: number; m: number; d: number }, lists: Record<string, string[]> = TIME_LISTS): Read {
  const raw = text(value);
  if (!raw && typeof value !== 'number') return { blank: true };
  if (isClear(value)) return { blank: false, value: '' };
  if (col.list) {
    const options = lists[col.list] ?? [];
    // Week priorities' Drop was Delete in the first files sent out.
    const word = col.list === 'Priority action' && normalizeName(raw) === 'delete' ? 'Drop' : raw;
    const found = options.find((o) => normalizeName(o) === normalizeName(word));
    return found ? { blank: false, value: found } : { problem: `${col.header}: use a value from the Lists sheet (${options.join(', ')}).` };
  }
  switch (col.type) {
    case 'date': {
      const d = readDate(value, today);
      if (!d.ok) return { problem: `${col.header}: ${d.reason}` };
      return d.date ? { blank: false, value: d.date, time: d.time } : { blank: true };
    }
    case 'time': {
      const t = readTime(value);
      if (!t.ok) return { problem: `${col.header}: ${t.reason}` };
      return t.time ? { blank: false, value: t.time } : { blank: true };
    }
    case 'number': {
      const n = Number(raw.replace(',', '.'));
      return Number.isFinite(n) && n >= 0 ? { blank: false, value: String(Math.round(n)) } : { problem: `${col.header}: write ${col.key === 'estimate' ? 'a number of minutes' : 'a whole number'}.` };
    }
    case 'amount': {
      // Plain numbers; a thousands space or comma and a currency word are tolerated.
      const cleaned = typeof value === 'number' ? String(value) : raw.replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
      const n = Number(cleaned);
      return cleaned !== '' && Number.isFinite(n) && n >= 0 ? { blank: false, value: String(Math.round(n * 100) / 100) } : { problem: `${col.header}: write an amount as a plain number, like 15000.` };
    }
    case 'month': {
      if (typeof value === 'number' && value > 20000) {
        const d = readDate(value, today);
        if (d.ok && d.date) return { blank: false, value: d.date.slice(0, 7) };
      }
      const exact = /^(\d{4})-(\d{1,2})$/.exec(raw);
      const slash = /^(\d{1,2})\/(\d{4})$/.exec(raw);
      const y = exact ? exact[1] : slash ? slash[2] : null;
      const mo = exact ? Number(exact[2]) : slash ? Number(slash[1]) : 0;
      return y && mo >= 1 && mo <= 12 ? { blank: false, value: `${y}-${String(mo).padStart(2, '0')}` } : { problem: `${col.header}: write the month as yyyy-mm, like 2027-01.` };
    }
    case 'tags':
      return { blank: false, value: raw.split(/[,;]/).map((x) => x.trim()).filter(Boolean).join(', ') };
    case 'subtasks':
      return { blank: false, value: raw.split(/\n|;/).map((x) => x.trim()).filter(Boolean).join('; ') };
    case 'refs': {
      const refs: string[] = [];
      for (const part of raw.split(/[,\s]+/).filter(Boolean)) {
        const p = parseRef(part);
        if (!p.ok) return { problem: `${col.header}: ${part} is not a Dreda ID.` };
        refs.push(p.occurrenceKey ? `${p.ref}@${p.occurrenceKey}` : p.ref);
      }
      return { blank: false, value: refs.join(', ') };
    }
    case 'week': {
      const m = /^(\d{4})-?W(\d{1,2})$/i.exec(raw);
      return m ? { blank: false, value: `${m[1]}-W${m[2].padStart(2, '0')}` } : { problem: `${col.header}: write the week as 2026-W50.` };
    }
    default:
      return { blank: false, value: raw };
  }
}

/** Dreda's value in the same canonical form (rows are built as the export writes them). */
export function canonOf(col: ColumnDef, value: unknown, today: { y: number; m: number; d: number }, lists: Record<string, string[]> = TIME_LISTS): Canon {
  const r = readCell(col, value, today, lists);
  return 'problem' in r || r.blank ? '' : r.value;
}

/** How a canonical value shows in the review: dates as the file writes them. */
export function shown(col: ColumnDef | undefined, value: Canon): string {
  if (!value) return 'empty';
  if (col?.type === 'date') return dateText(value);
  return value;
}

/** "Tue 08/12 14:00 to 15:30". */
export const blockText = (b: Block | null) => {
  if (!b || !b.date) return b?.start ? `${b.start} to ${b.end ?? '?'}` : 'no day';
  const day = `${DAY_SHORT[isoWeekday(b.date) - 1]} ${dateText(b.date).slice(0, 5)}`;
  return b.start ? `${day} ${b.start} to ${b.end ?? '?'}${b.mode === 'free' ? ' (not blocked)' : ''}` : `${day}, no time`;
};

// ---------------------------------------------------------------------------
// The review

const SAME_TOLERANCE_MS = 60_000;

export function planTimeImport(input: TimeImportInput, choices: ReviewChoices = NO_CHOICES): TimeReview {
  const { file, live } = input;
  const notes: string[] = [];

  // ---- The file's week and zone --------------------------------------------
  const aboutZone = file.about['Time zone'];
  const timeZone = aboutZone || input.timeZone;
  if (aboutZone && aboutZone !== input.timeZone) notes.push(`This file is in ${aboutZone}; you are in ${input.timeZone} now. Its dates and times are read in ${aboutZone}.`);
  const aboutWeek = /^\d{4}-W\d{2}$/.test(file.about.Week ?? '') ? file.about.Week : null;
  const todayLocal = localParts(input.now, timeZone).date;
  const week = aboutWeek ?? input.exportedWeek ?? input.snapshot?.week ?? isoWeekOf(addDaysTo(todayLocal, 7));
  if (aboutWeek && input.exportedWeek && aboutWeek !== input.exportedWeek) notes.push(`This file is for week ${Number(aboutWeek.slice(6))}; you exported week ${Number(input.exportedWeek.slice(6))}.`);
  const hours = (file.about['Working hours'] && parseWeekHours(file.about['Working hours'])) || input.hours;
  const shortest = Number.parseInt(file.about['Shortest block'] ?? '', 10) || SHORTEST_BLOCK;
  const [ty, tm, td] = todayLocal.split('-').map(Number);
  const today = { y: ty, m: tm, d: td };
  const days = weekDates(week);
  const monday = weekMonday(week) ?? days[0];
  const weekFrom = localInstant(monday, '00:00', timeZone);
  const weekTo = new Date(localInstant(addDaysTo(monday, 7), '00:00', timeZone).getTime() - 1);

  const unknown = file.sheets.flatMap((s) => s.unknownColumns.map((c) => `${s.def.name}: ${c}`));
  if (unknown.length) notes.push(`Columns Dreda does not know were ignored: ${unknown.join('; ')}.`);

  // ---- What is in Dreda ----------------------------------------------------
  const rowsOf = timeRowBuilder({ week, timeZone, now: input.now, areas: live.areas, folders: live.folders, projects: live.projects, tasks: live.tasks, priorities: live.priorities });
  const byRef = <T extends { ref?: string | null }>(list: T[]) => new Map(list.filter((x) => x.ref).map((x) => [x.ref as string, x]));
  const areaByRef = byRef(live.areas);
  const folderByRef = byRef(live.folders);
  const projectByRef = byRef(live.projects);
  const taskByRef = byRef(live.tasks);
  const priorityByRef = byRef(live.priorities);
  const activeAreas = live.areas.filter((a) => !a.archived);
  const activeFolders = live.folders.filter((f) => !f.archived);
  const activeProjects = live.projects.filter((p) => p.status !== 'Archived');
  const snapIndex = snapshotIndex(input.snapshot?.sheets as Parameters<typeof snapshotIndex>[0]);
  const snapshotRow = (sheet: SheetKey, ref: string) => snapIndex(sheet, ref) as Record<string, unknown> | null;

  // ---- New places named in the file (one record per name and parent) -------
  const places: Record<string, NewPlace> = {};
  const placeKey = (kind: NewPlace['kind'], name: string, parent: PlaceRef | null) => `${kind}:${parent ? ('id' in parent ? parent.id : parent.newKey) : '-'}:${normalizeName(name)}`;

  const rows: ReviewRow[] = [];
  const idCount = new Map<string, number>();
  let readOnlyEdited = 0;

  function baseRow(sheet: SheetKey, r: ReadRow, label: string): ReviewRow {
    return {
      key: `${sheet}:${r.rowNumber}`,
      sheet,
      rowNumber: r.rowNumber,
      label,
      ref: null,
      kind: 'new',
      tags: [],
      changes: [],
      problems: [],
      softLook: null,
      notes: [],
      conflicts: [],
      duplicate: null,
      action: null,
      target: null,
      values: {},
      place: { area: null, folder: null, project: null },
      block: null,
      oldBlock: null,
      creates: null,
      appliesFrom: null,
      selectable: true,
      selected: true,
    };
  }

  /** Reads every editable cell; problems go on the row. */
  function cellsOf(def: SheetDef, r: ReadRow, row: ReviewRow) {
    const out: Record<string, Read> = {};
    for (const col of def.columns) {
      if (col.readOnly || col.key === 'id') continue;
      const read = readCell(col, r.cells[col.key], today);
      if ('problem' in read) row.problems.push(read.problem);
      out[col.key] = read;
    }
    return out;
  }
  const val = (cells: Record<string, Read>, key: string): Canon | undefined => {
    const c = cells[key];
    return c && !('problem' in c) && !c.blank ? c.value : undefined;
  };

  /** Reads the ID cell: the record kind it names, or a problem on the row. */
  function readId(def: SheetDef, r: ReadRow, row: ReviewRow): { ref: string; occurrenceKey: string | null } | null {
    const raw = text(r.cells.id);
    if (!raw) return null;
    const p = parseRef(raw);
    if (!p.ok) {
      row.problems.push(refProblemText(p.problem));
      return { ref: raw, occurrenceKey: null };
    }
    row.ref = p.occurrenceKey ? `${p.ref}@${p.occurrenceKey}` : p.ref;
    idCount.set(`${def.name}|${row.ref}`, (idCount.get(`${def.name}|${row.ref}`) ?? 0) + 1);
    if (!prefixFits(def, p.ref)) row.problems.push(`This ID (${p.ref}) does not belong on the ${def.name} sheet.`);
    return { ref: p.ref, occurrenceKey: p.occurrenceKey };
  }

  /** An ID that reads but names no live record. */
  function missing(row: ReviewRow, ref: string, archivedAt?: Date | null) {
    const when = archivedAt ?? live.retired[ref];
    if (when) row.problems.push(`This was deleted on ${dateText(localParts(when, timeZone).date).slice(0, 5)}.`);
    else row.problems.push('This ID is not in your Dreda.');
  }

  /**
   * The cells the file changes on an existing record, with conflicts.
   * `liveRow` is the record as the export writes it.
   */
  function diff(def: SheetDef, sheet: SheetKey, r: ReadRow, row: ReviewRow, cells: Record<string, Read>, liveRow: Record<string, unknown>, ref: string, updatedAt: Date | null, skip: string[] = []) {
    const snap = snapshotRow(sheet, row.ref ?? ref);
    let lateRecord = false;
    if (!snap && updatedAt) {
      const last = readDate(r.readOnly.lastChanged, today);
      if (last.ok && last.date) {
        const lastAt = localInstant(last.date, last.time ?? '00:00', timeZone).getTime();
        lateRecord = updatedAt.getTime() > lastAt + SAME_TOLERANCE_MS;
      }
    }
    for (const col of def.columns) {
      if (col.readOnly || col.key === 'id' || col.key === 'action' || col.inputOnNew || skip.includes(col.key)) continue;
      const c = cells[col.key];
      if (!c || 'problem' in c || c.blank) continue;
      const fileValue = c.value;
      const dreda = canonOf(col, liveRow[col.key], today);
      if (fileValue === dreda) continue;
      if (snap && col.key in snap && canonOf(col, snap[col.key], today) === fileValue) continue; // the file kept what was exported
      row.values[col.key] = fileValue;
      row.changes.push({ key: col.key, label: col.header, from: shown(col, dreda), to: shown(col, fileValue) });
      const movedInDreda = snap ? col.key in snap && canonOf(col, snap[col.key], today) !== dreda : lateRecord;
      if (movedInDreda) row.conflicts.push({ key: col.key, label: col.header, dreda: shown(col, dreda), file: shown(col, fileValue) });
    }
    // Read-only cells changed (and the project's Area and Folder on a task).
    for (const col of def.columns) {
      const ro = col.inputOnNew ? r.cells[col.key] : r.readOnly[col.key];
      if (!(col.readOnly || col.inputOnNew) || col.key === 'lastChanged' || ro === undefined || text(ro) === '') continue;
      if (canonOf({ ...col, readOnly: false, type: col.type }, ro, today) !== canonOf(col, liveRow[col.key], today)) {
        readOnlyEdited++;
        break;
      }
    }
  }

  const action = (cells: Record<string, Read>) => val(cells, 'action') ?? null;

  // ---- Places, by ID then name --------------------------------------------
  function findArea(id: Canon | undefined, name: Canon | undefined, row: ReviewRow): PlaceRef | null {
    if (id) {
      const a = areaByRef.get(parseRef(id).ok ? (parseRef(id) as { ref: string }).ref : id);
      if (a && !a.archived) {
        if (name && normalizeName(name) !== normalizeName(a.name)) row.notes.push(`Area name did not match; used ${a.name}.`);
        return { id: a.id };
      }
      row.problems.push(`Area ID ${id} is not in your Dreda.`);
      return null;
    }
    if (!name) return null;
    const exact = activeAreas.find((a) => normalizeName(a.name) === normalizeName(name));
    if (exact) return { id: exact.id };
    const near = activeAreas.find((a) => isNear(a.name, name));
    if (near && !row.duplicate) {
      row.duplicate = { what: 'area', ref: near.ref ?? '', name: near.name, id: near.id };
      if ((choices.duplicates[row.key] ?? 'existing') === 'existing') return { id: near.id };
    }
    return { newKey: newPlace('area', name, null, null).key };
  }

  function findFolder(id: Canon | undefined, name: Canon | undefined, area: PlaceRef | null, row: ReviewRow): PlaceRef | null {
    if (id) {
      const f = folderByRef.get(parseRef(id).ok ? (parseRef(id) as { ref: string }).ref : id);
      if (f && !f.archived) {
        if (name && normalizeName(name) !== normalizeName(f.name)) row.notes.push(`Folder name did not match; used ${f.name}.`);
        return { id: f.id };
      }
      row.problems.push(`Folder ID ${id} is not in your Dreda.`);
      return null;
    }
    if (!name || !area) return null;
    if ('id' in area) {
      const inArea = activeFolders.filter((f) => f.areaId === area.id);
      const exact = inArea.find((f) => normalizeName(f.name) === normalizeName(name));
      if (exact) return { id: exact.id };
      const near = inArea.find((f) => isNear(f.name, name));
      if (near && !row.duplicate) {
        row.duplicate = { what: 'folder', ref: near.ref ?? '', name: near.name, id: near.id };
        if ((choices.duplicates[row.key] ?? 'existing') === 'existing') return { id: near.id };
      }
    }
    return { newKey: newPlace('folder', name, area, null).key };
  }

  function findProject(id: Canon | undefined, name: Canon | undefined, folder: PlaceRef | null, area: PlaceRef | null, row: ReviewRow): PlaceRef | null {
    if (id) {
      const p = projectByRef.get(parseRef(id).ok ? (parseRef(id) as { ref: string }).ref : id);
      if (p && p.status !== 'Archived') {
        if (name && normalizeName(name) !== normalizeName(p.name)) row.notes.push(`Project name did not match; used ${p.name}.`);
        return { id: p.id };
      }
      row.problems.push(`Project ID ${id} is not in your Dreda.`);
      return null;
    }
    if (!name) return null;
    if (folder && 'id' in folder) {
      const inFolder = activeProjects.filter((p) => p.bucketId === folder.id);
      const exact = inFolder.find((p) => normalizeName(p.name) === normalizeName(name));
      if (exact) return { id: exact.id };
      const near = inFolder.find((p) => isNear(p.name, name));
      if (near && !row.duplicate) {
        row.duplicate = { what: 'project', ref: near.ref ?? '', name: near.name, id: near.id };
        if ((choices.duplicates[row.key] ?? 'existing') === 'existing') return { id: near.id };
      }
    }
    if (!folder) {
      // No folder named: an existing project known by its name alone.
      const same = activeProjects.filter((p) => normalizeName(p.name) === normalizeName(name));
      if (same.length === 1) return { id: same[0].id };
      return null;
    }
    return { newKey: newPlace('project', name, area, folder).key };
  }

  function newPlace(kind: NewPlace['kind'], name: string, area: PlaceRef | null, folder: PlaceRef | null, rowKey: string | null = null): NewPlace {
    const parent = kind === 'area' ? null : kind === 'folder' ? area : folder;
    const key = placeKey(kind, name, parent);
    const known = places[key];
    if (known) {
      if (rowKey && !known.rowKey) known.rowKey = rowKey;
      return known;
    }
    const p: NewPlace = { key, kind, name, area, folder, rowKey };
    places[key] = p;
    return p;
  }

  const sheetOf = (key: SheetKey): ReadSheet | undefined => file.sheets.find((s) => SHEET_KEYS[s.def.name] === key);

  // ---- Areas ---------------------------------------------------------------
  for (const r of sheetOf('areas')?.rows ?? []) {
    const def = sheetOf('areas')!.def;
    const row = baseRow('areas', r, text(r.cells.name) || 'Area');
    const cells = cellsOf(def, r, row);
    const id = readId(def, r, row);
    row.action = action(cells);
    if (id && row.problems.length === 0) {
      const a = areaByRef.get(id.ref);
      if (!a) missing(row, id.ref);
      else if (a.archived) missing(row, id.ref, a.updatedAt?.toDate() ?? null);
      else {
        row.target = { kind: 'area', id: a.id };
        diff(def, 'areas', r, row, cells, rowsOf.area(a), id.ref, a.updatedAt?.toDate() ?? null);
      }
    } else if (!id) {
      const name = val(cells, 'name');
      if (!name) row.problems.push('A new area needs a name.');
      else {
        const same = activeAreas.find((a) => normalizeName(a.name) === normalizeName(name));
        if (same) row.duplicate = { what: 'self', ref: same.ref ?? '', name: same.name, id: same.id };
        if (!same || choices.duplicates[row.key] === 'new') row.creates = newPlace('area', name, null, null, row.key).key;
        row.values = { name, ...(val(cells, 'colour') ? { colour: val(cells, 'colour')! } : {}) };
      }
    }
    rows.push(row);
  }

  // ---- Folders -------------------------------------------------------------
  for (const r of sheetOf('folders')?.rows ?? []) {
    const def = sheetOf('folders')!.def;
    const row = baseRow('folders', r, text(r.cells.name) || 'Folder');
    const cells = cellsOf(def, r, row);
    const id = readId(def, r, row);
    row.action = action(cells);
    if (id && row.problems.length === 0) {
      const f = folderByRef.get(id.ref);
      if (!f) missing(row, id.ref);
      else if (f.archived) missing(row, id.ref, f.updatedAt?.toDate() ?? null);
      else {
        row.target = { kind: 'folder', id: f.id };
        diff(def, 'folders', r, row, cells, rowsOf.folder(f), id.ref, f.updatedAt?.toDate() ?? null, ['area']);
        // A new Area moves the folder (by ID, else by name).
        if (row.values.areaId !== undefined || (val(cells, 'area') && normalizeName(val(cells, 'area')!) !== normalizeName(rowsOf.folder(f).area))) {
          const to = findArea(val(cells, 'areaId'), val(cells, 'area'), row);
          if (to && !('id' in to && to.id === f.areaId)) {
            row.place.area = to;
            if (!row.changes.some((c) => c.key === 'areaId')) row.changes.push({ key: 'areaId', label: 'Area', from: rowsOf.folder(f).area, to: val(cells, 'area') ?? val(cells, 'areaId') ?? '' });
            row.values.areaId = 'id' in to ? to.id : to.newKey;
          } else delete row.values.areaId;
        }
      }
    } else if (!id) {
      const name = val(cells, 'name');
      const area = findArea(val(cells, 'areaId'), val(cells, 'area'), row);
      if (!name) row.problems.push('A new folder needs a name.');
      else if (!area) row.problems.push('A new folder needs its Area (an Area ID, or the area’s name).');
      else {
        row.place.area = area;
        const same = 'id' in area ? activeFolders.find((f) => f.areaId === area.id && normalizeName(f.name) === normalizeName(name)) : undefined;
        if (same) row.duplicate = { what: 'self', ref: same.ref ?? '', name: same.name, id: same.id };
        if (!same || choices.duplicates[row.key] === 'new') row.creates = newPlace('folder', name, area, null, row.key).key;
        row.values = { name };
      }
    }
    rows.push(row);
  }

  // ---- Projects ------------------------------------------------------------
  for (const r of sheetOf('projects')?.rows ?? []) {
    const def = sheetOf('projects')!.def;
    const row = baseRow('projects', r, text(r.cells.name) || 'Project');
    const cells = cellsOf(def, r, row);
    const id = readId(def, r, row);
    row.action = action(cells);
    if (id && row.problems.length === 0) {
      const p = projectByRef.get(id.ref);
      if (!p) missing(row, id.ref);
      else if (p.status === 'Archived') missing(row, id.ref, p.updatedAt?.toDate() ?? null);
      else {
        row.target = { kind: 'project', id: p.id };
        const liveRow = rowsOf.project(p);
        diff(def, 'projects', r, row, cells, liveRow, id.ref, p.updatedAt?.toDate() ?? null, ['area', 'areaId', 'folder', 'folderId']);
        // A new Folder moves the project and its tasks.
        const folderId = val(cells, 'folderId');
        const folderName = val(cells, 'folder');
        const movedById = folderId && canonOf(def.columns.find((c) => c.key === 'folderId')!, folderId, today) !== liveRow.folderId;
        const movedByName = !folderId && folderName && normalizeName(folderName) !== normalizeName(String(liveRow.folder));
        if (movedById || movedByName) {
          const area = findArea(val(cells, 'areaId'), val(cells, 'area'), row) ?? (p.areaId ? { id: p.areaId } : null);
          const to = findFolder(folderId, folderName, area, row);
          if (to && !('id' in to && to.id === p.bucketId)) {
            const toArea = 'id' in to ? { id: live.folders.find((f) => f.id === to.id)?.areaId ?? '' } : area;
            row.place = { area: toArea, folder: to, project: null };
            row.values.folderId = 'id' in to ? to.id : to.newKey;
            row.changes.push({ key: 'folderId', label: 'Folder', from: String(liveRow.folder) || 'none', to: folderName ?? folderId ?? '' });
          }
        }
      }
    } else if (!id) {
      const name = val(cells, 'name');
      const area = findArea(val(cells, 'areaId'), val(cells, 'area'), row);
      const folder = findFolder(val(cells, 'folderId'), val(cells, 'folder'), area, row);
      if (!name) row.problems.push('A new project needs a name.');
      else if (!folder || !area) row.problems.push('A new project needs its Area and Folder (IDs, or names).');
      else {
        row.place = { area, folder, project: null };
        const same = 'id' in folder ? activeProjects.find((p) => p.bucketId === folder.id && normalizeName(p.name) === normalizeName(name)) : undefined;
        if (same) row.duplicate = { what: 'self', ref: same.ref ?? '', name: same.name, id: same.id };
        if (!same || choices.duplicates[row.key] === 'new') row.creates = newPlace('project', name, area, folder, row.key).key;
        for (const k of ['name', 'status', 'priority', 'start', 'due', 'colour', 'notes']) {
          const v = val(cells, k);
          if (v !== undefined) row.values[k] = v;
        }
      }
    }
    rows.push(row);
  }

  // ---- Tasks' and recurring tasks' project ---------------------------------
  function projectFor(cells: Record<string, Read>, row: ReviewRow, isNew: boolean): PlaceRef | null {
    const id = val(cells, 'projectId');
    const name = val(cells, 'project');
    const areaName = val(cells, 'area');
    const folderName = val(cells, 'folder');
    if (id) return findProject(id, name, null, null, row);
    if (!name) return null;
    if (areaName && folderName) {
      const area = findArea(undefined, areaName, row);
      const folder = findFolder(undefined, folderName, area, row);
      row.place.area = area;
      row.place.folder = folder;
      return findProject(undefined, name, folder, area, row);
    }
    const found = findProject(undefined, name, null, null, row);
    if (!found && isNew) row.problems.push('Name its Area, Folder and Project, or give a Project ID.');
    return found;
  }

  // ---- Recurring -----------------------------------------------------------
  const firstAfter = (s: FirestoreTask) => occurrencesInRange(s, new Date(weekTo.getTime() + 1), new Date(weekTo.getTime() + 400 * 86_400_000))[0]?.occurrenceKey ?? null;
  for (const r of sheetOf('recurring')?.rows ?? []) {
    const def = sheetOf('recurring')!.def;
    const row = baseRow('recurring', r, text(r.cells.title) || 'Repeating task');
    const cells = cellsOf(def, r, row);
    const id = readId(def, r, row);
    row.action = action(cells);
    const repeats = val(cells, 'repeats');
    if (repeats && parseRepeats(repeats).invalid) row.problems.push('Repeats: write it as Daily, Weekdays, Weekly on Mon and Thu, Every 2 weeks or Monthly.');
    if (id && row.problems.length === 0) {
      const s = taskByRef.get(id.ref);
      if (!s || !isRecurring(s)) missing(row, id.ref);
      else if (s.archived) missing(row, id.ref, s.updatedAt?.toDate() ?? null);
      else {
        row.target = { kind: 'recurring', id: s.id };
        const liveRow = rowsOf.recurring(s);
        if (!liveRow) row.problems.push('This repeating task has ended.');
        else {
          diff(def, 'recurring', r, row, cells, liveRow, id.ref, s.updatedAt?.toDate() ?? null, ['projectId', 'project']);
          if (row.values.repeats && normalizeName(row.values.repeats) === normalizeName(String(liveRow.repeats))) {
            delete row.values.repeats;
            row.changes = row.changes.filter((c) => c.key !== 'repeats');
          }
          const project = val(cells, 'projectId') || val(cells, 'project') ? projectFor(cells, row, false) : null;
          if (project && !('id' in project && project.id === s.projectId)) {
            row.place.project = project;
            row.values.projectId = 'id' in project ? project.id : project.newKey;
            row.changes.push({ key: 'projectId', label: 'Project', from: String(liveRow.project) || 'none', to: val(cells, 'project') ?? val(cells, 'projectId') ?? '' });
          }
          if (row.changes.length || row.action) {
            row.appliesFrom = firstAfter(s);
            if (!row.appliesFrom) row.problems.push('This repeating task has no copies after this week to change.');
            else row.notes.push(`Applies from ${DAY_SHORT[isoWeekday(row.appliesFrom) - 1]} ${dateText(row.appliesFrom)}. This week's copies keep what they have.`);
          }
        }
      }
    } else if (!id) {
      const title = val(cells, 'title');
      if (!title) row.problems.push('A new repeating task needs a name.');
      if (!repeats) row.problems.push('A new repeating task needs Repeats.');
      if (!val(cells, 'starts')) row.problems.push('A new repeating task needs Starts (its first date).');
      const project = projectFor(cells, row, true);
      if (project) row.place.project = project;
      else if (!row.problems.length) row.problems.push('Name its Area, Folder and Project, or give a Project ID.');
      for (const col of def.columns) {
        const v = val(cells, col.key);
        if (v !== undefined && !col.readOnly && col.key !== 'action') row.values[col.key] = v;
      }
    }
    rows.push(row);
  }

  // ---- Tasks ---------------------------------------------------------------
  const inFile = new Set<string>(); // task ids and occurrence ids the file holds
  const blocks: PlannedBlock[] = [];
  const openInProject = (projectId: string) => live.tasks.filter((t) => !t.archived && !isRecurring(t) && t.projectId === projectId && !t.done && t.status !== 'Cancelled');
  const liveBlock = (t: TaskItem): Block => {
    const b = rowsOf.blockOf(t);
    return { date: b.date ? toIso(b.date) : null, start: b.start || null, end: b.end || null, mode: effectiveTimeMode(t) };
  };

  for (const r of sheetOf('tasks')?.rows ?? []) {
    const def = sheetOf('tasks')!.def;
    const override = choices.overrides[`tasks:${r.rowNumber}`];
    const rr: ReadRow = override
      ? { ...r, cells: { ...r.cells, ...(override.date !== undefined ? { date: override.date ? dateText(override.date) : CLEAR } : {}), ...(override.start !== undefined ? { start: override.start ?? CLEAR } : {}), ...(override.end !== undefined ? { end: override.end ?? '' } : {}) } }
      : r;
    const row = baseRow('tasks', rr, text(rr.cells.title) || 'Task');
    const cells = cellsOf(def, rr, row);
    const id = readId(def, rr, row);
    row.action = action(cells);
    // A time written in the Date cell ("05/12/2026 14:00") is the Start.
    const dateCell = cells.date;
    if (dateCell && !('problem' in dateCell) && !dateCell.blank && dateCell.time && !val(cells, 'start')) cells.start = { blank: false, value: dateCell.time };

    let existing: TaskItem | null = null;
    let seriesStatus: TaskStatus = 'Pending';
    if (id && row.problems.length === 0) {
      const t = taskByRef.get(id.ref);
      if (!t) missing(row, id.ref);
      else if (t.archived) missing(row, id.ref, t.updatedAt?.toDate() ?? null);
      else if (isRecurring(t)) {
        if (!id.occurrenceKey) row.problems.push(`A copy of a repeating task needs its date, like ${id.ref}@${days[0]}. Change the series on the Recurring sheet.`);
        else {
          const o = occurrenceFor(t, id.occurrenceKey);
          if (!o) row.problems.push('This copy is not in its series any more.');
          else {
            existing = o;
            row.target = { kind: 'occurrence', seriesId: t.id, key: id.occurrenceKey };
            inFile.add(`${t.id}@${id.occurrenceKey}`);
          }
        }
      } else {
        existing = t;
        row.target = { kind: 'task', id: t.id };
        inFile.add(t.id);
      }
    }

    // Block fields are worked out together below.
    const blockKeys = ['date', 'start', 'end', 'blockTime'];
    if (existing) {
      seriesStatus = (existing.status ?? 'Pending') as TaskStatus;
      const liveRow = rowsOf.task(existing);
      const updatedAt = (existing.seriesId ? live.tasks.find((x) => x.id === existing!.seriesId)?.updatedAt : existing.updatedAt)?.toDate() ?? null;
      diff(def, 'tasks', rr, row, cells, liveRow, id!.ref, updatedAt, [...blockKeys, 'projectId', 'project']);
      // A move to another project (by ID, else by name).
      const pid = val(cells, 'projectId');
      const pname = val(cells, 'project');
      const movedById = pid && pid !== canonOf(def.columns.find((c) => c.key === 'projectId')!, liveRow.projectId, today);
      const movedByName = !pid && pname && normalizeName(pname) !== normalizeName(String(liveRow.project));
      if (movedById || movedByName) {
        if (existing.seriesId) row.notes.push('A copy of a repeating task keeps its series’ project; the Project change was ignored.');
        else {
          const to = projectFor(cells, row, false);
          if (to && !('id' in to && to.id === existing.projectId)) {
            row.place.project = to;
            row.values.projectId = 'id' in to ? to.id : to.newKey;
            row.changes.push({ key: 'projectId', label: 'Project', from: String(liveRow.project) || 'none', to: pname ?? pid ?? '' });
            const snap = snapshotRow('tasks', row.ref!);
            if (snap && canonOf(def.columns.find((c) => c.key === 'projectId')!, snap.projectId, today) !== canonOf(def.columns.find((c) => c.key === 'projectId')!, liveRow.projectId, today)) {
              row.conflicts.push({ key: 'projectId', label: 'Project', dreda: String(liveRow.project), file: pname ?? pid ?? '' });
            }
          }
        }
      }
      if (existing.seriesId) {
        for (const k of ['subtasks', 'tags', 'weekPriority']) {
          if (row.values[k] === undefined || k === 'weekPriority') continue;
          delete row.values[k];
          row.changes = row.changes.filter((c) => c.key !== k);
          row.notes.push(`A copy of a repeating task shares its series’ ${k}; that change was ignored.`);
        }
      }
      row.oldBlock = liveBlock(existing);
    } else if (!id) {
      const title = val(cells, 'title');
      if (!title) row.problems.push('A new task needs a name.');
      const project = projectFor(cells, row, true);
      if (project) row.place.project = project;
      for (const col of def.columns) {
        const v = val(cells, col.key);
        if (v !== undefined && !col.readOnly && col.key !== 'action' && !blockKeys.includes(col.key)) row.values[col.key] = v;
      }
      // A new task with the title of an open task in the same project.
      if (title && project && 'id' in project) {
        const same = openInProject(project.id).find((t) => normalizeName(t.title) === normalizeName(title));
        if (same && !row.duplicate) {
          row.duplicate = { what: 'self', ref: same.ref ?? '', name: same.title, id: same.id };
          if ((choices.duplicates[row.key] ?? 'existing') === 'existing') {
            existing = same;
            row.target = { kind: 'task', id: same.id };
            row.oldBlock = liveBlock(same);
            inFile.add(same.id);
          }
        }
      }
    }

    // ---- The block ----
    if (!row.problems.length) {
      const before = row.oldBlock;
      const get = (k: string) => cells[k] as Read | undefined;
      const changedTo = (k: string): Canon | undefined | null => {
        const c = get(k);
        if (!c || 'problem' in c || c.blank) return undefined; // no change
        return c.value === '' ? null : c.value; // null: CLEAR
      };
      let date = before?.date ?? null;
      let start = before?.start ?? null;
      let end = before?.end ?? null;
      let mode: TimeMode = before?.mode ?? 'blocked';
      const d = changedTo('date');
      const s = changedTo('start');
      const e = changedTo('end');
      const bt = changedTo('blockTime');
      if (d !== undefined) date = d;
      if (d === null) {
        start = null;
        end = null;
      }
      if (s === null) {
        start = null;
        end = null;
      } else if (s !== undefined) start = s;
      if (e !== undefined && s !== null) end = e;
      // Start with Estimate and no End: End is Start plus Estimate.
      if (start && s !== undefined && e === undefined && (!end || !before?.start)) {
        const est = Number(val(cells, 'estimate') ?? (existing ? rowsOf.task(existing).estimate : '') ?? '');
        // Past midnight it wraps, and the check says to split it.
        end = est > 0 ? timeOf((minutesOf(start) + est) % (24 * 60)) : null;
      }
      if (bt !== undefined) mode = bt === 'No' ? 'free' : 'blocked';
      else if (start && !before?.start) mode = 'blocked'; // Yes whenever Start is filled
      const after: Block = { date, start, end, mode };
      const same = before && before.date === after.date && before.start === after.start && before.end === after.end && (before.mode === after.mode || !after.start);
      if (!existing || !same) {
        if (after.date || after.start) row.block = after;
        if (existing && !same) {
          row.values.block = 'set';
          row.changes.push({ key: 'block', label: 'Time', from: blockText(before), to: after.start || after.date ? blockText(after) : 'no time' });
          const snap = snapshotRow('tasks', row.ref!);
          if (snap) {
            const snapBlock = `${canonOf(def.columns.find((c) => c.key === 'date')!, snap.date, today)}|${snap.start ?? ''}|${snap.end ?? ''}`;
            if (snapBlock !== `${before?.date ?? ''}|${before?.start ?? ''}|${before?.end ?? ''}`) row.conflicts.push({ key: 'block', label: 'Time', dreda: blockText(before), file: blockText(after) });
          }
        }
      } else row.block = before;
      if (row.block?.start || row.block?.end || (row.block && !existing) || row.values.block) {
        blocks.push({
          key: row.key,
          label: row.label,
          date: row.block?.date ?? null,
          start: row.block?.start ?? null,
          end: row.block?.end ?? null,
          mode: row.block?.mode ?? 'blocked',
          status: ((val(cells, 'status') as TaskStatus) ?? (row.action === 'Done' ? 'Done' : seriesStatus)) as TaskStatus,
          estimate: Number(val(cells, 'estimate') ?? (existing ? rowsOf.task(existing).estimate ?? 0 : 0)) || null,
          due: (row.values.due ?? (existing ? toIso(String(rowsOf.task(existing).due)) : null)) || null,
          checked: !existing || Boolean(row.values.block),
        });
      }
    }
    rows.push(row);
  }

  // ---- Week priorities -----------------------------------------------------
  const prioritiesSheet = sheetOf('priorities');
  const perWeek = new Map<string, number>();
  for (const r of prioritiesSheet?.rows ?? []) {
    const def = prioritiesSheet!.def;
    const row = baseRow('priorities', r, text(r.cells.title) || 'Priority');
    const cells = cellsOf(def, r, row);
    const id = readId(def, r, row);
    row.action = action(cells);
    if (id && row.problems.length === 0) {
      const p = priorityByRef.get(id.ref);
      if (!p) missing(row, id.ref);
      else {
        row.target = { kind: 'priority', id: p.id };
        diff(def, 'priorities', r, row, cells, rowsOf.priority(p), id.ref, p.updatedAt?.toDate() ?? null);
        const w = row.values.week ?? p.week;
        if (row.action !== 'Drop') perWeek.set(w, (perWeek.get(w) ?? 0) + 1);
      }
    } else if (!id) {
      const title = val(cells, 'title');
      const rank = val(cells, 'rank');
      if (!title) row.problems.push('A new priority needs a name.');
      if (!rank) row.problems.push('A new priority needs a Rank (1, 2 or 3).');
      for (const col of def.columns) {
        const v = val(cells, col.key);
        if (v !== undefined && !col.readOnly && col.key !== 'action') row.values[col.key] = v;
      }
      row.values.week = row.values.week ?? week;
      perWeek.set(row.values.week, (perWeek.get(row.values.week) ?? 0) + 1);
    }
    rows.push(row);
  }
  // Priorities in Dreda the file doesn't mention still count toward three.
  for (const p of live.priorities) {
    if (rows.some((r) => r.target?.kind === 'priority' && r.target.id === p.id)) continue;
    perWeek.set(p.week, (perWeek.get(p.week) ?? 0) + 1);
  }
  for (const row of rows) {
    if (row.sheet !== 'priorities' || row.action === 'Drop') continue;
    const w = row.values.week ?? live.priorities.find((p) => row.target?.kind === 'priority' && p.id === row.target.id)?.week;
    if (w && (perWeek.get(w) ?? 0) > 3) row.problems.push(`Week ${Number(w.slice(6))} has more than three priorities. Set one\u2019s Action to Drop.`);
  }

  // ---- Same ID twice -------------------------------------------------------
  for (const row of rows) {
    const def = file.sheets.find((s) => SHEET_KEYS[s.def.name] === row.sheet)?.def;
    if (row.ref && def && (idCount.get(`${def.name}|${row.ref}`) ?? 0) > 1) row.problems.push('This ID is on more than one row.');
  }

  // ---- Time checks on the week as it will be --------------------------------
  const deletedHere = new Set(rows.filter((r) => r.sheet === 'tasks' && r.action === 'Delete' && r.target).map((r) => (r.target!.kind === 'occurrence' ? `${r.target!.seriesId}@${r.target!.key}` : (r.target as { id: string }).id)));
  const others: WeekView['others'] = [];
  for (const t of <TaskItem[]>[...live.tasks.filter((x) => !x.archived && !isRecurring(x)), ...live.tasks.filter((x) => !x.archived && isRecurring(x)).flatMap((s) => occurrencesInRange(s, weekFrom, weekTo))]) {
    const id = t.seriesId ? `${t.seriesId}@${t.occurrenceKey}` : t.id;
    if (inFile.has(id) || deletedHere.has(id) || t.allDay || !t.startTime || !t.dueDate || t.status === 'Cancelled') continue;
    if (t.dueDate.toMillis() < weekFrom.getTime() || t.startTime.toMillis() > weekTo.getTime()) continue;
    const b = liveBlock(t);
    if (!b.date || !b.start || !b.end) continue;
    blocks.push({ key: `live:${id}`, label: t.title, date: b.date, start: b.start, end: b.end, mode: b.mode, status: (t.status ?? 'Pending') as TaskStatus, estimate: null, due: null, checked: false });
    others.push({ date: b.date, start: b.start, end: b.end, title: t.title, mode: b.mode });
  }
  // Blocks the file deletes or marks done stay as they are; blocks it clears are gone.
  const linkedEventIds = new Set(live.tasks.flatMap((t) => Object.values(t.googleSync?.googleEventIds ?? {})));
  const events: FixedEvent[] = live.events
    .filter((e) => !e.linkedTaskId && !linkedEventIds.has(e.googleEventId))
    .filter((e) => e.endAt.toMillis() > weekFrom.getTime() && e.startAt.toMillis() <= weekTo.getTime())
    .map((e) => {
      const s = localParts(e.startAt.toDate(), timeZone);
      const en = localParts(e.endAt.toDate(), timeZone);
      if (e.allDay) return { title: e.title, date: e.start.date ?? s.date, start: null, end: null, allDay: true, blocks: e.blocksTime };
      return { title: e.title, date: s.date, start: s.time, end: en.date === s.date ? en.time : '23:59', allDay: false, blocks: e.blocksTime };
    });
  const result = checkBlocks({ week, timeZone, hours, shortest, blocks, events });
  for (const row of rows) {
    const check = result.rows[row.key];
    if (!check) continue;
    row.problems.push(...check.problems);
    row.softLook = check.outsideWeek;
    row.notes.push(...check.notes);
    if (check.clash) {
      row.tags.push('clash');
      row.notes.push(`Clashes with ${check.clashWith.join(', ')}.`);
    }
    if (check.outsideHours) row.tags.push('outside');
  }

  // ---- Tags and the starting selection ---------------------------------------
  for (const row of rows) {
    const isNewRow = !row.target && !row.problems.some((p) => /not in your Dreda|deleted on|typing mistake|not a Dreda ID|does not start/.test(p)) && !text(file.sheets.find((s) => SHEET_KEYS[s.def.name] === row.sheet)?.rows.find((x) => x.rowNumber === row.rowNumber)?.cells.id);
    if (row.problems.length) row.kind = 'look';
    else if (isNewRow) row.kind = 'new';
    else if (row.changes.length || row.action) row.kind = 'changed';
    else row.kind = 'unchanged';
    const tags = new Set<Tag>(row.tags);
    if (row.kind === 'look') tags.add('look');
    if (row.kind === 'new') tags.add('new');
    if (row.kind === 'changed') tags.add('changed');
    if (row.kind === 'unchanged') tags.add('unchanged');
    if (row.conflicts.length) tags.add('conflict');
    if (row.duplicate) tags.add('duplicate');
    if (row.softLook) tags.add('look');
    row.tags = (['new', 'changed', 'unchanged', 'conflict', 'duplicate', 'look', 'clash', 'outside'] as Tag[]).filter((t) => tags.has(t));
    row.selectable = row.kind !== 'look' && row.kind !== 'unchanged';
    row.selected = row.selectable && !row.conflicts.length && !row.duplicate && !tags.has('clash') && !row.softLook;
  }
  if (readOnlyEdited) notes.push(`Read-only columns were changed on ${readOnlyEdited} ${readOnlyEdited === 1 ? 'row' : 'rows'} and ignored.`);

  return {
    week,
    timeZone,
    shortest,
    hours,
    notes,
    rows,
    places,
    days: result.days,
    weekView: { days, events: events.map(({ blocks: _b, ...e }) => (void _b, e)), others },
  };
}

function toIso(ddmmyyyy: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(ddmmyyyy);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** Counts for the review's tabs: rows per sheet that are not Unchanged. */
export function tabCounts(review: TimeReview): Record<SheetKey, number> {
  const out = { areas: 0, folders: 0, projects: 0, recurring: 0, tasks: 0, priorities: 0 } as Record<SheetKey, number>;
  for (const r of review.rows) if (r.kind !== 'unchanged') out[r.sheet]++;
  return out;
}
