// Dates and times in the Time and Money workbooks (brief 3 Dec 2026, data
// workflow, section 2.4). The plan depends on these being read the same way
// every time:
//   - In the file: dates as text dd/mm/yyyy, times as text HH:mm (24-hour)
//     in the About sheet's time zone, weeks as 2026-W50 (Monday to Sunday).
//   - Read back: everything the 23 November reader accepts (Excel serials,
//     5 Dec 2026, 05/12/2026, ISO, French months), times as 14:30, 1430,
//     2:30 pm, 9h30, and a date and time in one cell. Day first.
//   - No Date object between the file and the write: dates are
//     "yyyy-mm-dd" strings and times "HH:mm"; an instant is built once, by
//     localInstant(), in the file's time zone.
//
// Pure: no Firestore.

import { excelSerial, parseDateCell, parseTime, zonedInstant } from '@/src/shared/import/taskList';

export const DEFAULT_TIME_ZONE = 'Africa/Douala';

const pad = (n: number) => String(n).padStart(2, '0');

// ---------------------------------------------------------------------------
// Reading cells

export type DateRead = { ok: true; date: string | null; time: string | null } | { ok: false; reason: string };
export type TimeRead = { ok: true; time: string | null } | { ok: false; reason: string };

const minutesText = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** "1430" (four digits, no separator) as 14:30; the 23 Nov reader takes the rest. */
function compactTime(text: string): number | null {
  const m = /^([01]\d|2[0-3])([0-5]\d)$/.exec(text.trim());
  return m ? +m[1] * 60 + +m[2] : null;
}

/**
 * A date cell, day first. A time written in the same cell (05/12/2026 14:00,
 * or an Excel serial with a fraction) comes back in `time`. Blank is
 * { date: null }. `today` decides the year of a date written without one.
 */
export function readDate(value: unknown, today: { y: number; m: number; d: number }): DateRead {
  const cell = parseDateCell(value, 'dmy', today);
  if (cell.invalid) return { ok: false, reason: 'This date could not be read. Write it as dd/mm/yyyy.' };
  return { ok: true, date: cell.date, time: cell.minutes === null ? null : minutesText(cell.minutes) };
}

/** A time cell: 14:30, 1430, 2:30 pm, 9h30, or a fraction of a day. Blank is { time: null }. */
export function readTime(value: unknown): TimeRead {
  if (typeof value === 'string') {
    const compact = compactTime(value);
    if (compact !== null) return { ok: true, time: minutesText(compact) };
  }
  if (typeof value === 'number' && value >= 1) {
    // A serial with a time fraction in a time column: keep the time.
    const s = excelSerial(value);
    if (s.minutes !== null) return { ok: true, time: minutesText(s.minutes) };
  }
  const t = parseTime(value);
  if (t.invalid) return { ok: false, reason: 'This time could not be read. Write it as HH:mm, for example 14:30.' };
  return { ok: true, time: t.minutes === null ? null : minutesText(t.minutes) };
}

export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function timeOf(minutes: number): string {
  return minutesText(minutes);
}

// ---------------------------------------------------------------------------
// Instants

/** The instant of a local date and time in a time zone. The one place an instant is made from file values. */
export function localInstant(date: string, time: string, timeZone: string = DEFAULT_TIME_ZONE): Date {
  return zonedInstant(date, minutesOf(time), timeZone);
}

const partsFormat = new Map<string, Intl.DateTimeFormat>();

/** An instant's local date ("yyyy-mm-dd") and time ("HH:mm") in a time zone. */
export function localParts(at: Date, timeZone: string = DEFAULT_TIME_ZONE): { date: string; time: string } {
  let f = partsFormat.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    partsFormat.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${pad(+p.hour % 24)}:${p.minute}` };
}

// ---------------------------------------------------------------------------
// Writing cells

/** "2026-12-09" → "09/12/2026". */
export function dateText(date: string | null | undefined): string {
  if (!date) return '';
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

/** "Monday 08/12/2026". */
export function longDateText(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const name = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${name} ${dateText(date)}`;
}

/** An instant as "dd/mm/yyyy HH:mm" in a time zone. */
export function dateTimeText(at: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  const p = localParts(at, timeZone);
  return `${dateText(p.date)} ${p.time}`;
}

// ---------------------------------------------------------------------------
// Days and weeks (calendar arithmetic on "yyyy-mm-dd", no time zone)

function toUtc(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function fromUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDaysTo(date: string, days: number): string {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtc(d);
}

/** 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  return toUtc(date).getUTCDay() || 7;
}

/** "2026-W50": the ISO week (Monday to Sunday) a date is in. */
export function isoWeekOf(date: string): string {
  const d = toUtc(date);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${pad(week)}`;
}

/** The Monday of an ISO week ("2026-W50" → "2026-12-07"). Null when unreadable. */
export function weekMonday(week: string): string | null {
  const m = /^(\d{4})-?W(\d{1,2})$/i.exec(week.trim());
  if (!m) return null;
  const y = +m[1];
  const w = +m[2];
  if (w < 1 || w > 53) return null;
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (w - 1) * 7);
  const out = fromUtc(monday);
  return isoWeekOf(out) === `${y}-W${pad(w)}` ? out : null;
}

/** The seven dates of an ISO week, Monday first. */
export function weekDates(week: string): string[] {
  const monday = weekMonday(week);
  if (!monday) return [];
  return Array.from({ length: 7 }, (_, i) => addDaysTo(monday, i));
}
