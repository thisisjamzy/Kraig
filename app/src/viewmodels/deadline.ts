// A task's deadline (brief 3 Dec 2026, data workflow; owner decision):
// `deadline` ("YYYY-MM-DD", local) is when the task must be done by, kept
// apart from its schedule (startTime and dueDate, the time block). Overdue
// and due-soon checks read the deadline first and fall back to the
// schedule's end, so tasks without one behave exactly as before.
//
// A copy of a repeating task has no deadline of its own: it is due on its
// own date, so a series' deadline is never copied to its dates.
//
// Pure: no Firestore.

/** End of the deadline day (23:59:59.999 local), or null. */
export function deadlineEnd(task: { deadline?: string | null; seriesId?: string | null }): Date | null {
  if (task.seriesId || !task.deadline) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(task.deadline);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999);
}

/** When a task becomes late: its deadline, else `fallback` (the schedule's end). */
export function dueBy(task: { deadline?: string | null; seriesId?: string | null }, fallback: Date | null): Date | null {
  return deadlineEnd(task) ?? fallback;
}
