// Applying a reviewed Time file (brief 3 Dec 2026, data workflow, 5): the
// ticked rows become one plan for the 24 November runner (importRunner.ts),
// chunks of 20 records of any kind, parents first (areas, folders,
// projects, recurring tasks, tasks, priorities). New records get their id
// and ref in the plan, before any write. Every update keeps the values it
// replaces, so Undo puts moved and cleared blocks back where they were and
// leaves a record changed again since alone (listed in its report).
//
// Updates are built by the app's own patch builders (shared/tasks/
// taskPatches.ts), the same ones the task form and the Calendar drag use.
//
// Pure: ids, refs, documents and the server time are passed in.

import { Timestamp } from 'firebase/firestore';
import type { FirestoreProject, FirestoreTask, FirestoreWeekPriority, Priority, TaskStatus, TimeMode } from '@/src/shared/firestore/types';
import type { RefKind } from '@/src/shared/refs/format';
import { parseRepeats } from '@/src/shared/import/taskList';
import { CHUNK, countPlan, failureText } from '@/src/shared/import/importRunner';
import { itemOps, statusOp, type ImportPlan, type PlanItem, type RecordWrite, type WriteOp } from '@/src/shared/import/importLog';
import { clearTimesPatch, fieldsPatch, occurrencePatch, statusPatch, timesPatch, type PatchValues } from '@/src/shared/tasks/taskPatches';
import { occurrenceFor } from '@/src/shared/tasks/recurringTasks';
import { planDelete, planEdit, type SeriesWrite, type TaskForm } from '@/src/shared/tasks/recurringPlan';
import { formatRRule, parseRRule } from '@/src/viewmodels/recurrence';
import { localInstant } from './dateTime';
import { hoursText } from './blockChecks';
import type { Block, PlaceRef, ReviewRow, TimeLive, TimeReview } from './timeImport';

export interface ApplyChoices {
  /** Row key → ticked. Absent: the review's starting selection. */
  ticked: Record<string, boolean>;
  /** Conflict rows: per field, keep Dreda's value or take the file's (default). */
  conflictPick: Record<string, Record<string, 'dreda' | 'file'>>;
  /** A ticked Time clash: keep the clash (default) or drop the time. */
  clash: Record<string, 'keep' | 'dropTime'>;
}

export const NO_APPLY_CHOICES: ApplyChoices = { ticked: {}, conflictPick: {}, clash: {} };

export interface NewTaskInput {
  title: string;
  projectId: string;
  areaId: string | null;
  bucketId: string | null;
  start: Date | null;
  end: Date | null;
  allDay: boolean;
  timeMode: TimeMode;
  priority: Priority;
  status: TaskStatus;
  notes: string;
  deadline: string | null;
  estimateHours: number | null;
  tags: string[];
  subtasks: string[];
  rrule: string | null;
  exceptions?: Record<string, unknown>;
}

/** The documents of new records, as the app writes them (the hook passes newTaskDoc and friends). */
export interface ApplyDocs {
  area(a: { name: string; colour: string | null; index: number }): Record<string, unknown>;
  folder(f: { name: string; areaId: string }): Record<string, unknown>;
  project(p: { name: string; areaId: string; folderId: string; index: number; values: Record<string, string> }): Record<string, unknown>;
  task(t: NewTaskInput): Record<string, unknown>;
  priority(p: { week: string; rank: number; title: string; doneWhen: string; linkedRefs: string[]; status: string }): Record<string, unknown>;
}

export interface ApplyRefs {
  next(kind: RefKind): string;
  entry(kind: RefKind, collection: string, docId: string, path: string): Record<string, unknown>;
}

export interface ApplyInput {
  uid: string;
  importId: string;
  fileName: string;
  review: TimeReview;
  choices: ApplyChoices;
  live: TimeLive;
  newId: () => string;
  refs: ApplyRefs;
  values: PatchValues;
  docs: ApplyDocs;
}

export interface ApplySummary {
  newTasks: number;
  newBlocked: number;
  newProjects: number;
  newFolders: number;
  newAreas: number;
  newPriorities: number;
  newRecurring: number;
  changedTasks: number;
  blocksMoved: number;
  blocksCleared: number;
  changedRecurring: number;
  changedOther: number;
  doneTasks: number;
  deleted: number;
  /** Week priorities set to Dropped. */
  dropped: number;
  blockedMinutes: number;
  workingMinutes: number;
  clashesKept: number;
  writes: number;
  chunks: number;
  notApplied: { unchanged: number; clashes: number; look: number; duplicates: number; conflicts: number; unticked: number };
}

const MARKER_KEYS = new Set(['updatedAt', 'googleSync.state', 'statusLog']);
const isMarker = (v: unknown) => typeof v === 'object' && v !== null && ('__write' in v || '_methodName' in v);

/** A value at a dotted path ("exceptions.2026-12-08.startTime"). */
export function getPath(doc: Record<string, unknown> | null | undefined, path: string): unknown {
  let at: unknown = doc;
  for (const part of path.split('.')) {
    if (!at || typeof at !== 'object') return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

/** Two stored values are the same (timestamps by instant, lists by content). */
export function sameValue(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => {
    if (v === undefined) return null;
    if (v && typeof v === 'object' && 'toMillis' in v && typeof (v as Timestamp).toMillis === 'function') return `ts:${(v as Timestamp).toMillis()}`;
    if (v && typeof v === 'object' && 'seconds' in v && 'nanoseconds' in v) return `ts:${(v as { seconds: number }).seconds * 1000 + Math.floor((v as { nanoseconds: number }).nanoseconds / 1e6)}`;
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, norm(x)]));
    return v;
  };
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/** The before and after of an update, from the record as loaded. */
function beforeAfter(doc: Record<string, unknown> | undefined, fields: Record<string, unknown>) {
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (MARKER_KEYS.has(k)) continue;
    before[k] = getPath(doc, k) ?? null;
    if (!isMarker(v)) after[k] = v;
  }
  return { before, after };
}

/** Starting at a day's start in the zone; null for a blank date. */
const dayStart = (date: string | null | undefined, tz: string) => (date ? Timestamp.fromDate(localInstant(date, '00:00', tz)) : null);

export function buildApplyPlan(input: ApplyInput): { plan: ImportPlan; summary: ApplySummary } {
  const { uid, review, choices, live, refs, values: v, docs } = input;
  const tz = review.timeZone;
  const items: PlanItem[] = [];
  const at = (sub: string) => `users/${uid}/${sub}`;
  const ticked = (r: ReviewRow) => r.selectable && (choices.ticked[r.key] ?? r.selected) && (r.problems.length === 0);
  const chosen = review.rows.filter(ticked);
  const fileWins = (r: ReviewRow, key: string) => !r.conflicts.some((c) => c.key === key) || (choices.conflictPick[r.key]?.[key] ?? 'file') === 'file';
  const valueOf = (r: ReviewRow, key: string) => (key in r.values && fileWins(r, key) ? r.values[key] : undefined);
  const summary: ApplySummary = {
    newTasks: 0, newBlocked: 0, newProjects: 0, newFolders: 0, newAreas: 0, newPriorities: 0, newRecurring: 0,
    changedTasks: 0, blocksMoved: 0, blocksCleared: 0, changedRecurring: 0, changedOther: 0, doneTasks: 0, deleted: 0, dropped: 0,
    blockedMinutes: review.days.reduce((n, d) => n + d.blockedMinutes, 0), workingMinutes: review.days.reduce((n, d) => n + d.workingMinutes, 0),
    clashesKept: 0, writes: 0, chunks: 0,
    notApplied: { unchanged: 0, clashes: 0, look: 0, duplicates: 0, conflicts: 0, unticked: 0 },
  };

  function item(label: string, row: ReviewRow | null, write: RecordWrite, data: Record<string, unknown> = {}, refOps?: WriteOp[], needs: string[] = []): PlanItem {
    const it: PlanItem = {
      id: input.newId(),
      order: items.length,
      label,
      where: row ? `${sheetName(row.sheet)}, row ${row.rowNumber}` : 'Moved with its parent',
      sourceRow: row?.rowNumber ?? 0,
      projectId: '',
      needs,
      creates: [],
      data,
      ...(refOps ? { refOps } : {}),
      status: 'waiting',
      error: null,
      created: [],
      write,
    };
    items.push(it);
    return it;
  }
  const create = (kind: RefKind, recordKind: RecordWrite['recordKind'], collection: string, id: string, data: Record<string, unknown>) => {
    const ref = refs.next(kind);
    return { data: { ...data, ref }, refOps: [{ type: 'set' as const, path: at(`refs/${ref}`), data: refs.entry(kind, collection, id, `${collection}/${id}`) }], write: { kind: 'create' as const, recordKind, path: at(`${collection}/${id}`) }, ref };
  };
  const update = (recordKind: RecordWrite['recordKind'], path: string, doc: Record<string, unknown> | undefined, fields: Record<string, unknown>, extra?: Partial<RecordWrite>): RecordWrite => ({
    kind: 'update',
    recordKind,
    path,
    fields,
    ...beforeAfter(doc, fields),
    ...extra,
  });

  // ---- New places, parents first -------------------------------------------
  const needed = new Set<string>();
  const need = (p: PlaceRef | null | undefined) => {
    if (!p || !('newKey' in p)) return;
    needed.add(p.newKey);
    const place = review.places[p.newKey];
    need(place?.folder);
    need(place?.area);
  };
  for (const r of chosen) {
    if (r.creates) need({ newKey: r.creates });
    need(r.place.area);
    need(r.place.folder);
    need(r.place.project);
  }
  const placeId = new Map<string, string>();
  const placeItem = new Map<string, string>();
  const resolve = (p: PlaceRef | null | undefined): string | null => (!p ? null : 'id' in p ? p.id : placeId.get(p.newKey) ?? null);
  const rowByKey = new Map(review.rows.map((r) => [r.key, r]));
  let areaIndex = 0;
  let projectIndex = 0;
  for (const kind of ['area', 'folder', 'project'] as const) {
    for (const key of needed) {
      const place = review.places[key];
      if (!place || place.kind !== kind) continue;
      const id = input.newId();
      placeId.set(key, id);
      const row = place.rowKey ? rowByKey.get(place.rowKey) ?? null : null;
      const areaId = resolve(place.area);
      const folderId = resolve(place.folder);
      const parentItems = [place.area, place.folder].flatMap((p) => (p && 'newKey' in p && placeItem.get(p.newKey) ? [placeItem.get(p.newKey)!] : []));
      let made;
      if (kind === 'area') {
        made = create('area', 'area', 'areas', id, docs.area({ name: place.name, colour: row?.values.colour ?? null, index: areaIndex++ }));
        summary.newAreas++;
      } else if (kind === 'folder') {
        made = create('folder', 'folder', 'buckets', id, docs.folder({ name: place.name, areaId: areaId! }));
        summary.newFolders++;
      } else {
        made = create('project', 'project', 'projects', id, docs.project({ name: place.name, areaId: areaId!, folderId: folderId!, index: projectIndex++, values: row?.values ?? {} }));
        summary.newProjects++;
      }
      const it = item(place.name, row, made.write, made.data, made.refOps, parentItems);
      placeItem.set(key, it.id);
    }
  }
  const needsOf = (r: ReviewRow) => [r.place.area, r.place.folder, r.place.project].flatMap((p) => (p && 'newKey' in p && placeItem.get(p.newKey) ? [placeItem.get(p.newKey)!] : []));

  // ---- Updates to areas, folders and projects --------------------------------
  const areaById = new Map(live.areas.map((a) => [a.id, a]));
  const folderById = new Map(live.folders.map((f) => [f.id, f]));
  const projectById = new Map(live.projects.map((p) => [p.id, p]));
  const taskById = new Map(live.tasks.map((t) => [t.id, t]));
  const asDoc = (x: unknown) => x as Record<string, unknown>;
  /** Children follow a move: one update each, with its own before values. */
  const follow = (label: string, coll: 'projects' | 'tasks', docsList: { id: string }[], fields: Record<string, unknown>, parent: PlanItem) => {
    for (const d of docsList) item(label, null, update(coll === 'tasks' ? 'task' : 'project', at(`${coll}/${d.id}`), asDoc(d), { ...fields, updatedAt: v.serverTime }), {}, undefined, [parent.id]);
  };

  for (const r of chosen) {
    if (r.kind !== 'changed' || !r.target) continue;
    if (r.target.kind === 'area') {
      const a = areaById.get(r.target.id)!;
      const f: Record<string, unknown> = {};
      if (valueOf(r, 'name') !== undefined) f.name = valueOf(r, 'name');
      if (valueOf(r, 'colour') !== undefined) f.color = valueOf(r, 'colour') || null;
      if (r.action === 'Archive') f.archived = true;
      if (!Object.keys(f).length) continue;
      item(a.name, r, update('area', at(`areas/${a.id}`), asDoc(a), { ...f, updatedAt: v.serverTime }));
      summary.changedOther++;
    } else if (r.target.kind === 'folder') {
      const fo = folderById.get(r.target.id)!;
      const f: Record<string, unknown> = {};
      if (valueOf(r, 'name') !== undefined) f.name = valueOf(r, 'name');
      if (r.action === 'Archive') f.archived = true;
      const areaId = r.values.areaId !== undefined && fileWins(r, 'areaId') ? resolve(r.place.area) : null;
      if (areaId) f.areaId = areaId;
      if (!Object.keys(f).length) continue;
      const it = item(fo.name, r, update('folder', at(`buckets/${fo.id}`), asDoc(fo), { ...f, updatedAt: v.serverTime }), {}, undefined, needsOf(r));
      if (areaId) {
        follow(`In ${fo.name}`, 'projects', live.projects.filter((p) => p.bucketId === fo.id), { areaId }, it);
        follow(`In ${fo.name}`, 'tasks', live.tasks.filter((t) => t.bucketId === fo.id && !t.archived), { areaId }, it);
      }
      summary.changedOther++;
    } else if (r.target.kind === 'project') {
      const p = projectById.get(r.target.id)!;
      const f: Record<string, unknown> = {};
      const map: Record<string, string> = { name: 'name', status: 'status', priority: 'priority', colour: 'color', notes: 'notes' };
      for (const [k, field] of Object.entries(map)) if (valueOf(r, k) !== undefined) f[field] = valueOf(r, k) || (field === 'notes' ? '' : null);
      if (valueOf(r, 'start') !== undefined) f.startDate = dayStart(valueOf(r, 'start'), tz);
      if (valueOf(r, 'due') !== undefined) f.endDate = dayStart(valueOf(r, 'due'), tz);
      if (r.action === 'Done') f.status = 'Completed';
      if (r.action === 'Archive') f.status = 'Archived';
      let moved: { areaId: string | null; bucketId: string } | null = null;
      if (r.values.folderId !== undefined && fileWins(r, 'folderId')) {
        const bucketId = resolve(r.place.folder);
        if (bucketId) {
          moved = { areaId: resolve(r.place.area), bucketId };
          Object.assign(f, moved);
        }
      }
      if (!Object.keys(f).length) continue;
      const it = item(p.name, r, update('project', at(`projects/${p.id}`), asDoc(p as FirestoreProject), { ...f, updatedAt: v.serverTime }), {}, undefined, needsOf(r));
      if (moved) follow(`In ${p.name}`, 'tasks', live.tasks.filter((t) => t.projectId === p.id && !t.archived), moved, it);
      summary.changedOther++;
    }
  }

  // ---- Recurring tasks ------------------------------------------------------
  const blockTimes = (date: string, b: { start: string | null; end: string | null }) =>
    b.start && b.end ? { start: localInstant(date, b.start, tz), end: localInstant(date, b.end, tz), allDay: false } : { start: localInstant(date, '00:00', tz), end: localInstant(date, '23:59', tz), allDay: true };
  const withUntil = (rrule: string, until: string | null | undefined) => {
    if (until === undefined) return rrule;
    const rule = parseRRule(rrule);
    if (!rule) return rrule;
    const next = { ...rule };
    if (until) next.until = until;
    else delete next.until;
    return formatRRule(next);
  };
  /** A recurring plan's writes as items: the old series ended (its ref handed on), the new one created. */
  function seriesItems(r: ReviewRow, s: FirestoreTask, writes: SeriesWrite[], extras: { estimateHours?: number | null }) {
    let endedItem: PlanItem | null = null;
    let newRefForOld: string | null = null;
    for (const w of writes) {
      if (w.kind === 'endSeries') {
        newRefForOld = refs.next('recurring');
        const fields = { rrule: w.rrule, exceptions: w.exceptions, ref: newRefForOld, updatedAt: v.serverTime };
        endedItem = item(`${s.title} (until ${r.appliesFrom})`, r, update('recurring', at(`tasks/${s.id}`), asDoc(s), fields, {
          extra: [{ type: 'set', path: at(`refs/${newRefForOld}`), data: refs.entry('recurring', 'tasks', s.id, `tasks/${s.id}`) }],
          undoExtra: [
            { type: 'update', path: at(`refs/${s.ref}`), data: { collection: 'tasks', docId: s.id, path: `tasks/${s.id}` } },
            { type: 'update', path: at(`refs/${newRefForOld}`), data: { deletedAt: v.serverTime } },
          ],
        }));
      } else if (w.kind === 'create') {
        const id = input.newId();
        const f = w.form;
        const data = docs.task({
          title: f.title, projectId: f.projectId ?? '', areaId: f.areaId, bucketId: f.bucketId, start: f.startTime, end: f.dueDate, allDay: f.allDay,
          timeMode: f.timeMode ?? 'blocked', priority: f.priority, status: 'Pending', notes: f.notes, deadline: null,
          estimateHours: extras.estimateHours !== undefined ? extras.estimateHours : s.estimateHours ?? null, tags: s.tags ?? [], subtasks: (s.subtasks ?? []).map((x) => x.title),
          rrule: f.rrule, exceptions: w.exceptions as Record<string, unknown>,
        });
        // The series that carries on keeps the series' ref (a file's Recurring row still means it).
        const takeOver = Boolean(f.rrule && s.ref && endedItem);
        const ref = takeOver ? s.ref! : refs.next(f.rrule ? 'recurring' : 'task');
        const entryOp: WriteOp = takeOver
          ? { type: 'update', path: at(`refs/${ref}`), data: { collection: 'tasks', docId: id, path: `tasks/${id}` } }
          : { type: 'set', path: at(`refs/${ref}`), data: refs.entry(f.rrule ? 'recurring' : 'task', 'tasks', id, `tasks/${id}`) };
        item(f.title, r, { kind: 'create', recordKind: f.rrule ? 'recurring' : 'task', path: at(`tasks/${id}`), extra: [entryOp], takesOverRef: takeOver }, { ...data, ref }, undefined, [...needsOf(r), ...(endedItem ? [endedItem.id] : [])]);
      } else if (w.kind === 'update') {
        const inp = w.input;
        const fields: Record<string, unknown> = {
          title: inp.title, priority: inp.priority, projectId: inp.projectId, areaId: inp.areaId, bucketId: inp.bucketId,
          startTime: Timestamp.fromDate(inp.startTime), dueDate: Timestamp.fromDate(inp.dueDate), allDay: inp.allDay ?? false,
          ...(inp.timeMode ? { timeMode: inp.timeMode } : {}), notes: inp.notes, ...(inp.rrule ? { rrule: inp.rrule } : {}), ...(inp.exceptions ? { exceptions: inp.exceptions } : {}),
          ...(extras.estimateHours !== undefined ? { estimateHours: extras.estimateHours } : {}),
          updatedAt: v.serverTime,
        };
        item(s.title, r, update('recurring', at(`tasks/${s.id}`), asDoc(s), fields), {}, undefined, needsOf(r));
      } else if (w.kind === 'archive') {
        item(s.title, r, update('recurring', at(`tasks/${s.id}`), asDoc(s), { archived: true, updatedAt: v.serverTime }));
      }
    }
  }

  for (const r of chosen) {
    if (r.sheet !== 'recurring') continue;
    if (r.target?.kind === 'recurring' && r.kind === 'changed' && r.appliesFrom) {
      const s = taskById.get(r.target.id)!;
      if (r.action === 'End') {
        seriesItems(r, s, planDelete(s, r.appliesFrom, 'following'), {});
        summary.changedRecurring++;
        continue;
      }
      const o = occurrenceFor(s, r.appliesFrom);
      if (!o) continue;
      const projectId = valueOf(r, 'projectId') !== undefined ? resolve(r.place.project) : s.projectId;
      const project = projectId ? projectById.get(projectId) : undefined;
      const startText = valueOf(r, 'start') ?? (o.startTime && !o.allDay ? localTime(o.startTime.toDate(), tz) : null);
      const endText = valueOf(r, 'end') ?? (o.dueDate && !o.allDay ? localTime(o.dueDate.toDate(), tz) : null);
      const times = blockTimes(r.appliesFrom, { start: startText || null, end: endText || null });
      const repeats = valueOf(r, 'repeats');
      let rrule = repeats ? parseRepeats(repeats).rrule ?? s.rrule! : s.rrule!;
      rrule = withUntil(rrule, valueOf(r, 'ends') !== undefined ? valueOf(r, 'ends') || null : undefined);
      const form: TaskForm = {
        title: valueOf(r, 'title') ?? o.title,
        emoji: o.emoji ?? null,
        type: o.type,
        priority: (valueOf(r, 'priority') as Priority) ?? o.priority,
        projectId: projectId ?? null,
        areaId: project?.areaId ?? (projectId && !project ? resolve(r.place.area) : s.areaId),
        bucketId: project?.bucketId ?? (projectId && !project ? resolve(r.place.folder) : s.bucketId),
        startTime: times.start,
        dueDate: times.end,
        allDay: times.allDay,
        quadrant: o.quadrant ?? null,
        timeMode: valueOf(r, 'blockTime') !== undefined ? (valueOf(r, 'blockTime') === 'No' ? 'free' : 'blocked') : o.timeMode,
        notes: o.notes ?? '',
        done: false,
        rrule,
      };
      const est = valueOf(r, 'estimate');
      seriesItems(r, s, planEdit(s, r.appliesFrom, 'following', form), est !== undefined ? { estimateHours: est ? Number(est) / 60 : null } : {});
      summary.changedRecurring++;
    } else if (r.kind === 'new') {
      const projectId = resolve(r.place.project);
      const project = projectId ? projectById.get(projectId) : undefined;
      const starts = r.values.starts;
      const times = blockTimes(starts, { start: r.values.start || null, end: r.values.end || null });
      const id = input.newId();
      const rrule = withUntil(parseRepeats(r.values.repeats).rrule!, r.values.ends || undefined);
      const made = create('recurring', 'recurring', 'tasks', id, docs.task({
        title: r.values.title, projectId: projectId!, areaId: project?.areaId ?? resolve(r.place.area), bucketId: project?.bucketId ?? resolve(r.place.folder),
        start: times.start, end: times.end, allDay: times.allDay, timeMode: r.values.blockTime === 'No' ? 'free' : 'blocked',
        priority: (r.values.priority as Priority) ?? 'Medium', status: 'Pending', notes: '', deadline: null,
        estimateHours: r.values.estimate ? Number(r.values.estimate) / 60 : null, tags: [], subtasks: [], rrule,
      }));
      item(r.values.title, r, made.write, made.data, made.refOps, needsOf(r));
      summary.newRecurring++;
    }
  }

  // ---- Tasks ----------------------------------------------------------------
  const linkTo = new Map<string, string>(); // task ref → priority rank or ref named in Week priority
  for (const r of chosen) {
    if (r.sheet !== 'tasks') continue;
    const clashDrop = r.tags.includes('clash') && (choices.clash[r.key] ?? 'keep') === 'dropTime';
    if (r.tags.includes('clash') && !clashDrop) summary.clashesKept++;
    const block: Block | null = r.block && clashDrop ? { ...r.block, start: null, end: null } : r.block;
    const priorityCell = valueOf(r, 'weekPriority');

    if (r.target && r.kind === 'changed') {
      if (r.target.kind === 'occurrence') {
        const s = taskById.get(r.target.seriesId)!;
        const key = r.target.key;
        const own: Record<string, unknown> = {};
        const seriesFields: Record<string, unknown> = {};
        if (valueOf(r, 'title') !== undefined) own.title = valueOf(r, 'title');
        if (valueOf(r, 'notes') !== undefined) own.notes = valueOf(r, 'notes');
        if (valueOf(r, 'priority') !== undefined) own.priority = valueOf(r, 'priority');
        const status = r.action === 'Done' ? 'Done' : (valueOf(r, 'status') as TaskStatus | undefined);
        if (status) {
          const kept = status === 'Done' || status === 'Cancelled';
          own.status = kept ? status : null;
          own.completedAt = status === 'Done' ? v.serverTime : null;
          own.cancelledAt = status === 'Cancelled' ? v.serverTime : null;
          seriesFields.statusLog = v.append({ at: v.now(), status, key });
          if (status === 'Done') summary.doneTasks++;
        }
        if (r.values.block && fileWins(r, 'block') && block?.date) {
          const t = blockTimes(block.date, block);
          own.startTime = Timestamp.fromDate(t.start);
          own.dueDate = Timestamp.fromDate(t.end);
          own.allDay = t.allDay;
          if (block.start) own.timeMode = block.mode;
          if (s.googleSync) seriesFields['googleSync.state'] = 'pending';
          summary.blocksMoved++;
        }
        if (r.action === 'Delete') {
          own.deleted = true;
          summary.deleted++;
        }
        if (!Object.keys(own).length && !Object.keys(seriesFields).length) continue;
        item(r.label, r, update('task', at(`tasks/${s.id}`), asDoc(s), occurrencePatch(key, own, seriesFields, v)));
        summary.changedTasks++;
        continue;
      }
      if (r.target.kind !== 'task') continue;
      const t = taskById.get(r.target.id)!;
      let fields: Record<string, unknown> = {};
      const patch: Parameters<typeof fieldsPatch>[1] = {};
      if (valueOf(r, 'title') !== undefined) patch.title = valueOf(r, 'title');
      if (valueOf(r, 'notes') !== undefined) patch.notes = valueOf(r, 'notes');
      if (valueOf(r, 'priority') !== undefined) patch.priority = valueOf(r, 'priority') as Priority;
      if (valueOf(r, 'due') !== undefined) patch.deadline = valueOf(r, 'due') || null;
      if (valueOf(r, 'estimate') !== undefined) patch.estimateHours = valueOf(r, 'estimate') ? Number(valueOf(r, 'estimate')) / 60 : null;
      if (valueOf(r, 'tags') !== undefined) patch.tags = valueOf(r, 'tags')!.split(',').map((x) => x.trim()).filter(Boolean);
      if (valueOf(r, 'subtasks') !== undefined) {
        const old = t.subtasks ?? [];
        patch.subtasks = valueOf(r, 'subtasks')!.split(';').map((x) => x.trim()).filter(Boolean).map((title) => old.find((o) => o.title === title) ?? { id: input.newId(), title, done: false });
      }
      if (valueOf(r, 'projectId') !== undefined) {
        const pid = resolve(r.place.project);
        const project = pid ? projectById.get(pid) : undefined;
        if (pid) patch.project = { id: pid, areaId: project?.areaId ?? resolve(r.place.area), bucketId: project?.bucketId ?? resolve(r.place.folder) };
      }
      if (Object.keys(patch).length) fields = { ...fields, ...fieldsPatch(t, patch, v) };
      const status = r.action === 'Done' ? 'Done' : (valueOf(r, 'status') as TaskStatus | undefined);
      if (status && status !== t.status) {
        fields = { ...fields, ...statusPatch(t, status, v) };
        if (status === 'Done') summary.doneTasks++;
      }
      if (r.values.block && fileWins(r, 'block')) {
        if (!block || (!block.date && !block.start)) {
          fields = { ...fields, ...clearTimesPatch(t, v) };
          summary.blocksCleared++;
        } else if (block.date) {
          const tm = blockTimes(block.date, block);
          fields = { ...fields, ...timesPatch(t, tm.start, tm.end, tm.allDay, v, block.start ? block.mode : undefined) };
          if (r.oldBlock?.start && !block.start) summary.blocksCleared++;
          else summary.blocksMoved++;
        }
      }
      if (r.action === 'Delete') {
        fields = { ...fields, archived: true, updatedAt: v.serverTime };
        summary.deleted++;
      }
      if (priorityCell !== undefined && t.ref) linkTo.set(t.ref, priorityCell);
      if (!Object.keys(fields).length) continue;
      item(r.label, r, update('task', at(`tasks/${t.id}`), asDoc(t), fields), {}, undefined, needsOf(r));
      summary.changedTasks++;
    } else if (r.kind === 'new' && !r.target) {
      const pid = resolve(r.place.project);
      const project = pid ? projectById.get(pid) : undefined;
      const times = block?.date ? blockTimes(block.date, block) : null;
      const id = input.newId();
      const made = create('task', 'task', 'tasks', id, docs.task({
        title: r.values.title,
        projectId: pid!,
        areaId: project?.areaId ?? resolve(r.place.area),
        bucketId: project?.bucketId ?? resolve(r.place.folder),
        start: times?.start ?? null,
        end: times?.end ?? null,
        allDay: times?.allDay ?? false,
        timeMode: block?.mode ?? 'blocked',
        priority: (r.values.priority as Priority) ?? 'Medium',
        status: (r.values.status as TaskStatus) ?? (r.action === 'Done' ? 'Done' : 'Pending'),
        notes: r.values.notes ?? '',
        deadline: r.values.due || null,
        estimateHours: r.values.estimate ? Number(r.values.estimate) / 60 : null,
        tags: (r.values.tags ?? '').split(',').map((x) => x.trim()).filter(Boolean),
        subtasks: (r.values.subtasks ?? '').split(';').map((x) => x.trim()).filter(Boolean),
        rrule: null,
      }));
      item(r.values.title, r, made.write, made.data, made.refOps, needsOf(r));
      if (priorityCell) linkTo.set(made.ref, priorityCell);
      summary.newTasks++;
      if (times && !times.allDay && block?.mode === 'blocked') summary.newBlocked++;
    }
  }

  // ---- Week priorities, with the tasks linked to them ---------------------------
  const finalPriorities: { id: string | null; ref: string; week: string; rank: number; doc: FirestoreWeekPriority | null; row: ReviewRow | null; linked: string[] }[] = [];
  for (const p of live.priorities) {
    const row = chosen.find((r) => r.target?.kind === 'priority' && r.target.id === p.id) ?? null;
    if (row?.action === 'Drop') continue;
    const week = (row && valueOf(row, 'week')) || p.week;
    const rank = Number((row && valueOf(row, 'rank')) || p.rank);
    const linked = row && valueOf(row, 'linked') !== undefined ? valueOf(row, 'linked')!.split(',').map((x) => x.trim()).filter(Boolean) : [...(p.linkedRefs ?? [])];
    finalPriorities.push({ id: p.id, ref: p.ref ?? '', week, rank, doc: p, row, linked });
  }
  for (const r of chosen) {
    if (r.sheet !== 'priorities' || r.kind !== 'new') continue;
    finalPriorities.push({ id: null, ref: '', week: r.values.week, rank: Number(r.values.rank), doc: null, row: r, linked: (r.values.linked ?? '').split(',').map((x) => x.trim()).filter(Boolean) });
  }
  for (const [taskRef, cell] of linkTo) {
    const target = finalPriorities.find((p) => p.week === review.week && (String(p.rank) === cell || (p.ref && p.ref === cell)));
    for (const p of finalPriorities) if (p.week === review.week) p.linked = p.linked.filter((x) => x !== taskRef);
    if (target) target.linked.push(taskRef);
  }
  for (const p of finalPriorities) {
    if (!p.doc) {
      const id = input.newId();
      const r = p.row!;
      const made = create('weekPriority', 'priority', 'weekPriorities', id, docs.priority({ week: p.week, rank: p.rank, title: r.values.title, doneWhen: r.values.doneWhen ?? '', linkedRefs: p.linked, status: r.values.status ?? 'Open' }));
      item(r.values.title, r, made.write, made.data, made.refOps);
      summary.newPriorities++;
      continue;
    }
    const f: Record<string, unknown> = {};
    const r = p.row;
    if (r) {
      if (valueOf(r, 'title') !== undefined) f.title = valueOf(r, 'title');
      if (valueOf(r, 'doneWhen') !== undefined) f.doneWhen = valueOf(r, 'doneWhen');
      if (valueOf(r, 'status') !== undefined) f.status = valueOf(r, 'status');
      if (valueOf(r, 'week') !== undefined) f.week = p.week;
      if (valueOf(r, 'rank') !== undefined) f.rank = p.rank;
    }
    if (!sameValue(p.linked, p.doc.linkedRefs ?? [])) f.linkedRefs = p.linked;
    if (!Object.keys(f).length) continue;
    item(p.doc.title, r, update('priority', at(`weekPriorities/${p.doc.id}`), asDoc(p.doc), { ...f, week: f.week ?? p.week, rank: f.rank ?? p.rank, updatedAt: v.serverTime }));
    summary.changedOther++;
  }
  for (const r of chosen) {
    if (r.sheet === 'priorities' && r.action === 'Drop' && r.target?.kind === 'priority') {
      const p = live.priorities.find((x) => x.id === (r.target as { id: string }).id)!;
      item(p.title, r, { kind: 'update', recordKind: 'priority', path: at(`weekPriorities/${p.id}`), fields: { status: 'Dropped', updatedAt: v.serverTime }, before: { status: p.status }, after: { status: 'Dropped' } });
      summary.dropped++;
    }
  }

  // ---- Counts --------------------------------------------------------------
  for (const r of review.rows) {
    if (ticked(r)) continue;
    if (r.kind === 'unchanged') summary.notApplied.unchanged++;
    else if (r.kind === 'look') summary.notApplied.look++;
    else if (r.tags.includes('clash')) summary.notApplied.clashes++;
    else if (r.duplicate) summary.notApplied.duplicates++;
    else if (r.conflicts.length) summary.notApplied.conflicts++;
    else summary.notApplied.unticked++;
  }
  const plan: ImportPlan = {
    uid,
    importId: input.importId,
    fileName: input.fileName,
    items,
    places: {},
    kind: 'timeImport',
    counts: { tasks: 0, newAreas: 0, newFolders: 0, newProjects: 0, writes: 0, chunks: 0, parts: { tasks: 0, places: 0, log: 0 } },
  };
  plan.counts = countPlan(plan);
  summary.writes = plan.counts.writes;
  summary.chunks = plan.counts.chunks;
  return { plan, summary };
}

const SHEET_NAMES: Record<string, string> = { areas: 'Areas', folders: 'Folders', projects: 'Projects', recurring: 'Recurring', tasks: 'Tasks', priorities: 'Week priorities' };
const sheetName = (k: string) => SHEET_NAMES[k] ?? k;
function localTime(d: Date, tz: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}`;
}

/** "31 h blocked of 46 h working time". */
export function weekLine(s: ApplySummary, clashes: number): string {
  // The clashes this apply keeps; the unticked ones are under Not applied.
  const kept = clashes === 0 ? 'no clashes' : `${clashes} ${clashes === 1 ? 'clash' : 'clashes'} kept`;
  return `${hoursText(s.blockedMinutes)} blocked of ${hoursText(s.workingMinutes)} working time, ${kept}`;
}

// ---------------------------------------------------------------------------
// Undo

export interface UndoIO {
  commit(ops: WriteOp[]): Promise<void>;
  now(): unknown;
  /** The record now, or null when it is gone. */
  read(path: string): Promise<Record<string, unknown> | null>;
  /** Nothing but this import's records is in the place any more. */
  isEmpty(kind: 'area' | 'folder' | 'project', id: string): Promise<boolean>;
}

export interface UndoReport {
  status: 'rolled_back' | 'stopped';
  removed: number;
  restored: number;
  /** Records changed again in Dreda since the import: left as they are. */
  leftAsIs: { label: string; where: string }[];
  /** New places kept because something else is in them now. */
  kept: { kind: string; name: string }[];
}

/**
 * Undo (5.6): deletes what the import created and puts back the values it
 * replaced, newest first, 20 at a time. A record changed again since is
 * left and listed; a new place something else moved into is kept.
 */
export async function undoTimeImport(plan: ImportPlan, io: UndoIO, hooks: { onChunk?(done: number, total: number): void } = {}): Promise<UndoReport> {
  await io.commit([statusOp(plan, 'rolling_back')]);
  const done = plan.items.filter((i) => i.write && (i.status === 'imported' || i.status === 'writing')).reverse();
  const places = done.filter((i) => i.write!.kind === 'create' && ['area', 'folder', 'project'].includes(i.write!.recordKind));
  const rest = done.filter((i) => !places.includes(i));
  const report: UndoReport = { status: 'rolled_back', removed: 0, restored: 0, leftAsIs: [], kept: [] };
  let failed = false;
  let count = 0;
  const total = done.length;

  async function undoChunk(chunk: PlanItem[], placesPass: boolean) {
    const ops: WriteOp[] = [];
    const handled: PlanItem[] = [];
    for (const it of chunk) {
      const w = it.write!;
      const now = await io.read(w.path);
      if (w.kind === 'create') {
        if (!now) {
          it.status = 'removed';
          continue;
        }
        if (placesPass && !(await io.isEmpty(w.recordKind as 'area' | 'folder' | 'project', w.path.split('/').pop()!))) {
          report.kept.push({ kind: w.recordKind, name: it.label });
          continue;
        }
        ops.push({ type: 'delete', path: w.path });
        const ref = it.data.ref;
        if (typeof ref === 'string' && !w.takesOverRef) ops.push({ type: 'update', path: `users/${plan.uid}/refs/${ref}`, data: { deletedAt: io.now() } });
        handled.push(it);
        report.removed++;
      } else {
        const changedSince = !now || Object.entries(w.after ?? {}).some(([k, val]) => !sameValue(getPath(now, k), val));
        if (changedSince) {
          report.leftAsIs.push({ label: it.label, where: it.where });
          continue;
        }
        const back: Record<string, unknown> = { ...(w.before ?? {}), updatedAt: io.now() };
        if (now && now.googleSync && Object.keys(w.before ?? {}).some((k) => /startTime|dueDate|allDay|timeMode|title/.test(k))) back['googleSync.state'] = 'pending';
        ops.push({ type: 'update', path: w.path, data: back }, ...(w.undoExtra ?? []).map((op) => (op.type === 'update' && 'deletedAt' in op.data ? { ...op, data: { deletedAt: io.now() } } : op)));
        handled.push(it);
        report.restored++;
      }
    }
    if (!ops.length) return;
    ops.push(...itemOps(plan, handled.map((item) => ({ item, status: 'removed' as const }))));
    try {
      await io.commit(ops);
      for (const it of handled) it.status = 'removed';
    } catch (caught) {
      failed = true;
      for (const it of handled) it.error = `Not undone. ${failureText(caught)}`;
    }
  }

  for (let i = 0; i < rest.length; i += CHUNK) {
    await undoChunk(rest.slice(i, i + CHUNK), false);
    count += Math.min(CHUNK, rest.length - i);
    hooks.onChunk?.(count, total);
  }
  // Places last, innermost first (projects, folders, areas), once their contents are gone.
  const order = ['project', 'folder', 'area'];
  const sorted = [...places].sort((a, b) => order.indexOf(a.write!.recordKind) - order.indexOf(b.write!.recordKind));
  for (const it of sorted) {
    await undoChunk([it], true);
    hooks.onChunk?.(++count, total);
  }
  if (failed) {
    report.status = 'stopped';
    await io.commit([statusOp(plan, 'stopped')]);
    return report;
  }
  await io.commit([statusOp(plan, 'rolled_back', { undoneAt: io.now() })]);
  return report;
}
