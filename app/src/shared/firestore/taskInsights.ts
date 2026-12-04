// Pure, client-side derivations from a live list of a user's non-archived
// tasks — shared by the Analytics screen and
// ProjectsBottomNav's notification badge, so the places that all
// answer "what needs attention" agree with each other by construction
// rather than by convention. No stats doc: same reasoning as src/logic/
// projects/useLogic.ts's header — a household's own tasks are a small
// enough list to recompute live on every read.

import type { FirestoreTask } from './types';
import { dueBy } from '@/src/viewmodels/deadline';

export interface TaskInsight {
  id: string;
  title: string;
  emoji: string | null;
  dueDate: Date;
  projectId: string | null;
  // true once rescheduleCount > 0 and the live dueDate moved later than
  // originalDueDate — false means it moved earlier ("shortened"). Only
  // meaningful when rescheduled is true.
  rescheduled: boolean;
  extended: boolean;
}

function toInsight(task: FirestoreTask & { id: string }): TaskInsight | null {
  if (!task.dueDate) return null;
  const rescheduled = (task.rescheduleCount ?? 0) > 0;
  const extended = rescheduled && task.originalDueDate ? task.dueDate.toMillis() > task.originalDueDate.toMillis() : false;
  return {
    id: task.id,
    title: task.title,
    emoji: task.emoji ?? null,
    dueDate: task.dueDate.toDate(),
    projectId: task.projectId,
    rescheduled,
    extended,
  };
}

/** Its deadline when it has one, else its schedule's end (viewmodels/deadline.ts). */
function dueOf(t: FirestoreTask): Date | null {
  return dueBy(t, t.dueDate ? t.dueDate.toDate() : null);
}

function startOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function overdueTasks(tasks: (FirestoreTask & { id: string })[]): TaskInsight[] {
  const today = startOfDay(new Date());
  return tasks
    .filter((t) => !t.done && t.dueDate && dueOf(t)! < today)
    .map(toInsight)
    .filter((t): t is TaskInsight => t !== null)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
}

export function dueTodayTasks(tasks: (FirestoreTask & { id: string })[]): TaskInsight[] {
  const today = startOfDay(new Date());
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return tasks
    .filter((t) => !t.done && t.dueDate && dueOf(t)! >= today && dueOf(t)! < tomorrow)
    .map(toInsight)
    .filter((t): t is TaskInsight => t !== null)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
}

export function dueSoonTasks(tasks: (FirestoreTask & { id: string })[], days: number): TaskInsight[] {
  const today = startOfDay(new Date());
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const horizon = new Date(today);
  horizon.setDate(horizon.getDate() + days);
  return tasks
    .filter((t) => !t.done && t.dueDate && dueOf(t)! >= tomorrow && dueOf(t)! < horizon)
    .map(toInsight)
    .filter((t): t is TaskInsight => t !== null)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
}

export function rescheduledTasks(tasks: (FirestoreTask & { id: string })[]): TaskInsight[] {
  return tasks
    .filter((t) => !t.done && (t.rescheduleCount ?? 0) > 0 && t.dueDate)
    .map(toInsight)
    .filter((t): t is TaskInsight => t !== null)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
}

/** Weekly completion counts for the last `weeks` weeks (oldest first), keyed off completedAt. */
export function completedByWeek(tasks: (FirestoreTask & { id: string })[], weeks: number): { label: string; value: number }[] {
  const now = new Date();
  const buckets: { start: Date; end: Date; label: string; value: number }[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const end = new Date(now);
    end.setDate(end.getDate() - i * 7);
    end.setHours(23, 59, 59, 999);
    const start = new Date(end);
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    buckets.push({ start, end, label: `${start.getMonth() + 1}/${start.getDate()}`, value: 0 });
  }
  for (const task of tasks) {
    if (!task.completedAt) continue;
    const completed = task.completedAt.toDate();
    const bucket = buckets.find((b) => completed >= b.start && completed <= b.end);
    if (bucket) bucket.value += 1;
  }
  return buckets.map((b) => ({ label: b.label, value: b.value }));
}

/** Per-day count of tasks completed (by completedAt) for the last `days` days, oldest first, today last — the Projects hub's own contribution-graph-style activity heatmap (Design/task5.JPG's "See your performance" card). */
export function dailyCompletionActivity(tasks: (FirestoreTask & { id: string })[], days: number): number[] {
  const today = startOfDay(new Date());
  const counts = new Array(days).fill(0);
  for (const task of tasks) {
    if (!task.completedAt) continue;
    const completedDay = startOfDay(task.completedAt.toDate()).getTime();
    const diffDays = Math.round((today.getTime() - completedDay) / 86400000);
    const index = days - 1 - diffDays;
    if (index >= 0 && index < days) counts[index] += 1;
  }
  return counts;
}

/** Among finished (done) tasks, how many hit their original due date vs got rescheduled at least once. */
export function taskOnTimeVsRescheduled(tasks: (FirestoreTask & { id: string })[]): { onTime: number; rescheduled: number } {
  const done = tasks.filter((t) => t.done);
  const rescheduled = done.filter((t) => (t.rescheduleCount ?? 0) > 0).length;
  return { onTime: done.length - rescheduled, rescheduled };
}

