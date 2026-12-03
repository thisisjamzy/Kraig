// The Time workbook export (app/src/shared/exchange; brief 3 Dec 2026, data
// workflow, 2.1, 2.2, 2.4 and 10). Builds a week from records, writes the
// .xlsx with exceljs and reads it back with SheetJS, as the import will.
// Run: npx tsx --test test/timeExport.test.ts

process.env.TZ = 'Africa/Douala';

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { Timestamp } from 'firebase/firestore';
import type { FirestoreArea, FirestoreCalendarEvent, FirestoreProject, FirestoreSection, FirestoreTask } from '../app/src/shared/firestore/types';
import { buildTimeExport, defaultWeek, INCLUDE_ALL } from '../app/src/shared/exchange/timeExport';
import { workbookBytes } from '../app/src/shared/exchange/exportWorkbook';
import { formatWeekHours, freeGaps, hoursFromSettings, parseWeekHours } from '../app/src/shared/exchange/workingHours';
import { localInstant } from '../app/src/shared/exchange/dateTime';
import { deadlineEnd, dueBy } from '../app/src/viewmodels/deadline';
import { blockedText, todayPlanPrompt } from '../app/src/viewmodels/planWeek';
import type { FirestoreExportSnapshot } from '../app/src/shared/firestore/types';

const TZ = 'Africa/Douala';
const at = (date: string, time: string) => Timestamp.fromDate(localInstant(date, time, TZ));

const area: FirestoreArea = { id: 'a1', ref: 'AR-1EWG7S', name: 'Work', emoji: null, color: 'blue', description: 'Work', archived: false };
const folder: FirestoreSection = { id: 'f1', ref: 'FD-2ABCD5', name: 'Clients', emoji: null, color: 'blue', description: 'Clients', areaId: 'a1', archived: false };
const project: FirestoreProject = {
  id: 'p1',
  ref: 'PJ-3XYZQ7',
  name: 'Website',
  emoji: null,
  areaId: 'a1',
  bucketId: 'f1',
  color: 'blue',
  priority: 'High',
  startDate: null,
  endDate: null,
  originalEndDate: null,
  rescheduleCount: 0,
  status: 'Active',
  description: 'The new site',
};

function task(extra: Partial<FirestoreTask>): FirestoreTask {
  return {
    id: 't',
    title: 'Task',
    emoji: null,
    type: 'ToDo',
    priority: 'Medium',
    projectId: 'p1',
    areaId: 'a1',
    bucketId: 'f1',
    parentTaskId: null,
    done: false,
    status: 'Pending',
    startTime: null,
    dueDate: null,
    allDay: false,
    originalDueDate: null,
    rescheduleCount: 0,
    completedAt: null,
    calendarEventId: null,
    dependsOnTaskId: null,
    estimatedCost: null,
    linkedTransactionId: null,
    notes: '',
    tags: [],
    archived: false,
    createdBy: 'u',
    ...extra,
  };
}

const tasks: FirestoreTask[] = [
  // A block on Wednesday 9 Dec, 14:30 to 16:00, blocked.
  task({ id: 't1', ref: 'TK-AAAAA1', title: 'Draft homepage', startTime: at('2026-12-09', '14:30'), dueDate: at('2026-12-09', '16:00'), timeMode: 'blocked', deadline: '2026-12-11' }),
  // An all-day task on Thursday.
  task({ id: 't2', ref: 'TK-BBBBB2', title: 'Call printer', startTime: at('2026-12-10', '00:00'), dueDate: at('2026-12-10', '00:00'), allDay: true }),
  // No startTime: its dueDate's day is Due, Date blank.
  task({ id: 't3', ref: 'TK-CCCCC3', title: 'Send invoice', dueDate: at('2026-12-08', '17:00') }),
  // No day at all.
  task({ id: 't4', ref: 'TK-DDDDD4', title: 'Someday idea' }),
  // Overdue from last month.
  task({ id: 't5', ref: 'TK-EEEEE5', title: 'Old report', dueDate: at('2026-11-20', '17:00') }),
  // Planned for January, but its deadline is in 10 days: exported.
  task({ id: 't7', ref: 'TK-GGGGG7', title: 'Tax form', startTime: at('2027-01-11', '09:00'), dueDate: at('2027-01-11', '10:00'), deadline: '2026-12-14' }),
  // Its deadline is 20 days away and it is not planned this week: not exported.
  task({ id: 't8', ref: 'TK-HHHHH8', title: 'Far off', deadline: '2026-12-24' }),
  // Done: left out of Tasks.
  task({ id: 't6', ref: 'TK-FFFFF6', title: 'Finished', status: 'Done', done: true, startTime: at('2026-12-08', '09:00'), dueDate: at('2026-12-08', '10:00') }),
  // Weekly on Monday 09:00 to 09:30 from 2 Nov 2026.
  task({ id: 's1', ref: 'RC-7K2QXM', title: 'Team standup', type: 'Meeting', rrule: 'FREQ=WEEKLY;BYDAY=MO', startTime: at('2026-11-02', '09:00'), dueDate: at('2026-11-02', '09:30'), timeMode: 'blocked' }),
];

const events = [
  {
    id: 'e1',
    googleEventId: 'g1',
    recurringEventId: null,
    kind: 'meeting',
    source: 'google',
    title: 'Dentist',
    description: null,
    location: null,
    allDay: false,
    start: {},
    end: {},
    startAt: at('2026-12-09', '10:00'),
    endAt: at('2026-12-09', '11:00'),
    blocksTime: true,
    selfResponse: null,
    organizer: null,
    attendees: [],
    eventType: null,
    meetingLink: null,
    htmlLink: null,
    updated: null,
    syncedAt: at('2026-12-01', '00:00'),
  },
] as unknown as FirestoreCalendarEvent[];

const hours = hoursFromSettings({ workStart: '08:00', workEnd: '18:00' });

function build() {
  return buildTimeExport({
    week: '2026-W50',
    timeZone: TZ,
    currency: 'XAF',
    exportId: 'exp1',
    now: localInstant('2026-12-04', '12:00', TZ),
    hours,
    include: INCLUDE_ALL,
    areaIds: null,
    areas: [area],
    folders: [folder],
    projects: [project],
    tasks,
    events,
    priorities: [{ id: 'w1', ref: 'PR-QQQQQ1', week: '2026-W50', rank: 1, title: 'Ship the site', linkedRefs: ['TK-AAAAA1'], status: 'Open' }],
  });
}

describe('the Tasks sheet', () => {
  const ex = build();
  const rows = ex.workbook.sheets.find((s) => s.def.name === 'Tasks')!.rows;
  const byTitle = (t: string) => rows.find((r) => r.title === t)!;

  test('a block reads as Date, Start, End and Block time, with its deadline as Due', () => {
    const r = byTitle('Draft homepage');
    assert.equal(r.date, '09/12/2026');
    assert.equal(r.start, '14:30');
    assert.equal(r.end, '16:00');
    assert.equal(r.blockTime, 'Yes');
    assert.equal(r.due, '11/12/2026');
    assert.equal(r.estimate, 90);
    assert.equal(r.weekPriority, '1');
    assert.equal(r.projectId, 'PJ-3XYZQ7');
    assert.equal(r.area, 'Work');
    assert.equal(r.folder, 'Clients');
  });
  test('an all-day task is Date only', () => {
    const r = byTitle('Call printer');
    assert.equal(r.date, '10/12/2026');
    assert.equal(r.start, '');
    assert.equal(r.blockTime, '');
  });
  test('a task with no startTime exports its dueDate as Due, Date blank', () => {
    const r = byTitle('Send invoice');
    assert.equal(r.due, '08/12/2026');
    assert.equal(r.date, '');
  });
  test('a deadline in the next 14 days brings a task in, whatever week it is planned for', () => {
    assert.equal(byTitle('Tax form').due, '14/12/2026');
    assert.equal(rows.find((r) => r.title === 'Far off'), undefined);
  });
  test('no-day and overdue tasks are in; done ones are not', () => {
    assert.ok(byTitle('Someday idea'));
    assert.ok(byTitle('Old report'));
    assert.equal(rows.find((r) => r.title === 'Finished'), undefined);
  });
  test("the week's recurring copy carries the series ref and its date", () => {
    const r = byTitle('Team standup');
    assert.equal(r.id, 'RC-7K2QXM@2026-12-07');
    assert.equal(r.seriesId, 'RC-7K2QXM');
    assert.equal(r.start, '09:00');
    assert.equal(ex.recurringCopies, 1);
  });
  test('the snapshot keeps the editable values only', () => {
    const snap = ex.snapshot.tasks.find((r) => r.id === 'TK-AAAAA1')!;
    assert.equal(snap.values.start, '14:30');
    assert.equal('seriesId' in snap.values, false);
    assert.equal('lastChanged' in snap.values, false);
  });
});

describe('the read-only sheets', () => {
  const ex = build();
  const sheet = (n: string) => ex.workbook.sheets.find((s) => s.def.name === n)!.rows;
  test('Calendar lists the Google event', () => {
    assert.deepEqual(sheet('Calendar').map((r) => [r.date, r.start, r.end, r.title]), [['09/12/2026', '10:00', '11:00', 'Dentist']]);
  });
  test('Free time on Wednesday goes around the event and the block', () => {
    const wed = sheet('Free time').filter((r) => r.date === '09/12/2026').map((r) => `${r.from}-${r.to}`);
    assert.deepEqual(wed, ['08:00-10:00', '11:00-14:30', '16:00-18:00']);
    const mon = sheet('Free time').filter((r) => r.date === '07/12/2026').map((r) => `${r.from}-${r.to}`);
    assert.deepEqual(mon, ['08:00-09:00', '09:30-18:00']);
    assert.equal(sheet('Free time').some((r) => r.date === '12/12/2026'), false);
  });
  test('the About sheet carries the week and working hours', () => {
    const about = Object.fromEntries(ex.workbook.about);
    assert.equal(about.Week, '2026-W50');
    assert.equal(about['Week starts'], 'Monday 07/12/2026');
    assert.equal(about['Working hours'], 'Mon to Fri 08:00 to 18:00, Sat to Sun off');
    assert.equal(ex.workbook.fileName, 'dreda-time-2026-W50.xlsx');
  });
});

describe('the .xlsx file', () => {
  test('reads back with SheetJS: sheet order, read-only headers, text dates', async () => {
    const bytes = await workbookBytes(build().workbook);
    const wb = XLSX.read(new Uint8Array(bytes), { type: 'array' });
    assert.deepEqual(wb.SheetNames.slice(0, 5), ['About', 'Instructions for AI', 'Lists', 'Areas', 'Folders']);
    assert.ok(wb.SheetNames.includes('Week priorities'));
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.Tasks, { defval: '' });
    const draft = rows.find((r) => r.Task === 'Draft homepage')!;
    assert.equal(draft.ID, 'TK-AAAAA1');
    assert.equal(draft.Date, '09/12/2026');
    assert.equal(draft.Start, '14:30');
    assert.ok('Series ID (read only)' in draft);
    const calendarHeader = XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Calendar, { header: 1 })[0];
    assert.equal(calendarHeader[0], 'Date (read only)');
  });
});

describe('working hours and deadlines', () => {
  test('hours from settings, written and read back', () => {
    const week = hoursFromSettings({ workStart: '08:00', workEnd: '18:00', weekdayHours: [8, 8, 8, 8, 6, 4, 0] });
    const text = formatWeekHours(week);
    assert.equal(text, 'Mon to Thu 08:00 to 16:00, Fri 08:00 to 14:00, Sat 08:00 to 12:00, Sun off');
    assert.deepEqual(parseWeekHours(text), week);
    assert.equal(parseWeekHours('whenever'), null);
  });
  test('free gaps drop the ones shorter than the shortest block', () => {
    assert.deepEqual(freeGaps({ start: '08:00', end: '10:00' }, [{ from: 490, to: 600 }], 15), [{ from: 480, to: 490 }].filter((g) => g.to - g.from >= 15));
  });
  test('overdue reads the deadline, falling back to the schedule', () => {
    assert.equal(deadlineEnd({ deadline: '2026-12-11' })?.getDate(), 11);
    assert.equal(deadlineEnd({ deadline: '2026-12-11', seriesId: 's' }), null);
    const fallback = new Date(2026, 11, 1);
    assert.equal(dueBy({}, fallback), fallback);
  });
  test('next week by default', () => assert.equal(defaultWeek('2026-12-04'), '2026-W50'));
});

describe("Today's Plan your week prompt", () => {
  const exp = (stage: FirestoreExportSnapshot['stage'], week = '2026-W50') => ({ id: 'e', mode: 'time', schema: 's', week, timeZone: TZ, sheets: {}, stage }) as FirestoreExportSnapshot;
  test('Plan next week from Friday to Sunday only', () => {
    assert.equal(todayPlanPrompt('2026-12-04', null), 'plan'); // Friday
    assert.equal(todayPlanPrompt('2026-12-06', null), 'plan'); // Sunday
    assert.equal(todayPlanPrompt('2026-12-02', null), null); // Wednesday
  });
  test('Import your plan from the export until the import is done, any day', () => {
    assert.equal(todayPlanPrompt('2026-12-04', exp('exported')), 'import');
    assert.equal(todayPlanPrompt('2026-12-08', exp('promptCopied')), 'import');
    assert.equal(todayPlanPrompt('2026-12-05', exp('imported')), null);
    assert.equal(todayPlanPrompt('2026-12-05', exp('dismissed')), 'plan');
  });
});

describe('an export stopped by unconfirmed IDs', () => {
  test('says why, that nothing was exported, and what to do', () => {
    assert.match(blockedText('offline', 1), /^1 record made on this device has not reached Dreda yet.*Nothing was exported\. Connect to the internet and try again\.$/);
    assert.match(blockedText('refused', 3), /could not confirm the IDs of 3 records.*Nothing was exported/);
  });
});
