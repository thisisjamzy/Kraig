// Working hours for one exported week (brief 3 Dec 2026, data workflow, 2.1
// and 6.1): prefilled from Insights settings, editable for one export, and
// written to the About sheet as "Mon to Fri 08:00 to 18:00, Sat 09:00 to
// 13:00, Sun off". The import reads it back from there (phase 3).
//
// Pure: no Firestore.

import { minutesOf, timeOf } from './dateTime';

/** One day's window, "HH:mm" to "HH:mm"; null = not working. */
export type DayHours = { start: string; end: string } | null;
/** Monday first, seven days. */
export type WeekHours = DayHours[];

export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * From Insights settings: workStart and workEnd on working days. With
 * weekdayHours (the time plan's saved hours per weekday) a day with 0 hours
 * is off and a shorter day ends earlier; without it, Monday to Friday.
 */
export function hoursFromSettings(s: { workStart?: string; workEnd?: string; weekdayHours?: number[] | null }): WeekHours {
  const start = s.workStart || '08:00';
  const end = s.workEnd || '18:00';
  const span = Math.max(0, minutesOf(end) - minutesOf(start));
  return DAY_SHORT.map((_, i) => {
    const hours = s.weekdayHours?.[i];
    if (hours === undefined || hours === null) return i < 5 ? { start, end } : null;
    if (hours <= 0) return null;
    const minutes = Math.min(span || hours * 60, Math.round(hours * 60));
    return { start, end: timeOf(Math.min(minutesOf(start) + minutes, 23 * 60 + 59)) };
  });
}

const same = (a: DayHours, b: DayHours) => (a === null ? b === null : b !== null && a.start === b.start && a.end === b.end);

/** "Mon to Fri 08:00 to 18:00, Sat 09:00 to 13:00, Sun off". */
export function formatWeekHours(week: WeekHours): string {
  const parts: string[] = [];
  let i = 0;
  while (i < 7) {
    let j = i;
    while (j + 1 < 7 && same(week[j + 1], week[i])) j++;
    const days = i === j ? DAY_SHORT[i] : `${DAY_SHORT[i]} to ${DAY_SHORT[j]}`;
    const h = week[i];
    parts.push(h ? `${days} ${h.start} to ${h.end}` : `${days} off`);
    i = j + 1;
  }
  return parts.join(', ');
}

/** The About sheet's text back to hours; null when it cannot be read. */
export function parseWeekHours(text: string): WeekHours | null {
  const out: (DayHours | undefined)[] = Array(7).fill(undefined);
  for (const raw of text.split(/[,;\n]/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^([a-z]{3})(?:\s*(?:to|-)\s*([a-z]{3}))?\s+(?:(off)|(\d{1,2}:\d{2})\s*(?:to|-)\s*(\d{1,2}:\d{2}))$/i.exec(part);
    if (!m) return null;
    const from = DAY_SHORT.findIndex((d) => d.toLowerCase() === m[1].toLowerCase());
    const to = m[2] ? DAY_SHORT.findIndex((d) => d.toLowerCase() === m[2].toLowerCase()) : from;
    if (from < 0 || to < from) return null;
    let hours: DayHours = null;
    if (!m[3]) {
      const start = timeOf(minutesOf(m[4]));
      const end = timeOf(minutesOf(m[5]));
      if (minutesOf(end) <= minutesOf(start)) return null;
      hours = { start, end };
    }
    for (let d = from; d <= to; d++) out[d] = hours;
  }
  return out.every((d) => d !== undefined) ? (out as WeekHours) : null;
}

/** A local span in minutes from midnight. */
export interface Span {
  from: number;
  to: number;
}

/** The gaps in a working window after busy spans, no shorter than `shortest` minutes. */
export function freeGaps(window: DayHours, busy: Span[], shortest: number): Span[] {
  if (!window) return [];
  const start = minutesOf(window.start);
  const end = minutesOf(window.end);
  const sorted = busy
    .map((b) => ({ from: Math.max(b.from, start), to: Math.min(b.to, end) }))
    .filter((b) => b.to > b.from)
    .sort((a, b) => a.from - b.from);
  const gaps: Span[] = [];
  let at = start;
  for (const b of sorted) {
    if (b.from > at) gaps.push({ from: at, to: b.from });
    at = Math.max(at, b.to);
  }
  if (end > at) gaps.push({ from: at, to: end });
  return gaps.filter((g) => g.to - g.from >= shortest);
}
