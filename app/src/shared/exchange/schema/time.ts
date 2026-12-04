// The Time workbook's sheets (brief 3 Dec 2026, data workflow, 2.2), its
// Lists and its Instructions for AI (section 7).
//
// Pure: no Firestore, no exceljs.

import type { ColumnDef, SheetDef } from './types';

export const TIME_SCHEMA = 'dreda-time/1';

export const TIME_LISTS: Record<string, string[]> = {
  'Task status': ['Pending', 'Stuck', 'In Review', 'Done', 'Cancelled'],
  Priority: ['Low', 'Medium', 'High', 'Urgent'],
  'Project status': ['Active', 'Completed', 'Archived'],
  'Yes or No': ['Yes', 'No'],
  'Priority status': ['Open', 'Done', 'Dropped'],
  Rank: ['1', '2', '3'],
  'Area action': ['Archive'],
  'Folder action': ['Archive'],
  'Project action': ['Done', 'Archive'],
  'Task action': ['Done', 'Delete'],
  'Recurring action': ['End'],
  'Priority action': ['Drop'],
};

const id = (prefix: string): ColumnDef => ({ key: 'id', header: 'ID', width: 13, note: `Never change, invent or reuse an ID. Leave it blank on a new row. IDs here start with ${prefix}-.` });
const lastChanged: ColumnDef = { key: 'lastChanged', header: 'Last changed', readOnly: true, text: true, width: 17 };
const action = (list: string): ColumnDef => ({ key: 'action', header: 'Action', list, width: 10, note: 'Blank: apply what this row says.' });

export const AREAS_SHEET: SheetDef = {
  name: 'Areas',
  purpose: 'the areas of life or work everything sits in',
  prefixes: ['AR'],
  columns: [id('AR'), { key: 'name', header: 'Area', width: 24 }, { key: 'colour', header: 'Colour', width: 10 }, lastChanged, action('Area action')],
};

export const FOLDERS_SHEET: SheetDef = {
  name: 'Folders',
  purpose: 'the folders inside each area; changing the Area moves the folder and everything in it',
  prefixes: ['FD'],
  columns: [
    id('FD'),
    { key: 'areaId', header: 'Area ID', width: 13 },
    { key: 'area', header: 'Area', width: 20 },
    { key: 'name', header: 'Folder', width: 24 },
    lastChanged,
    action('Folder action'),
  ],
};

export const PROJECTS_SHEET: SheetDef = {
  name: 'Projects',
  purpose: 'the projects inside each folder; changing the Folder moves the project and its tasks',
  prefixes: ['PJ'],
  columns: [
    id('PJ'),
    { key: 'areaId', header: 'Area ID', width: 13 },
    { key: 'area', header: 'Area', width: 18 },
    { key: 'folderId', header: 'Folder ID', width: 13 },
    { key: 'folder', header: 'Folder', width: 18 },
    { key: 'name', header: 'Project', width: 26 },
    { key: 'status', header: 'Status', list: 'Project status', width: 11 },
    { key: 'priority', header: 'Priority', list: 'Priority', width: 10 },
    { key: 'start', header: 'Start', text: true, type: 'date', width: 12 },
    { key: 'due', header: 'Due', text: true, type: 'date', width: 12 },
    { key: 'colour', header: 'Colour', width: 10 },
    { key: 'notes', header: 'Notes', width: 30 },
    { key: 'openTasks', header: 'Open tasks', readOnly: true, width: 11 },
    lastChanged,
    action('Project action'),
  ],
};

export const TASKS_SHEET: SheetDef = {
  name: 'Tasks',
  purpose: 'every task for the week, with its time block (Date, Start, End)',
  prefixes: ['TK', 'RC'],
  columns: [
    { ...id('TK'), note: 'Never change, invent or reuse an ID. Leave it blank on a new task. A copy of a repeating task has its series ID and its date, like RC-7K2QXM@2026-12-08.' },
    { key: 'projectId', header: 'Project ID', width: 13 },
    { key: 'area', header: 'Area', inputOnNew: true, width: 16, note: 'Set by the project on existing tasks. Fill it only for a new task in a new project.' },
    { key: 'folder', header: 'Folder', inputOnNew: true, width: 16, note: 'Set by the project on existing tasks. Fill it only for a new task in a new project.' },
    { key: 'project', header: 'Project', width: 22 },
    { key: 'title', header: 'Task', width: 34 },
    { key: 'status', header: 'Status', list: 'Task status', width: 11 },
    { key: 'priority', header: 'Priority', list: 'Priority', width: 10 },
    { key: 'weekPriority', header: 'Week priority', width: 13, note: 'The rank (1, 2, 3) or ID of a row on the Week priorities sheet.' },
    { key: 'due', header: 'Due', text: true, type: 'date', width: 12, note: 'The deadline, dd/mm/yyyy. Separate from when the work is done.' },
    { key: 'date', header: 'Date', text: true, type: 'date', width: 12, note: 'The day the task is planned for, dd/mm/yyyy.' },
    { key: 'start', header: 'Start', text: true, type: 'time', width: 8, note: 'The time block on that day, HH:mm. Write CLEAR to unblock the task.' },
    { key: 'end', header: 'End', text: true, type: 'time', width: 8, note: 'HH:mm, after Start, the same day. Blank: Start plus Estimate.' },
    { key: 'blockTime', header: 'Block time', list: 'Yes or No', width: 10, note: 'Yes: the block is put in the calendar. Yes whenever Start is filled.' },
    { key: 'estimate', header: 'Estimate (min)', type: 'number', width: 14 },
    { key: 'seriesId', header: 'Series ID', readOnly: true, width: 13 },
    { key: 'subtasks', header: 'Subtasks', type: 'subtasks', width: 26, note: 'One per line, or separated by ;' },
    { key: 'tags', header: 'Tags', type: 'tags', width: 16, note: 'Separated by commas.' },
    { key: 'notes', header: 'Notes', width: 30 },
    { key: 'doneOn', header: 'Done on', readOnly: true, text: true, width: 12 },
    { key: 'timesMoved', header: 'Times moved', readOnly: true, width: 12 },
    lastChanged,
    action('Task action'),
  ],
};

export const RECURRING_SHEET: SheetDef = {
  name: 'Recurring',
  purpose: 'one row per repeating task; a change applies from the first copy after this week',
  prefixes: ['RC'],
  columns: [
    id('RC'),
    { key: 'projectId', header: 'Project ID', width: 13 },
    { key: 'area', header: 'Area', inputOnNew: true, width: 16 },
    { key: 'folder', header: 'Folder', inputOnNew: true, width: 16 },
    { key: 'project', header: 'Project', width: 22 },
    { key: 'title', header: 'Task', width: 30 },
    { key: 'repeats', header: 'Repeats', width: 22, note: 'For example: Daily, Weekdays, Weekly on Mon and Thu, Every 2 weeks, Monthly.' },
    { key: 'starts', header: 'Starts', text: true, type: 'date', width: 12 },
    { key: 'ends', header: 'Ends', text: true, type: 'date', width: 12, note: 'The last date, dd/mm/yyyy. Blank: repeats until ended.' },
    { key: 'start', header: 'Start', text: true, type: 'time', width: 8 },
    { key: 'end', header: 'End', text: true, type: 'time', width: 8 },
    { key: 'blockTime', header: 'Block time', list: 'Yes or No', width: 10 },
    { key: 'estimate', header: 'Estimate (min)', type: 'number', width: 14 },
    { key: 'priority', header: 'Priority', list: 'Priority', width: 10 },
    { key: 'nextDue', header: 'Next due', readOnly: true, text: true, width: 12 },
    lastChanged,
    action('Recurring action'),
  ],
};

export const PRIORITIES_SHEET: SheetDef = {
  name: 'Week priorities',
  purpose: 'up to three priorities for the week, and the tasks and projects they link to',
  prefixes: ['PR'],
  columns: [
    id('PR'),
    { key: 'week', header: 'Week', text: true, type: 'week', width: 10 },
    { key: 'rank', header: 'Rank', list: 'Rank', width: 7 },
    { key: 'title', header: 'Priority', width: 30 },
    { key: 'doneWhen', header: 'Done when', width: 30 },
    { key: 'linked', header: 'Linked IDs', type: 'refs', width: 30, note: 'Project and task IDs, separated by commas.' },
    { key: 'status', header: 'Status', list: 'Priority status', width: 10 },
    lastChanged,
    action('Priority action'),
  ],
};

export const CALENDAR_SHEET: SheetDef = {
  name: 'Calendar',
  readOnly: true,
  purpose: 'fixed events for the week that the plan must go around',
  columns: [
    { key: 'date', header: 'Date', text: true, width: 12 },
    { key: 'start', header: 'Start', text: true, width: 8 },
    { key: 'end', header: 'End', text: true, width: 8 },
    { key: 'title', header: 'Title', width: 34 },
    { key: 'source', header: 'Source', width: 10 },
    { key: 'allDay', header: 'All day', width: 8 },
  ],
};

export const FREE_TIME_SHEET: SheetDef = {
  name: 'Free time',
  readOnly: true,
  purpose: 'the gaps in each working day after calendar events and blocked tasks',
  columns: [
    { key: 'date', header: 'Date', text: true, width: 12 },
    { key: 'from', header: 'From', text: true, width: 8 },
    { key: 'to', header: 'To', text: true, width: 8 },
    { key: 'minutes', header: 'Minutes', width: 9 },
  ],
};

export const LAST_WEEK_SHEET: SheetDef = {
  name: 'Last week',
  readOnly: true,
  purpose: 'what was planned last week and what really happened, for realistic estimates',
  columns: [
    { key: 'taskId', header: 'Task ID', width: 13 },
    { key: 'title', header: 'Task', width: 34 },
    { key: 'project', header: 'Project', width: 22 },
    { key: 'date', header: 'Date', text: true, width: 12 },
    { key: 'start', header: 'Start', text: true, width: 8 },
    { key: 'end', header: 'End', text: true, width: 8 },
    { key: 'doneOn', header: 'Done on', text: true, width: 12 },
    { key: 'estimate', header: 'Estimate (min)', width: 14 },
    { key: 'actual', header: 'Actual (min)', width: 12 },
    { key: 'timesMoved', header: 'Times moved', width: 12 },
    { key: 'status', header: 'Status', width: 11 },
  ],
};

export const HOURS_SHEET: SheetDef = {
  name: 'Hours',
  readOnly: true,
  purpose: 'planned, blocked and done hours per project for the last eight weeks',
  columns: [
    { key: 'week', header: 'Week', text: true, width: 10 },
    { key: 'area', header: 'Area', width: 18 },
    { key: 'folder', header: 'Folder', width: 18 },
    { key: 'project', header: 'Project', width: 24 },
    { key: 'planned', header: 'Planned hours', width: 14 },
    { key: 'blocked', header: 'Blocked hours', width: 14 },
    { key: 'done', header: 'Done hours', width: 12 },
  ],
};

/** The editable sheets, in the order the import applies them (parents first). */
export const TIME_EDITABLE = [AREAS_SHEET, FOLDERS_SHEET, PROJECTS_SHEET, RECURRING_SHEET, TASKS_SHEET, PRIORITIES_SHEET];
export const TIME_READ_ONLY = [CALENDAR_SHEET, FREE_TIME_SHEET, LAST_WEEK_SHEET, HOURS_SHEET];

export interface TimeInstructionValues {
  week: string;
  weekStart: string;
  weekEnd: string;
  timeZone: string;
  workingHours: string;
  shortestBlock: number;
}

/** The Instructions for AI text (brief section 7), with the About sheet's values. */
export function timeInstructions(v: TimeInstructionValues): string {
  return `This file comes from Dreda, a time and money planner. It is a Time file for week ${v.week},
${v.weekStart} to ${v.weekEnd}, in time zone ${v.timeZone}.
The user will tell you what is on their mind for the week. Turn that into a plan in this file
and return it as an .xlsx file with the same sheets and the same column headers.

IDs
- The first column of every sheet is the ID. Never change, invent or reuse an ID.
- To add something new, add a row with the ID left blank.
- To change something, change cells on its existing row and keep its ID.
- Removing a row does nothing. To complete, end or remove something, use the Action column:
  Tasks: Done or Delete. Recurring: End (no copies after this week). Week priorities: Drop.
  Projects: Done or Archive. Areas and Folders: Archive.

Columns
- Grey columns and sheets marked (read only) are for reading. Changes to them are ignored.
- A blank cell on an existing row means no change. Write CLEAR to empty a value.
- Every task needs a project. Use the Project ID of an existing project.
  For a new project, leave Project ID blank and fill Area, Folder and Project,
  copying names exactly from the Areas, Folders and Projects sheets where they exist.
- Never create a project, folder, area or task that already exists under another spelling.
- Use only values from the Lists sheet.

Dates and times
- Dates as dd/mm/yyyy. Times as HH:mm, 24-hour, in ${v.timeZone}. Example: 09/12/2026, 14:30.
- Write dates and times as text, not as spreadsheet dates.
- Due is the deadline. Date, Start and End are when the task is done.

Time blocking (on the Tasks sheet)
- Give each task you plan a Date, a Start and an End. That is its time block.
  Leave Block time as Yes. A task with a Date but no times is planned for the day without a block.
- One block per task. Work that needs two sittings is two tasks (part 1, part 2).
- Blocks stay inside working hours: ${v.workingHours}.
- Never overlap a Calendar event or another task's block. Use the Free time sheet to find gaps.
- No block shorter than ${v.shortestBlock} minutes, and none that crosses midnight.
- A block should be about as long as the task's Estimate. Set Estimate on new tasks.
- Leave room between blocks; do not fill every free minute.
- To move a task, change its Date, Start or End. To unblock it, write CLEAR in Start.

Planning the week
- Turn what the user tells you into tasks; leave out anything that is not a task.
- Use Last week and Hours to set realistic estimates.
- Set up to three Week priorities, link tasks to them, and block their tasks first.
- Overdue tasks: plan them, move their Due date, or ask the user.
- To change a repeating task for good, edit its Recurring row. To change this week's copy,
  edit its Tasks row.
- Before returning the file, check every task's block against these rules.`;
}

/** The prompt to paste into an AI chat with the file (Plan your week, step 2). */
export function timePrompt(v: TimeInstructionValues): string {
  return `I am attaching my Dreda Time file for week ${v.week}. Read its Instructions for AI sheet and follow it.
I will now tell you everything on my mind for the week. Plan it in the file, then return the file to me as .xlsx.

${timeInstructions(v)}`;
}
