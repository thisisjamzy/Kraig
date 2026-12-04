// Builds the Time workbook's rows from Dreda's records (brief 3 Dec 2026,
// data workflow, 2.1, 2.2 and 6.1). Pure: it takes the records already
// loaded (with refs already written) and returns the sheets, the About
// values and the snapshot the import compares against. exportWorkbook.ts
// turns the result into an .xlsx.
//
// Time block mapping (owner decision, 3 Dec 2026): Date, Start and End are
// startTime and dueDate, as the task form and the Calendar use them; an
// all-day task is Date only; Due is the optional `deadline`, or, for a task
// with no startTime, its dueDate's day (Date then blank).

import type {
  FirestoreArea,
  FirestoreCalendarEvent,
  FirestoreProject,
  FirestoreSection,
  FirestoreTask,
  FirestoreWeekPriority,
} from '@/src/shared/firestore/types';
import { isRecurring, occurrencesInRange, seriesStart, type TaskItem } from '@/src/shared/tasks/recurringTasks';
import { toInsightTask } from '@/src/shared/insights/adapter';
import { estimateMinutes } from '@/src/viewmodels/insights/metrics';
import { describeRule, parseRRule } from '@/src/viewmodels/recurrence';
import { effectiveTimeMode } from '@/src/viewmodels/scheduling';
import { dueBy } from '@/src/viewmodels/deadline';
import { addDaysTo, dateText, dateTimeText, isoWeekOf, localInstant, localParts, longDateText, minutesOf, timeOf, weekDates, weekMonday } from './dateTime';
import { freeGaps, formatWeekHours, type Span, type WeekHours } from './workingHours';
import {
  AREAS_SHEET,
  CALENDAR_SHEET,
  FOLDERS_SHEET,
  FREE_TIME_SHEET,
  HOURS_SHEET,
  LAST_WEEK_SHEET,
  PRIORITIES_SHEET,
  PROJECTS_SHEET,
  RECURRING_SHEET,
  TASKS_SHEET,
  TIME_LISTS,
  TIME_SCHEMA,
  timeInstructions,
} from './schema/time';
import type { BuiltSheet, BuiltWorkbook, CellValue, SheetDef } from './schema/types';

/** What to include, all ticked by default (brief 6.1, step 1). */
export interface TimeInclude {
  planned: boolean;
  overdue: boolean;
  noDay: boolean;
  recurring: boolean;
  calendar: boolean;
  freeTime: boolean;
  lastWeek: boolean;
  hours: boolean;
  priorities: boolean;
}

export const INCLUDE_ALL: TimeInclude = {
  planned: true,
  overdue: true,
  noDay: true,
  recurring: true,
  calendar: true,
  freeTime: true,
  lastWeek: true,
  hours: true,
  priorities: true,
};

export const INCLUDE_LABELS: Record<keyof TimeInclude, string> = {
  planned: 'Open tasks planned or due that week, or due in the next 14 days',
  overdue: 'Overdue tasks',
  noDay: 'Tasks with no day',
  recurring: 'Recurring copies for that week',
  calendar: 'Calendar events',
  freeTime: 'Free time',
  lastWeek: 'Last week',
  hours: 'Hours',
  priorities: 'Current priorities',
};

export const SHORTEST_BLOCK = 15;
/** Open tasks with a deadline this many days ahead are exported whatever week they are planned for. */
export const DEADLINE_DAYS = 14;
const HOURS_WEEKS = 8;

export interface TimeExportInput {
  week: string;
  timeZone: string;
  currency: string;
  exportId: string;
  now: Date;
  hours: WeekHours;
  include: TimeInclude;
  /** Areas to include; null = all. */
  areaIds: string[] | null;
  areas: FirestoreArea[];
  folders: FirestoreSection[];
  projects: FirestoreProject[];
  /** Every task doc, recurring series included. */
  tasks: FirestoreTask[];
  events: FirestoreCalendarEvent[];
  priorities: FirestoreWeekPriority[];
}

export interface TimeExport {
  workbook: BuiltWorkbook;
  /** Editable values per sheet key, for users/{uid}/exports/{exportId}. */
  snapshot: Record<string, { id: string; values: Record<string, CellValue> }[]>;
  counts: Record<string, number>;
  /** Recurring copies listed for the week (made on the fly, never stored). */
  recurringCopies: number;
}

export const SHEET_KEYS: Record<string, string> = {
  [AREAS_SHEET.name]: 'areas',
  [FOLDERS_SHEET.name]: 'folders',
  [PROJECTS_SHEET.name]: 'projects',
  [RECURRING_SHEET.name]: 'recurring',
  [TASKS_SHEET.name]: 'tasks',
  [PRIORITIES_SHEET.name]: 'priorities',
};

const PENDINGISH = new Set(['Pending', 'Stuck', 'In Review']);
const isOpen = (t: Pick<FirestoreTask, 'done' | 'status'>) => !t.done && PENDINGISH.has(t.status ?? 'Pending');

/** "dreda-time-2026-W50.xlsx". */
export function timeFileName(week: string): string {
  return `dreda-time-${week}.xlsx`;
}

/** Next week by default (brief 6.1). */
export function defaultWeek(today: string): string {
  return isoWeekOf(addDaysTo(today, 7));
}

/** What the row builders need: every record, as loaded. */
export interface TimeRowContext {
  week: string;
  timeZone: string;
  now: Date;
  areas: FirestoreArea[];
  folders: FirestoreSection[];
  projects: FirestoreProject[];
  /** Every task doc, recurring series included. */
  tasks: FirestoreTask[];
  /** The week's priorities (Week priority on a task row is its rank). */
  priorities: FirestoreWeekPriority[];
}

/**
 * One row per record, exactly as the export writes it. The import builds
 * Dreda's side of a comparison with these, so a file read back with no
 * edits matches cell for cell.
 */
export function timeRowBuilder(ctx: TimeRowContext) {
  const tz = ctx.timeZone;
  const local = (d: { toDate(): Date } | null | undefined) => (d ? localParts(d.toDate(), tz) : null);
  const areaById = new Map(ctx.areas.map((a) => [a.id, a]));
  const folderById = new Map(ctx.folders.map((f) => [f.id, f]));
  const projectById = new Map(ctx.projects.map((p) => [p.id, p]));
  const seriesById = new Map(ctx.tasks.filter(isRecurring).map((s) => [s.id, s]));
  const placeOf = (t: { projectId: string | null; areaId: string | null; bucketId: string | null }) => {
    const project = t.projectId ? projectById.get(t.projectId) : undefined;
    const areaId = project?.areaId ?? t.areaId;
    const folderId = project?.bucketId ?? t.bucketId;
    return { project, area: areaId ? areaById.get(areaId) : undefined, folder: folderId ? folderById.get(folderId) : undefined, areaId };
  };
  const openCount = new Map<string, number>();
  for (const t of ctx.tasks) if (!t.archived && t.projectId && isOpen(t)) openCount.set(t.projectId, (openCount.get(t.projectId) ?? 0) + 1);
  const priorities = ctx.priorities.filter((p) => p.week === ctx.week);
  const priorityOf = (ref: string | null | undefined, seriesRef: string | null | undefined) =>
    priorities.find((p) => (ref && p.linkedRefs?.includes(ref)) || (seriesRef && p.linkedRefs?.includes(seriesRef)));
  const changed = (d: { updatedAt?: { toDate(): Date } } | { createdAt?: { toDate(): Date } }) => {
    const at = ('updatedAt' in d && d.updatedAt) || ('createdAt' in d && d.createdAt) || null;
    return at ? dateTimeText(at.toDate(), tz) : '';
  };
  const dueDay = (t: TaskItem) => t.deadline ?? (t.startTime ? null : local(t.dueDate)?.date ?? null);
  const blockOf = (t: TaskItem) => {
    if (!t.startTime) return { date: '', start: '', end: '', blockTime: '' };
    const s = local(t.startTime)!;
    if (t.allDay) return { date: dateText(s.date), start: '', end: '', blockTime: '' };
    const e = local(t.dueDate);
    return {
      date: dateText(s.date),
      start: s.time,
      end: e && e.date === s.date ? e.time : '',
      blockTime: effectiveTimeMode(t) === 'blocked' ? 'Yes' : 'No',
    };
  };
  const estimateOf = (t: TaskItem): number | null => {
    if (t.estimateHours) return Math.round(t.estimateHours * 60);
    return estimateMinutes(toInsightTask(t, ctx.now));
  };
  /** A copy of a repeating task: its series ref and date; any other task its own ref. */
  const idOf = (t: TaskItem) => {
    const s = t.seriesId ? seriesById.get(t.seriesId) : undefined;
    return s ? (s.ref ? `${s.ref}@${t.occurrenceKey}` : '') : t.ref ?? '';
  };

  const area = (a: FirestoreArea) => ({ id: a.ref ?? '', name: a.name, colour: a.color ?? '', lastChanged: changed(a), action: '' });
  const folder = (f: FirestoreSection) => {
    const ar = areaById.get(f.areaId);
    return { id: f.ref ?? '', areaId: ar?.ref ?? '', area: ar?.name ?? '', name: f.name, lastChanged: changed(f), action: '' };
  };
  const project = (p: FirestoreProject) => {
    const ar = p.areaId ? areaById.get(p.areaId) : undefined;
    const fo = p.bucketId ? folderById.get(p.bucketId) : undefined;
    return {
      id: p.ref ?? '',
      areaId: ar?.ref ?? '',
      area: ar?.name ?? '',
      folderId: fo?.ref ?? '',
      folder: fo?.name ?? '',
      name: p.name,
      status: p.status,
      priority: p.priority,
      start: dateText(local(p.startDate)?.date),
      due: dateText(local(p.endDate)?.date),
      colour: p.color ?? '',
      notes: p.notes ?? p.description ?? '',
      openTasks: openCount.get(p.id) ?? 0,
      lastChanged: changed(p),
      action: '',
    };
  };
  const task = (t: TaskItem) => {
    const place = placeOf(t);
    const s = t.seriesId ? seriesById.get(t.seriesId) : undefined;
    const pr = priorityOf(t.ref, s?.ref);
    return {
      id: idOf(t),
      projectId: place.project?.ref ?? '',
      area: place.area?.name ?? '',
      folder: place.folder?.name ?? '',
      project: place.project?.name ?? '',
      title: t.title,
      status: t.status ?? 'Pending',
      priority: t.priority,
      weekPriority: pr ? String(pr.rank) : '',
      due: dateText(dueDay(t)),
      ...blockOf(t),
      estimate: estimateOf(t),
      seriesId: s?.ref ?? '',
      subtasks: (t.subtasks ?? []).map((x) => x.title).join('; '),
      tags: (t.tags ?? []).join(', '),
      notes: t.notes ?? '',
      doneOn: dateText(local(t.completedAt)?.date),
      timesMoved: t.rescheduleCount ?? 0,
      lastChanged: changed(s ?? t),
      action: '',
    };
  };
  /** A series' row; null when it no longer repeats after the week. */
  const recurring = (s: FirestoreTask) => {
    const rule = s.rrule ? parseRRule(s.rrule) : null;
    const start = seriesStart(s);
    const monday = weekMonday(ctx.week);
    if (!rule || !start || !monday) return null;
    if (rule.until && rule.until < monday) return null;
    const next = occurrencesInRange(s, ctx.now, new Date(ctx.now.getTime() + 400 * 86_400_000)).find(isOpen);
    if (!next && rule.until) return null;
    const place = placeOf(s);
    const block = blockOf(s);
    return {
      id: s.ref ?? '',
      projectId: place.project?.ref ?? '',
      area: place.area?.name ?? '',
      folder: place.folder?.name ?? '',
      project: place.project?.name ?? '',
      title: s.title,
      repeats: describeRule(rule, start),
      starts: dateText(localParts(start, tz).date),
      ends: dateText(rule.until ?? null),
      start: block.start,
      end: block.end,
      blockTime: block.blockTime,
      estimate: estimateOf(s),
      priority: s.priority,
      nextDue: next?.startTime || next?.dueDate ? dateText(local(next.startTime ?? next.dueDate)!.date) : '',
      lastChanged: changed(s),
      action: '',
    };
  };
  const priority = (p: FirestoreWeekPriority) => ({
    id: p.ref ?? '',
    week: p.week,
    rank: String(p.rank),
    title: p.title,
    doneWhen: p.doneWhen ?? '',
    linked: (p.linkedRefs ?? []).join(', '),
    status: p.status,
    lastChanged: changed(p),
    action: '',
  });
  return { area, folder, project, task, recurring, priority, placeOf, blockOf, dueDay, idOf, local };
}

export function buildTimeExport(input: TimeExportInput): TimeExport {
  const tz = input.timeZone;
  const days = weekDates(input.week);
  const monday = weekMonday(input.week) as string;
  const from = localInstant(monday, '00:00', tz);
  const to = new Date(localInstant(addDaysTo(monday, 7), '00:00', tz).getTime() - 1);
  const today = localParts(input.now, tz).date;
  const local = (d: { toDate(): Date } | null | undefined) => (d ? localParts(d.toDate(), tz) : null);
  const inWeek = (date: string | null | undefined) => Boolean(date && date >= monday && date <= days[6]);
  const soonEnd = addDaysTo(today, DEADLINE_DAYS);

  // ---- places ------------------------------------------------------------
  const areaOk = (id: string | null | undefined) => input.areaIds === null || (id ? input.areaIds.includes(id) : false);
  const areaById = new Map(input.areas.map((a) => [a.id, a]));
  const folderById = new Map(input.folders.map((f) => [f.id, f]));
  const projectById = new Map(input.projects.map((p) => [p.id, p]));
  const placeOf = (t: { projectId: string | null; areaId: string | null; bucketId: string | null }) => {
    const project = t.projectId ? projectById.get(t.projectId) : undefined;
    const areaId = project?.areaId ?? t.areaId;
    const folderId = project?.bucketId ?? t.bucketId;
    return { project, area: areaId ? areaById.get(areaId) : undefined, folder: folderId ? folderById.get(folderId) : undefined, areaId };
  };

  const areas = input.areas.filter((a) => !a.archived && areaOk(a.id));
  const folders = input.folders.filter((f) => !f.archived && areaOk(f.areaId));
  const projects = input.projects.filter((p) => p.status !== 'Archived' && areaOk(p.areaId));

  // ---- tasks for the week -----------------------------------------------
  const oneOffs = input.tasks.filter((t) => !t.archived && !isRecurring(t));
  const series = input.tasks.filter((t) => !t.archived && isRecurring(t));
  const placed = (t: FirestoreTask) => areaOk(placeOf(t).areaId);

  const dayOfTask = (t: TaskItem) => (t.startTime ? local(t.startTime)!.date : null);
  const dueDay = (t: TaskItem) => t.deadline ?? (t.startTime ? null : local(t.dueDate)?.date ?? null);
  const overdue = (t: TaskItem) => {
    const at = dueBy(t, t.dueDate?.toDate() ?? t.startTime?.toDate() ?? null);
    return at !== null && localParts(at, tz).date < today;
  };

  const picked: TaskItem[] = [];
  for (const t of oneOffs) {
    if (!isOpen(t) || !placed(t)) continue;
    const day = dayOfTask(t);
    const due = dueDay(t);
    // Owner, 3 Dec 2026: a deadline in the next 14 days comes too, planned for the week or not.
    const dueSoon = Boolean(due && due >= today && due <= soonEnd);
    const planned = inWeek(day) || inWeek(due) || dueSoon;
    const noDay = !day && !due;
    const late = !planned && overdue(t);
    if ((planned && input.include.planned) || (noDay && input.include.noDay) || (late && input.include.overdue)) picked.push(t);
  }
  let recurringCopies = 0;
  if (input.include.recurring) {
    for (const s of series) {
      if (!placed(s)) continue;
      for (const o of occurrencesInRange(s, from, to)) {
        if (!isOpen(o)) continue;
        picked.push(o);
        recurringCopies++;
      }
    }
  }
  picked.sort(
    (a, b) =>
      (dayOfTask(a) ?? dueDay(a) ?? '9999').localeCompare(dayOfTask(b) ?? dueDay(b) ?? '9999') ||
      (a.startTime?.toMillis() ?? 0) - (b.startTime?.toMillis() ?? 0) ||
      a.title.localeCompare(b.title)
  );

  // ---- priorities ---------------------------------------------------------
  const priorities = input.include.priorities
    ? input.priorities.filter((p) => p.week === input.week).sort((a, b) => a.rank - b.rank)
    : [];

  // ---- rows ---------------------------------------------------------------
  const rowsOf = timeRowBuilder({ week: input.week, timeZone: tz, now: input.now, areas: input.areas, folders: input.folders, projects: input.projects, tasks: input.tasks, priorities });
  const { blockOf } = rowsOf;
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const areaRows = areas.map(rowsOf.area);
  const folderRows = folders.map(rowsOf.folder);
  const projectRows = projects.map(rowsOf.project);
  const taskRows = picked.map(rowsOf.task);
  const recurringRows = series.filter(placed).flatMap((s) => {
    const row = rowsOf.recurring(s);
    return row ? [row] : [];
  });
  const priorityRows = priorities.map(rowsOf.priority);

  // ---- read-only sheets --------------------------------------------------
  const linkedEventIds = new Set(input.tasks.flatMap((t) => Object.values(t.googleSync?.googleEventIds ?? {})));
  const events = input.events
    .filter((e) => !e.linkedTaskId && !linkedEventIds.has(e.googleEventId))
    .filter((e) => e.endAt.toMillis() > from.getTime() && e.startAt.toMillis() <= to.getTime());

  const calendarRows = input.include.calendar
    ? events
        .map((e) => {
          if (e.allDay) return { date: dateText(e.start.date ?? local(e.startAt)!.date), start: '', end: '', title: e.title, source: e.source === 'google' ? 'Google' : 'Dreda event', allDay: 'Yes' };
          const s = local(e.startAt)!;
          const en = local(e.endAt)!;
          return { date: dateText(s.date), start: s.time, end: en.date === s.date ? en.time : '23:59', title: e.title, source: e.source === 'google' ? 'Google' : 'Dreda event', allDay: 'No' };
        })
        .sort((a, b) => a.date.split('/').reverse().join('').localeCompare(b.date.split('/').reverse().join('')) || a.start.localeCompare(b.start))
    : [];

  // Busy time per day: blocking calendar events and blocked tasks (every
  // status but Cancelled: a done block still took the time).
  const busy = new Map<string, Span[]>(days.map((d) => [d, []]));
  const addBusy = (startAt: Date, endAt: Date) => {
    const s = localParts(startAt, tz);
    const e = localParts(endAt, tz);
    for (const d of days) {
      if (d < s.date || d > e.date) continue;
      const fromMin = d === s.date ? minutesOf(s.time) : 0;
      const toMin = d === e.date ? minutesOf(e.time) : 24 * 60;
      if (toMin > fromMin) busy.get(d)!.push({ from: fromMin, to: toMin });
    }
  };
  for (const e of events) if (e.blocksTime && !e.allDay) addBusy(e.startAt.toDate(), e.endAt.toDate());
  const weekTasks: TaskItem[] = [...oneOffs, ...series.flatMap((s) => occurrencesInRange(s, from, to))];
  for (const t of weekTasks) {
    if (t.allDay || !t.startTime || !t.dueDate || t.status === 'Cancelled') continue;
    if (effectiveTimeMode(t) !== 'blocked') continue;
    if (t.dueDate.toMillis() < from.getTime() || t.startTime.toMillis() > to.getTime()) continue;
    addBusy(t.startTime.toDate(), t.dueDate.toDate());
  }
  const freeRows = input.include.freeTime
    ? days.flatMap((d, i) =>
        freeGaps(input.hours[i], busy.get(d)!, SHORTEST_BLOCK).map((g) => ({ date: dateText(d), from: timeOf(g.from), to: timeOf(g.to), minutes: g.to - g.from }))
      )
    : [];

  // Last week and Hours: the Time Insights shapes (shared/insights/adapter).
  const histFrom = localInstant(addDaysTo(monday, -7 * HOURS_WEEKS), '00:00', tz);
  const history: TaskItem[] = [...oneOffs.filter(placed), ...series.filter(placed).flatMap((s) => occurrencesInRange(s, histFrom, from))].filter((t) => {
    const at = (t.startTime ?? t.dueDate)?.toMillis();
    return at !== undefined && at >= histFrom.getTime() && at < from.getTime();
  });
  const lastMonday = addDaysTo(monday, -7);
  const lastWeekRows = input.include.lastWeek
    ? history
        .filter((t) => (local(t.startTime ?? t.dueDate)!.date >= lastMonday))
        .sort((a, b) => (a.startTime ?? a.dueDate)!.toMillis() - (b.startTime ?? b.dueDate)!.toMillis())
        .map((t) => {
          const s = t.seriesId ? seriesById.get(t.seriesId) : undefined;
          const block = blockOf(t);
          const insight = toInsightTask(t, input.now);
          return {
            taskId: s ? (s.ref ? `${s.ref}@${t.occurrenceKey}` : '') : t.ref ?? '',
            title: t.title,
            project: placeOf(t).project?.name ?? '',
            date: block.date || dateText(local(t.dueDate)?.date),
            start: block.start,
            end: block.end,
            doneOn: dateText(local(t.completedAt)?.date),
            estimate: t.estimateHours ? Math.round(t.estimateHours * 60) : estimateMinutes(insight),
            actual: t.actualMinutes ?? null,
            timesMoved: t.rescheduleCount ?? 0,
            status: t.status ?? (t.done ? 'Done' : 'Pending'),
          };
        })
    : [];

  const hoursRows: Record<string, CellValue>[] = [];
  if (input.include.hours) {
    const byKey = new Map<string, { week: string; projectId: string | null; planned: number; blocked: number; done: number }>();
    for (const t of history) {
      if (t.status === 'Cancelled') continue;
      const insight = toInsightTask(t, input.now);
      const minutes = estimateMinutes(insight) ?? 0;
      const week = isoWeekOf(local(t.startTime ?? t.dueDate)!.date);
      const key = `${week}|${t.projectId ?? ''}`;
      const row = byKey.get(key) ?? { week, projectId: t.projectId, planned: 0, blocked: 0, done: 0 };
      row.planned += minutes;
      if (insight.mode === 'blocked') row.blocked += minutes;
      if (insight.status === 'done') row.done += insight.actualMinutes ?? minutes;
      byKey.set(key, row);
    }
    const hrs = (m: number) => Math.round((m / 60) * 10) / 10;
    for (const r of [...byKey.values()].sort((a, b) => a.week.localeCompare(b.week))) {
      if (!r.planned && !r.done) continue;
      const place = placeOf({ projectId: r.projectId, areaId: null, bucketId: null });
      hoursRows.push({ week: r.week, area: place.area?.name ?? '', folder: place.folder?.name ?? '', project: place.project?.name ?? 'No project', planned: hrs(r.planned), blocked: hrs(r.blocked), done: hrs(r.done) });
    }
  }

  // ---- assemble -----------------------------------------------------------
  const sheet = (def: SheetDef, rows: Record<string, CellValue>[]): BuiltSheet => ({ def, rows });
  const sheets: BuiltSheet[] = [
    sheet(AREAS_SHEET, areaRows),
    sheet(FOLDERS_SHEET, folderRows),
    sheet(PROJECTS_SHEET, projectRows),
    sheet(TASKS_SHEET, taskRows),
    sheet(RECURRING_SHEET, recurringRows),
    sheet(PRIORITIES_SHEET, priorityRows),
    ...(input.include.calendar ? [sheet(CALENDAR_SHEET, calendarRows)] : []),
    ...(input.include.freeTime ? [sheet(FREE_TIME_SHEET, freeRows)] : []),
    ...(input.include.lastWeek ? [sheet(LAST_WEEK_SHEET, lastWeekRows)] : []),
    ...(input.include.hours ? [sheet(HOURS_SHEET, hoursRows)] : []),
  ];

  const weekHours = formatWeekHours(input.hours);
  const instructionValues = {
    week: input.week,
    weekStart: longDateText(monday),
    weekEnd: longDateText(days[6]),
    timeZone: tz,
    workingHours: weekHours,
    shortestBlock: SHORTEST_BLOCK,
  };
  const workbook: BuiltWorkbook = {
    mode: 'time',
    fileName: timeFileName(input.week),
    about: [
      ['Mode', 'Time'],
      ['Schema', TIME_SCHEMA],
      ['Exported at', dateTimeText(input.now, tz)],
      ['Range', `${dateText(monday)} to ${dateText(days[6])}`],
      ['Export ID', input.exportId],
      ['Time zone', tz],
      ['Currency', input.currency],
      ['Week', input.week],
      ['Week starts', longDateText(monday)],
      ['Working hours', weekHours],
      ['Shortest block', `${SHORTEST_BLOCK} minutes`],
    ],
    instructions: timeInstructions(instructionValues),
    lists: TIME_LISTS,
    sheets,
  };

  const snapshot: TimeExport['snapshot'] = {};
  const counts: Record<string, number> = {};
  for (const s of sheets) {
    counts[s.def.name] = s.rows.length;
    const key = SHEET_KEYS[s.def.name];
    if (!key) continue;
    const editable = s.def.columns.filter((c) => !c.readOnly && c.key !== 'id' && c.key !== 'action');
    snapshot[key] = s.rows
      .filter((r) => r.id)
      .map((r) => ({ id: String(r.id), values: Object.fromEntries(editable.map((c) => [c.key, r[c.key] ?? null])) }));
  }
  return { workbook, snapshot, counts, recurringCopies };
}
