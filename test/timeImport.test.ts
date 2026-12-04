// The Time file import (app/src/shared/exchange; brief 3 Dec 2026, data
// workflow, 3 to 5 and the tests in 10). Exports a week, writes the .xlsx
// with exceljs, reads it back with SheetJS as the app does, edits cells,
// and checks the review and the writes the plan makes.
// Run: npx tsx --tsconfig app/tsconfig.json --test test/timeImport.test.ts

process.env.TZ = 'Africa/Douala';

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { Timestamp } from 'firebase/firestore';
import type { FirestoreArea, FirestoreCalendarEvent, FirestoreProject, FirestoreSection, FirestoreTask, FirestoreWeekPriority } from '../app/src/shared/firestore/types';
import { buildTimeExport, INCLUDE_ALL } from '../app/src/shared/exchange/timeExport';
import { workbookBytes } from '../app/src/shared/exchange/exportWorkbook';
import JSZip from 'jszip';
import { hoursFromSettings } from '../app/src/shared/exchange/workingHours';
import { localInstant, readDate, readTime } from '../app/src/shared/exchange/dateTime';
import { MIXED_FILE, MONEY_FILE, readTimeWorkbook } from '../app/src/shared/exchange/readWorkbook';
import { planTimeImport, type ReviewChoices, type TimeLive } from '../app/src/shared/exchange/timeImport';
import { buildApplyPlan, NO_APPLY_CHOICES, undoTimeImport, type ApplyChoices } from '../app/src/shared/exchange/applyPlan';
import { columnQuestions, choiceProblem, rememberable, startingChoices, suggestColumn } from '../app/src/shared/exchange/columnMapping';
import { TASKS_SHEET } from '../app/src/shared/exchange/schema/time';
import { checkBlocks } from '../app/src/shared/exchange/blockChecks';
import { markerValues } from '../app/src/shared/import/writeMarkers';
import { checkChar } from '../app/src/shared/refs/format';
import { logCreateOps, type WriteOp } from '../app/src/shared/import/importLog';
import { planRefs } from '../app/src/shared/refs/registry';
import { FieldValue } from 'firebase/firestore';

const TZ = 'Africa/Douala';
const at = (date: string, time: string) => Timestamp.fromDate(localInstant(date, time, TZ));
const ref = (prefix: string, body: string) => `${prefix}-${body}${checkChar(body)}`;
const NOW = localInstant('2026-12-04', '12:00', TZ);
const EXPORTED = at('2026-12-04', '11:00');
const hours = hoursFromSettings({ workStart: '08:00', workEnd: '18:00' });

const R = {
  area: ref('AR', '1EWG7'),
  folder: ref('FD', '2ABCD'),
  site: ref('PJ', '3XYZQ'),
  admin: ref('PJ', '4ADMN'),
  t1: ref('TK', 'AAAA1'),
  t2: ref('TK', 'BBBB2'),
  t3: ref('TK', 'CCCC3'),
  s1: ref('RC', '7K2QX'),
  pr: ref('PR', 'QQQQ1'),
};

const area: FirestoreArea = { id: 'a1', ref: R.area, name: 'Work', emoji: null, color: 'blue', description: '', archived: false, updatedAt: EXPORTED };
const folder: FirestoreSection = { id: 'f1', ref: R.folder, name: 'Clients', emoji: null, color: 'blue', description: '', areaId: 'a1', archived: false, updatedAt: EXPORTED };
const folder2: FirestoreSection = { id: 'f2', ref: ref('FD', '5NTRK'), name: 'Internal', emoji: null, color: 'blue', description: '', areaId: 'a1', archived: false, updatedAt: EXPORTED };
const project = (id: string, r: string, name: string, bucketId: string): FirestoreProject => ({
  id, ref: r, name, emoji: null, areaId: 'a1', bucketId, color: 'blue', priority: 'High', startDate: null, endDate: null, originalEndDate: null, rescheduleCount: 0, status: 'Active', description: '', updatedAt: EXPORTED,
});

function task(extra: Partial<FirestoreTask>): FirestoreTask {
  return {
    id: 't', title: 'Task', emoji: null, type: 'ToDo', priority: 'Medium', projectId: 'p1', areaId: 'a1', bucketId: 'f1', parentTaskId: null, done: false, status: 'Pending',
    startTime: null, dueDate: null, allDay: false, originalDueDate: null, rescheduleCount: 0, completedAt: null, calendarEventId: null, dependsOnTaskId: null,
    estimatedCost: null, linkedTransactionId: null, notes: '', tags: [], archived: false, createdBy: 'u', updatedAt: EXPORTED, ...extra,
  };
}

function liveData(): TimeLive {
  return {
    areas: [area],
    folders: [folder, folder2],
    projects: [project('p1', R.site, 'Website', 'f1'), project('p2', R.admin, 'Admin', 'f2')],
    tasks: [
      // Tuesday 8 Dec, 10:00 to 11:30, blocked.
      task({ id: 't1', ref: R.t1, title: 'Draft homepage', startTime: at('2026-12-08', '10:00'), dueDate: at('2026-12-08', '11:30'), originalDueDate: at('2026-12-08', '11:30'), timeMode: 'blocked', estimateHours: 1.5 }),
      // Wednesday 9 Dec, 14:00 to 15:00, blocked.
      task({ id: 't2', ref: R.t2, title: 'Review copy', startTime: at('2026-12-09', '14:00'), dueDate: at('2026-12-09', '15:00'), originalDueDate: at('2026-12-09', '15:00'), timeMode: 'blocked' }),
      // Due Friday, no block.
      task({ id: 't3', ref: R.t3, title: 'Send invoice', dueDate: at('2026-12-11', '17:00') }),
      // Weekly on Monday 09:00 to 09:30 from 2 Nov.
      task({ id: 's1', ref: R.s1, title: 'Team standup', type: 'Meeting', rrule: 'FREQ=WEEKLY;BYDAY=MO', startTime: at('2026-11-02', '09:00'), dueDate: at('2026-11-02', '09:30'), timeMode: 'blocked' }),
    ],
    priorities: [{ id: 'w1', ref: R.pr, week: '2026-W50', rank: 1, title: 'Ship the site', linkedRefs: [], status: 'Open', updatedAt: EXPORTED } as FirestoreWeekPriority],
    events: [
      {
        id: 'e1', googleEventId: 'g1', recurringEventId: null, kind: 'meeting', source: 'google', title: 'Dentist', description: null, location: null, allDay: false,
        start: {}, end: {}, startAt: at('2026-12-10', '10:00'), endAt: at('2026-12-10', '11:00'), blocksTime: true, selfResponse: null, organizer: null, attendees: [],
        eventType: null, meetingLink: null, htmlLink: null, updated: null, syncedAt: EXPORTED,
      } as unknown as FirestoreCalendarEvent,
    ],
    retired: {},
  };
}

function exportOf(live: TimeLive) {
  return buildTimeExport({
    week: '2026-W50', timeZone: TZ, currency: 'XAF', exportId: 'exp1', now: NOW, hours, include: INCLUDE_ALL, areaIds: null,
    areas: live.areas, folders: live.folders, projects: live.projects, tasks: live.tasks, events: live.events, priorities: live.priorities,
  });
}

/** The exported file as SheetJS reads it: sheet name → rows of raw cells. */
async function fileOf(live: TimeLive) {
  const exp = exportOf(live);
  const wb = XLSX.read(new Uint8Array(await workbookBytes(exp.workbook)), { type: 'array', cellDates: false, raw: true });
  const sheets: Record<string, unknown[][]> = {};
  for (const name of wb.SheetNames) sheets[name] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' });
  return { sheets, snapshot: { week: '2026-W50', sheets: exp.snapshot, timeZone: TZ } };
}

/** Sets a cell by sheet, the row's ID (or a new row) and the column header. */
function setCell(sheets: Record<string, unknown[][]>, sheet: string, id: string | null, header: string, value: unknown) {
  const rows = sheets[sheet];
  const col = (rows[0] as string[]).findIndex((h) => h.replace(/ \(read only\)$/, '') === header);
  assert.ok(col >= 0, `no ${header} on ${sheet}`);
  let row = id === null ? undefined : rows.find((r, i) => i > 0 && r[0] === id);
  if (!row) {
    row = new Array((rows[0] as unknown[]).length).fill('');
    rows.push(row);
  }
  row[col] = value;
  return row;
}
function newRow(sheets: Record<string, unknown[][]>, sheet: string, cells: Record<string, unknown>) {
  const rows = sheets[sheet];
  const row = new Array((rows[0] as unknown[]).length).fill('');
  rows.push(row);
  for (const [h, v] of Object.entries(cells)) row[(rows[0] as string[]).findIndex((x) => x.replace(/ \(read only\)$/, '') === h)] = v;
}

function review(sheets: Record<string, unknown[][]>, live: TimeLive, snapshot: Parameters<typeof planTimeImport>[0]['snapshot'], choices?: ReviewChoices) {
  const file = readTimeWorkbook(sheets);
  assert.ok(file.ok, file.ok ? '' : file.reason);
  return planTimeImport({ file, live, snapshot, timeZone: TZ, hours, now: NOW, exportedWeek: '2026-W50' }, choices);
}

let n = 0;
const values = markerValues(() => false, () => Timestamp.fromMillis(0));
function apply(rv: ReturnType<typeof review>, live: TimeLive, choices: ApplyChoices = NO_APPLY_CHOICES) {
  return buildApplyPlan(applyInput(rv, live, choices));
}
function applyInput(rv: ReturnType<typeof review>, live: TimeLive, choices: ApplyChoices = NO_APPLY_CHOICES): Parameters<typeof buildApplyPlan>[0] {
  return {
    uid: 'u', importId: 'imp1', fileName: 'dreda-time-2026-W50.xlsx', review: rv, choices, live,
    newId: () => `new${++n}`,
    refs: { next: (kind) => `${kind}-ref-${++n}`, entry: (kind, collection, docId, path) => ({ kind, collection, docId, path }) },
    values,
    docs: {
      area: (a) => ({ name: a.name }),
      folder: (f) => ({ name: f.name, areaId: f.areaId }),
      project: (p) => ({ name: p.name, areaId: p.areaId, bucketId: p.folderId }),
      task: (t) => ({ title: t.title, projectId: t.projectId, areaId: t.areaId, bucketId: t.bucketId, startTime: t.start ? Timestamp.fromDate(t.start) : null, dueDate: t.end ? Timestamp.fromDate(t.end) : null, allDay: t.allDay, timeMode: t.timeMode, importId: 'imp1', ...(t.rrule ? { rrule: t.rrule, exceptions: t.exceptions ?? {} } : {}) }),
      priority: (p) => ({ ...p }),
    },
  };
}
const row = (rv: ReturnType<typeof review>, sheet: string, label: string) => rv.rows.find((r) => r.sheet === sheet && r.label === label)!;
const local = (ts: unknown) => {
  const d = (ts as Timestamp).toDate();
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }).format(d);
};

describe('Time import', () => {
  test('2. the same file back with no edits: zero writes, every row Unchanged', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    const rv = review(sheets, live, snapshot);
    assert.ok(rv.rows.length > 5);
    assert.deepEqual(rv.rows.filter((r) => r.kind !== 'unchanged').map((r) => `${r.key} ${r.kind} ${r.problems.join(' ')} ${r.changes.map((c) => c.key).join(',')}`), []);
    const { plan } = apply(rv, live);
    assert.equal(plan.items.length, 0);
  });

  test('3. rename a project, move a task to another project: two updates, the task follows its project', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Projects', R.site, 'Project', 'Website relaunch');
    setCell(sheets, 'Tasks', R.t3, 'Project ID', R.admin);
    setCell(sheets, 'Tasks', R.t3, 'Project', 'Admin');
    const rv = review(sheets, live, snapshot);
    const changed = rv.rows.filter((r) => r.kind === 'changed');
    assert.deepEqual(changed.map((r) => r.label).sort(), ['Send invoice', 'Website relaunch']);
    const { plan } = apply(rv, live);
    assert.equal(plan.items.length, 2);
    const moved = plan.items.find((i) => i.write!.path.endsWith('tasks/t3'))!;
    assert.equal(moved.write!.fields!.projectId, 'p2');
    assert.equal(moved.write!.fields!.bucketId, 'f2');
    assert.equal(moved.write!.fields!.areaId, 'a1');
    assert.equal(moved.write!.before!.projectId, 'p1');
  });

  test('4. a new task naming an existing project by name: no new project; a new Projects row with an existing name is a Duplicate, Use existing', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    newRow(sheets, 'Tasks', { Task: 'Write the FAQ', Area: 'Work', Folder: 'Clients', Project: 'website' });
    newRow(sheets, 'Projects', { Area: 'Work', Folder: 'Clients', Project: 'Website' });
    const rv = review(sheets, live, snapshot);
    const t = row(rv, 'tasks', 'Write the FAQ');
    assert.equal(t.kind, 'new');
    assert.deepEqual(t.place.project, { id: 'p1' });
    const p = rv.rows.find((r) => r.sheet === 'projects' && r.kind === 'new')!;
    assert.ok(p.tags.includes('duplicate'));
    assert.equal(p.selected, false);
    assert.equal(p.creates, null);
    const { plan, summary } = apply(rv, live, { ...NO_APPLY_CHOICES, ticked: { [p.key]: true } });
    assert.equal(summary.newProjects, 0);
    assert.equal(plan.items.filter((i) => i.write!.recordKind === 'project').length, 0);
    assert.equal(summary.newTasks, 1);
  });

  test('5. an unknown or deleted ID needs a look and nothing is created', async () => {
    const live = liveData();
    live.retired[ref('TK', 'ZZZZ9')] = localInstant('2026-11-28', '10:00', TZ);
    const { sheets, snapshot } = await fileOf(live);
    newRow(sheets, 'Tasks', { ID: ref('TK', 'ZZZZ9'), Task: 'Gone', Project: 'Website' });
    newRow(sheets, 'Tasks', { ID: ref('TK', 'YYYY8'), Task: 'Never', Project: 'Website' });
    newRow(sheets, 'Tasks', { ID: 'TK-AAAA1X', Task: 'Typo', Project: 'Website' });
    const rv = review(sheets, live, snapshot);
    assert.match(row(rv, 'tasks', 'Gone').problems.join(), /deleted on 28\/11/);
    assert.match(row(rv, 'tasks', 'Never').problems.join(), /not in your Dreda/);
    assert.match(row(rv, 'tasks', 'Typo').problems.join(), /typing mistake/);
    for (const label of ['Gone', 'Never', 'Typo']) assert.equal(row(rv, 'tasks', label).selectable, false);
    assert.equal(apply(rv, live).plan.items.length, 0);
  });

  test('6. a blank cell changes nothing; CLEAR in Start removes the block', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Tasks', R.t1, 'Start', '');
    setCell(sheets, 'Tasks', R.t1, 'End', '');
    setCell(sheets, 'Tasks', R.t1, 'Notes', '');
    let rv = review(sheets, live, snapshot);
    assert.equal(row(rv, 'tasks', 'Draft homepage').kind, 'unchanged');
    setCell(sheets, 'Tasks', R.t1, 'Start', 'CLEAR');
    rv = review(sheets, live, snapshot);
    const r = row(rv, 'tasks', 'Draft homepage');
    assert.equal(r.kind, 'changed');
    assert.equal(r.block?.start, null);
    assert.equal(r.block?.date, '2026-12-08');
    const { plan, summary } = apply(rv, live);
    assert.equal(summary.blocksCleared, 1);
    const f = plan.items[0].write!.fields!;
    assert.equal(f.allDay, true);
  });

  test('7. a task dragged in Dreda after export and moved in the file: Conflict, unticked', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    // Dragged on the Calendar to Tuesday 13:00 after the export.
    const t1 = live.tasks.find((t) => t.id === 't1')!;
    t1.startTime = at('2026-12-08', '13:00');
    t1.dueDate = at('2026-12-08', '14:30');
    t1.updatedAt = at('2026-12-04', '11:30');
    setCell(sheets, 'Tasks', R.t1, 'Date', '10/12/2026');
    setCell(sheets, 'Tasks', R.t1, 'Start', '15:00');
    setCell(sheets, 'Tasks', R.t1, 'End', '16:30');
    const rv = review(sheets, live, snapshot);
    const r = row(rv, 'tasks', 'Draft homepage');
    assert.ok(r.tags.includes('conflict'), r.tags.join());
    assert.equal(r.selected, false);
  });

  test('8. a Money file and a mixed file are refused', () => {
    assert.deepEqual(readTimeWorkbook({ About: [['Mode', 'Money']], Transactions: [['ID'], [ref('TX', 'PVES7')]] }), { ok: false, reason: MONEY_FILE });
    assert.deepEqual(readTimeWorkbook({ Tasks: [['ID', 'Task'], [ref('TK', 'AAAA1'), 'x']], Transactions: [['ID'], [ref('TX', 'PVES7')]] }), { ok: false, reason: MIXED_FILE });
  });

  test('9. dates and times read the same every way', () => {
    const today = { y: 2026, m: 12, d: 4 };
    const want = '2026-12-09 14:30';
    const both = (d: unknown, t: unknown) => {
      const rd = readDate(d, today);
      assert.ok(rd.ok);
      const rt = readTime(t);
      assert.ok(rt.ok);
      return `${rd.date} ${rd.time ?? rt.time}`;
    };
    assert.equal(both('09/12/2026', '14:30'), want);
    assert.equal(both(46365 + 14.5 / 24, ''), want); // Excel serial with a time fraction
    assert.equal(both('9 Dec 2026', '2:30 pm'), want);
    assert.equal(both('09/12/2026 14:30', ''), want);
    assert.equal(localInstant('2026-12-09', '14:30', TZ).toISOString(), '2026-12-09T13:30:00.000Z');
    const r = checkBlocks({ week: '2026-W50', timeZone: TZ, hours, shortest: 15, events: [], blocks: [
      { key: 'a', label: 'a', date: '2026-12-09', start: '15:00', end: '14:00', mode: 'blocked', status: 'Pending', estimate: null, due: null, checked: true },
      { key: 'b', label: 'b', date: '2026-12-09', start: '23:30', end: '00:30', mode: 'blocked', status: 'Pending', estimate: null, due: null, checked: true },
      { key: 'c', label: 'c', date: '2026-12-09', start: '00:15', end: '01:00', mode: 'blocked', status: 'Pending', estimate: null, due: null, checked: true },
    ] });
    assert.match(r.rows.a.problems.join(), /after midnight/);
    assert.match(r.rows.b.problems.join(), /after midnight/);
    assert.deepEqual(r.rows.c.problems, []);
  });

  test('10. a new task with Date, Start and End is written as a block; Start with Estimate gives End', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    newRow(sheets, 'Tasks', { 'Project ID': R.site, Project: 'Website', Task: 'Plan launch', Date: '11/12/2026', Start: '09:00', End: '10:00' });
    newRow(sheets, 'Tasks', { 'Project ID': R.site, Project: 'Website', Task: 'Call printer', Date: '11/12/2026', Start: '14:00', 'Estimate (min)': 45 });
    const rv = review(sheets, live, snapshot);
    assert.deepEqual(row(rv, 'tasks', 'Call printer').block, { date: '2026-12-11', start: '14:00', end: '14:45', mode: 'blocked' });
    const { plan, summary } = apply(rv, live);
    assert.equal(summary.newBlocked, 2);
    const doc = plan.items.find((i) => i.label === 'Plan launch')!.data;
    assert.equal(local(doc.startTime), '11/12/2026, 09:00');
    assert.equal(local(doc.dueDate), '11/12/2026, 10:00');
    assert.equal(doc.timeMode, 'blocked');
    assert.equal(doc.allDay, false);
    assert.ok(plan.items.find((i) => i.label === 'Plan launch')!.refOps?.length);
  });

  test('11. clashes: over an event and two overlapping tasks unticked; moving a task out of the way clears it; a day off is Outside hours, ticked', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    newRow(sheets, 'Tasks', { 'Project ID': R.site, Task: 'Over the dentist', Date: '10/12/2026', Start: '10:30', End: '11:30' });
    newRow(sheets, 'Tasks', { 'Project ID': R.site, Task: 'Over review', Date: '09/12/2026', Start: '14:30', End: '15:30' });
    newRow(sheets, 'Tasks', { 'Project ID': R.site, Task: 'Saturday work', Date: '12/12/2026', Start: '10:00', End: '11:00' });
    let rv = review(sheets, live, snapshot);
    for (const label of ['Over the dentist', 'Over review']) {
      assert.ok(row(rv, 'tasks', label).tags.includes('clash'), label);
      assert.equal(row(rv, 'tasks', label).selected, false);
    }
    const sat = row(rv, 'tasks', 'Saturday work');
    assert.ok(sat.tags.includes('outside'));
    assert.equal(sat.selected, true);
    // Move Review copy to 16:00 in the same file: the clash it caused is gone.
    setCell(sheets, 'Tasks', R.t2, 'Start', '16:00');
    setCell(sheets, 'Tasks', R.t2, 'End', '17:00');
    rv = review(sheets, live, snapshot);
    assert.ok(!row(rv, 'tasks', 'Over review').tags.includes('clash'));
  });

  test('12. a Recurring edit changes copies after the week only; this week\'s copy on Tasks changes that copy only', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Recurring', R.s1, 'Start', '10:00');
    setCell(sheets, 'Recurring', R.s1, 'End', '10:30');
    setCell(sheets, 'Tasks', `${R.s1}@2026-12-07`, 'Start', '11:00');
    setCell(sheets, 'Tasks', `${R.s1}@2026-12-07`, 'End', '11:30');
    const rv = review(sheets, live, snapshot);
    const rec = row(rv, 'recurring', 'Team standup');
    assert.equal(rec.appliesFrom, '2026-12-14');
    const { plan } = apply(rv, live);
    const copy = plan.items.find((i) => i.write!.kind === 'update' && Object.keys(i.write!.fields!).some((k) => k.startsWith('exceptions.2026-12-07')))!;
    assert.equal(local(copy.write!.fields!['exceptions.2026-12-07.startTime']), '07/12/2026, 11:00');
    const ended = plan.items.find((i) => i.write!.kind === 'update' && 'rrule' in (i.write!.fields ?? {}))!;
    assert.match(String(ended.write!.fields!.rrule), /UNTIL=20261213/);
    const next = plan.items.find((i) => i.write!.kind === 'create' && i.write!.recordKind === 'recurring')!;
    assert.equal(local(next.data.startTime), '14/12/2026, 10:00');
    assert.equal(next.data.ref, R.s1);
    assert.ok(next.write!.takesOverRef);
  });

  test('14. undo: what was created is deleted, moved blocks go back, a task edited since is left and reported', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    for (let i = 0; i < 10; i++) newRow(sheets, 'Tasks', { 'Project ID': R.site, Task: `New ${i}`, Date: '14/12/2026' });
    setCell(sheets, 'Tasks', R.t1, 'Start', '08:00');
    setCell(sheets, 'Tasks', R.t1, 'End', '09:30');
    setCell(sheets, 'Tasks', R.t2, 'Start', '16:00');
    setCell(sheets, 'Tasks', R.t2, 'End', '17:00');
    const rv = review(sheets, live, snapshot);
    const { plan } = apply(rv, live);
    for (const i of plan.items) i.status = 'imported';
    // The store after the import: created docs and updated fields in place.
    const store = new Map<string, Record<string, unknown>>();
    for (const t of live.tasks) store.set(`users/u/tasks/${t.id}`, { ...t });
    for (const i of plan.items) {
      if (i.write!.kind === 'create') store.set(i.write!.path, { ...i.data });
      else Object.assign(store.get(i.write!.path)!, i.write!.after);
    }
    // Review copy was edited again in Dreda after the import.
    store.get('users/u/tasks/t2')!.startTime = at('2026-12-09', '17:00');
    const commits: WriteOp[][] = [];
    const report = await undoTimeImport(plan, {
      commit: async (ops) => {
        commits.push(ops);
        for (const op of ops) {
          if (op.type === 'delete') store.delete(op.path);
          else if (op.type === 'update' && store.has(op.path)) Object.assign(store.get(op.path)!, op.data);
        }
      },
      now: () => 'now',
      read: async (path) => store.get(path) ?? null,
      isEmpty: async () => true,
    });
    assert.equal(report.removed, 10);
    assert.equal(report.restored, 1);
    assert.deepEqual(report.leftAsIs.map((x) => x.label), ['Review copy']);
    assert.equal(local(store.get('users/u/tasks/t1')!.startTime), '08/12/2026, 10:00');
    assert.equal([...store.keys()].filter((k) => k.includes('new')).length, 0);
  });

  test('the log holds plain data only: no serverTimestamp() in what it keeps (Firestore refuses one inside an array)', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    newRow(sheets, 'Tasks', { 'Project ID': R.site, Task: 'Plan launch', Date: '11/12/2026', Start: '09:00', End: '10:00' });
    setCell(sheets, 'Tasks', R.t1, 'Start', '13:00');
    setCell(sheets, 'Tasks', R.t1, 'End', '14:30');
    const rv = review(sheets, live, snapshot);
    const built = buildApplyPlan({ ...applyInput(rv, live), refs: planRefs });
    assert.ok(built.plan.items.some((i) => i.refOps?.length));
    const sentinels: string[] = [];
    const walk = (v: unknown, at: string) => {
      if (v instanceof FieldValue) sentinels.push(at);
      else if (Array.isArray(v)) v.forEach((x, k) => walk(x, `${at}[${k}]`));
      else if (v && typeof v === 'object' && !(v instanceof Timestamp)) for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`);
    };
    for (const op of logCreateOps(built.plan, 'now')) if (op.type !== 'delete') walk(op.data, op.path);
    assert.deepEqual(sentinels, []);
  });

  test('no empty rows are written: a row added by hand or by a script comes straight after the data, and the review names its real row', async () => {
    const live = liveData();
    const exp = exportOf(live);
    const bytes = await workbookBytes(exp.workbook);
    // The Tasks sheet's XML: rows end at the data, the Action dropdown covers the whole column, editable columns are open by column style.
    const zip = await JSZip.loadAsync(bytes);
    const workbookXml = await zip.file('xl/workbook.xml')!.async('string');
    const relsXml = await zip.file('xl/_rels/workbook.xml.rels')!.async('string');
    const rid = /<sheet [^>]*name="Tasks"[^>]*r:id="([^"]+)"/.exec(workbookXml)![1];
    const target = new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Id="${rid}"`).exec(relsXml)!;
    const xml = await zip.file(`xl/${(target[1] ?? target[2]).replace(/^\/?xl\//, '')}`)!.async('string');
    const dataRows = exp.workbook.sheets.find((x) => x.def.name === 'Tasks')!.rows.length;
    assert.equal((xml.match(/<row /g) ?? []).length, dataRows + 1);
    const head = exp.workbook.sheets.find((x) => x.def.name === 'Tasks')!.def.columns;
    const letter = String.fromCharCode(65 + head.findIndex((c) => c.key === 'action'));
    assert.match(xml, new RegExp(`<dataValidation [^>]*sqref="${letter}2:${letter}1048576"`));
    assert.match(xml, /<col [^>]*style="\d+"/);
    // A script appending a row (SheetJS, as openpyxl's append does) lands on the row after the data.
    const wb = XLSX.read(new Uint8Array(bytes), { type: 'array', raw: true });
    const ws = wb.Sheets.Tasks;
    const headers = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: '' })[0] as string[];
    const added = headers.map((h) => (h === 'Task' ? 'Appended task' : h === 'Project ID' ? R.site : ''));
    XLSX.utils.sheet_add_aoa(ws, [added], { origin: -1 });
    const sheets: Record<string, unknown[][]> = {};
    for (const name of wb.SheetNames) sheets[name] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' });
    assert.equal(sheets.Tasks.length, dataRows + 2);
    const rv = review(sheets, live, { week: '2026-W50', sheets: exp.snapshot, timeZone: TZ });
    assert.equal(row(rv, 'tasks', 'Appended task').rowNumber, dataRows + 2);
  });

  test('Week priorities: Drop sets the priority to Dropped (Delete from older files means Drop); Pause and other actions off the list need a look', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    assert.ok(!sheets.Lists.flat().includes('Pause'));
    assert.ok(sheets.Lists.flat().includes('Drop'));
    assert.ok(!String(sheets['Instructions for AI'].flat().join('\n')).includes('Pause'));
    assert.match(sheets['Instructions for AI'].flat().join('\n'), /Week priorities: Drop/);
    setCell(sheets, 'Week priorities', R.pr, 'Action', 'delete');
    setCell(sheets, 'Recurring', R.s1, 'Action', 'Pause');
    const rv = review(sheets, live, snapshot);
    const pr = row(rv, 'priorities', 'Ship the site');
    assert.equal(pr.action, 'Drop');
    assert.match(row(rv, 'recurring', 'Team standup').problems.join(), /Action: use a value from the Lists sheet \(End\)/);
    const { plan, summary } = apply(rv, live);
    assert.equal(summary.dropped, 1);
    assert.deepEqual(plan.items.find((i) => i.write?.recordKind === 'priority')!.write!.fields, { status: 'Dropped', updatedAt: values.serverTime });
  });

  test('columns: an AI renames Start, End and Date; the columns step suggests them and the file reads as if it had not', async () => {
    const live = liveData();
    const { sheets, snapshot } = await fileOf(live);
    setCell(sheets, 'Tasks', R.t1, 'Start', '13:00');
    setCell(sheets, 'Tasks', R.t1, 'End', '14:30');
    setCell(sheets, 'Tasks', R.t1, 'Date', '09/12/2026');
    const expected = review(structuredClone(sheets), live, snapshot);
    const head = sheets.Tasks[0] as string[];
    head[head.indexOf('Start')] = 'Start time';
    head[head.indexOf('End')] = 'Finish';
    head[head.indexOf('Date')] = 'Scheduled date';

    // Read as it is: three unknown columns, and Date, Start and End missing (so no block change).
    const first = readTimeWorkbook(sheets);
    assert.ok(first.ok);
    const tasks = first.sheets.find((x) => x.def.name === 'Tasks')!;
    assert.deepEqual(tasks.unknownColumns, ['Scheduled date', 'Start time', 'Finish']);
    assert.deepEqual(tasks.missingColumns, ['Date', 'Start', 'End']);

    // The columns step: each suggested, with samples to recognise it by.
    const questions = columnQuestions(first, sheets);
    assert.deepEqual(questions.map((q) => [q.header, q.suggested]), [['Scheduled date', 'date'], ['Start time', 'start'], ['Finish', 'end']]);
    assert.ok(questions[1].samples.includes('13:00'), questions[1].samples.join());
    assert.deepEqual(questions[0].options.map((o) => o.key), ['date', 'start', 'end']);
    const choices = startingChoices(questions);
    assert.equal(choiceProblem(choices), null);

    // Read with the choices: the same review as the file with its own headers.
    const file = readTimeWorkbook(sheets, choices);
    assert.ok(file.ok);
    const rv = planTimeImport({ file, live, snapshot, timeZone: TZ, hours, now: NOW, exportedWeek: '2026-W50' });
    const strip = (x: typeof rv) => x.rows.map((r) => ({ key: r.key, kind: r.kind, block: r.block, changes: r.changes }));
    assert.deepEqual(strip(rv), strip(expected));
    assert.deepEqual(row(rv, 'tasks', 'Draft homepage').block, { date: '2026-12-09', start: '13:00', end: '14:30', mode: 'blocked' });

    // Remembered by header for next time; choosing one column twice is refused.
    assert.equal(rememberable(choices).Tasks['start time'], 'start');
    assert.match(choiceProblem({ Tasks: { 'Start time': 'start', Finish: 'start' } })!, /Start is chosen for two columns/);
    // Other likely names; nothing near is left unsuggested.
    const none = new Set<string>();
    assert.equal(suggestColumn(TASKS_SHEET, 'Deadline', none), 'due');
    assert.equal(suggestColumn(TASKS_SHEET, 'Duration (min)', none), 'estimate');
    assert.equal(suggestColumn(TASKS_SHEET, 'Strat', none), 'start');
    assert.equal(suggestColumn(TASKS_SHEET, 'Mood', none), null);
  });
});
