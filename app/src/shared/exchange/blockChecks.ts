// The time checks on task blocks in a Time file (brief 3 Dec 2026, data
// workflow, 3.4). Run on the whole week at once, against live data, after
// the file's own moves and clears: a task moved out of the way in the same
// file clears the clash it was causing, because only the blocks as they
// will be after the import take part.
//
// The overlap test is the app's own (viewmodels/scheduling.ts,
// checkAvailability): a blocked window can't overlap anything, a free one
// can share with other free ones.
//
// Pure.

import type { TaskStatus, TimeMode } from '@/src/shared/firestore/types';
import { checkAvailability, type ScheduledTask } from '@/src/viewmodels/scheduling';
import { DAY_SHORT, type WeekHours } from './workingHours';
import { dateText, isoWeekday, localInstant, minutesOf, weekDates } from './dateTime';

export interface PlannedBlock {
  /** The review row's key, or "live:<task id>" for a block the file doesn't touch. */
  key: string;
  label: string;
  /** "yyyy-mm-dd" */
  date: string | null;
  /** "HH:mm" */
  start: string | null;
  end: string | null;
  mode: TimeMode;
  status: TaskStatus;
  /** Minutes. */
  estimate: number | null;
  /** The deadline, "yyyy-mm-dd". */
  due: string | null;
  /** The file sets or moves this block: it is checked. Others only take part. */
  checked: boolean;
}

export interface FixedEvent {
  title: string;
  date: string;
  start: string | null;
  end: string | null;
  allDay: boolean;
  /** Busy in its calendar (an event marked Free there is left out). */
  blocks: boolean;
}

export interface BlockCheckInput {
  week: string;
  timeZone: string;
  hours: WeekHours;
  /** Minutes. */
  shortest: number;
  blocks: PlannedBlock[];
  events: FixedEvent[];
}

export interface BlockCheck {
  clash: boolean;
  outsideHours: boolean;
  /** Needs a look; can't be ticked until fixed. */
  problems: string[];
  /** Needs a look, but can be ticked to keep (a block outside the week). */
  outsideWeek: string | null;
  notes: string[];
  /** What it clashes with. */
  clashWith: string[];
}

export interface DayLoad {
  date: string;
  blockedMinutes: number;
  workingMinutes: number;
  note: string | null;
}

export interface BlockCheckResult {
  rows: Record<string, BlockCheck>;
  days: DayLoad[];
}

const hm = (m: number) => {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
};

/** A block's start and end minutes, or the reason it can't have them. */
export function blockSpan(b: Pick<PlannedBlock, 'date' | 'start' | 'end'>, shortest: number): { from: number; to: number } | { problem: string } | null {
  if (!b.start && !b.end) return null;
  if (!b.date) return { problem: 'Which day? Give this block a Date.' };
  if (!b.start) return { problem: 'This block has an End but no Start.' };
  if (!b.end) return { problem: 'Give this block an End, or an Estimate.' };
  const from = minutesOf(b.start);
  const to = minutesOf(b.end);
  if (to < from) return { problem: 'End is after midnight. Split this into two tasks.' };
  if (to === from) return { problem: 'End is not after Start.' };
  if (to - from < shortest) return { problem: `This block is shorter than ${shortest} minutes.` };
  return { from, to };
}

export function checkBlocks(input: BlockCheckInput): BlockCheckResult {
  const days = weekDates(input.week);
  const weekNo = input.week.split('-W')[1] ?? input.week;
  const at = (date: string, minutes: number) => localInstant(date, `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, input.timeZone);

  // Every window as the scheduler sees it.
  const spans = new Map<string, { from: number; to: number }>();
  const scheduled: ScheduledTask[] = [];
  for (const b of input.blocks) {
    const span = blockSpan(b, input.shortest);
    if (!span || 'problem' in span || !b.date) continue;
    spans.set(b.key, span);
    scheduled.push({ id: b.key, title: b.label, start: at(b.date, span.from), end: at(b.date, span.to), mode: b.mode, allDay: false, status: b.status });
  }
  input.events.forEach((e, i) => {
    if (!e.blocks || e.allDay || !e.start || !e.end) return;
    const from = minutesOf(e.start);
    const to = minutesOf(e.end);
    if (to <= from) return;
    scheduled.push({ id: `event:${i}`, title: e.title, start: at(e.date, from), end: at(e.date, to), mode: 'blocked', allDay: false, source: 'google' });
  });

  const rows: Record<string, BlockCheck> = {};
  for (const b of input.blocks) {
    if (!b.checked) continue;
    const check: BlockCheck = { clash: false, outsideHours: false, problems: [], outsideWeek: null, notes: [], clashWith: [] };
    rows[b.key] = check;
    const span = blockSpan(b, input.shortest);
    if (!span) continue;
    if ('problem' in span) {
      check.problems.push(span.problem);
      continue;
    }
    const date = b.date!;
    if (b.status === 'Done' || b.status === 'Cancelled') check.problems.push(`This task is ${b.status}. Clear its block, or set it back to Pending.`);
    if (!days.includes(date)) check.outsideWeek = `This is outside week ${Number(weekNo)}. Keep it?`;

    const mine = scheduled.find((t) => t.id === b.key)!;
    const others = scheduled.filter((t) => t.id !== b.key);
    const availability = checkAvailability(mine.start!, mine.end!, b.mode, b.key, others);
    if (availability.status === 'conflict') {
      check.clash = true;
      check.clashWith = availability.overlappingTasks.map((t) => t.title);
    }

    const hours = input.hours[isoWeekday(date) - 1];
    if (!hours) {
      check.outsideHours = true;
      check.notes.push(`${DAY_SHORT[isoWeekday(date) - 1]} is a day off.`);
    } else if (span.from < minutesOf(hours.start) || span.to > minutesOf(hours.end)) {
      check.outsideHours = true;
      check.notes.push(`Outside working hours (${hours.start} to ${hours.end}).`);
    }
    const length = span.to - span.from;
    if (b.estimate && (length < b.estimate * 0.5 || length > b.estimate * 1.5)) check.notes.push(`The block is ${length} min; the estimate is ${b.estimate} min.`);
    if (b.due && date > b.due) check.notes.push(`Ends after its Due date (${dateText(b.due)}).`);
  }

  // Each day's blocked time against its working time.
  const load: DayLoad[] = days.map((date, i) => {
    const hours = input.hours[i];
    const workingMinutes = hours ? Math.max(0, minutesOf(hours.end) - minutesOf(hours.start)) : 0;
    let blockedMinutes = 0;
    for (const b of input.blocks) {
      const span = spans.get(b.key);
      if (!span || b.date !== date || b.mode !== 'blocked' || b.status === 'Cancelled') continue;
      blockedMinutes += span.to - span.from;
    }
    const note = blockedMinutes > workingMinutes ? `Blocked for ${hm(blockedMinutes)} of ${hm(workingMinutes)} working time.` : null;
    return { date, blockedMinutes, workingMinutes, note };
  });
  return { rows, days: load };
}

export { hm as hoursText };
