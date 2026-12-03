// Plan your week (brief 3 Dec 2026, data workflow, 6.1): which step the
// flow is on, week labels, and when Today suggests it. Pure.

import type { FirestoreExportSnapshot } from '@/src/shared/firestore/types';
import { addDaysTo, isoWeekOf, weekDates } from '@/src/shared/exchange/dateTime';
import { defaultWeek } from '@/src/shared/exchange/timeExport';

export type PlanWeekStep = 'export' | 'prompt' | 'import';

export interface WeekOption {
  week: string;
  label: string;
}

/** The latest Time export still in progress (not dismissed). */
export function latestTimeExport(rows: FirestoreExportSnapshot[]): FirestoreExportSnapshot | null {
  return rows.find((r) => r.mode === 'time') ?? null;
}

export function stepOf(latest: FirestoreExportSnapshot | null): PlanWeekStep {
  if (!latest || latest.stage === 'dismissed' || latest.stage === 'imported') return 'export';
  return latest.stage === 'promptCopied' ? 'import' : 'prompt';
}

/** "Next week, 7 to 13 Dec". */
export function weekLabel(week: string, today: string): string {
  const days = weekDates(week);
  if (!days.length) return week;
  const fmt = (d: string, withMonth: boolean) => {
    const [, m, day] = d.split('-').map(Number);
    const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
    return withMonth ? `${day} ${month}` : String(day);
  };
  const sameMonth = days[0].slice(0, 7) === days[6].slice(0, 7);
  const range = `${fmt(days[0], !sameMonth)} to ${fmt(days[6], true)}`;
  const thisWeek = isoWeekOf(today);
  const name = week === thisWeek ? 'This week' : week === isoWeekOf(addDaysTo(today, 7)) ? 'Next week' : week === isoWeekOf(addDaysTo(today, 14)) ? 'The week after' : week;
  return `${name}, ${range}`;
}

/** A Time export waiting for its file to come back. */
export function inProgress(latest: FirestoreExportSnapshot | null): boolean {
  return Boolean(latest && (latest.stage === 'exported' || latest.stage === 'promptCopied'));
}

/**
 * What Today shows (brief 6.1; owner, 3 Dec 2026): "Import your plan" from
 * the export until the import is done, any day; otherwise "Plan next week"
 * from Friday to Sunday, until next week is exported.
 */
export function todayPlanPrompt(today: string, latest: FirestoreExportSnapshot | null): 'import' | 'plan' | null {
  if (inProgress(latest)) return 'import';
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  if (weekday !== 5 && weekday !== 6 && weekday !== 0) return null;
  const nextWeek = defaultWeek(today);
  return latest?.week === nextWeek && latest.stage === 'imported' ? null : 'plan';
}

/** Why an export did not go ahead (shared/refs/claims settleClaims). */
export function blockedText(reason: 'offline' | 'refused', pending: number): string {
  const records = `${pending} ${pending === 1 ? 'record' : 'records'}`;
  return reason === 'offline'
    ? `${records} made on this device ${pending === 1 ? 'has' : 'have'} not reached Dreda yet, so ${pending === 1 ? 'its ID is' : 'their IDs are'} not confirmed. Nothing was exported. Connect to the internet and try again.`
    : `Dreda could not confirm the IDs of ${records} made on this device. Nothing was exported. Try again; if it keeps happening, sign out and back in.`;
}
