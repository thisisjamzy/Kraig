// The fields a task write changes, worked out without writing: the time
// block (as the Calendar drag and the task form set it), the status (as the
// status picker sets it) and the plain fields (as the task page's inline
// edits set them). taskWrites.ts sends these with updateDoc; a Time file
// import (src/shared/exchange/applyPlan.ts) sends the same patches in its
// batches, so a block made from a file is the same as one made by hand
// (brief 3 Dec 2026, data workflow, 2.3 and 5.4).
//
// Pure: the server time, the array append and "would Google get this task"
// are passed in, so tests run without Firestore or the calendar bridge.

import { Timestamp } from 'firebase/firestore';
import type { FirestoreTask, Priority, TaskStatus, TaskSubtask, TimeMode, TaskType } from '@/src/shared/firestore/types';

export interface PatchValues {
  /** serverTimestamp() in the app; a marker in the import's log. */
  serverTime: unknown;
  /** arrayUnion(...values) in the app; a marker in the import's log. */
  append: (...values: unknown[]) => unknown;
  /** isPushableNow in the app. */
  pushable: (task: Partial<FirestoreTask>) => boolean;
  /** The time a status log entry carries. */
  now: () => Timestamp;
}

const PENDING = 'pending' as const;
type Before = Partial<FirestoreTask> | undefined;

/**
 * A new time window for a task: start and end, optionally all day. Keeps
 * originalDueDate on the first move, counts a move later as a reschedule,
 * and marks the Google copy out of date when the task is pushed.
 */
export function timesPatch(before: Before, start: Date, end: Date, allDay: boolean, v: PatchValues, timeMode?: TimeMode): Record<string, unknown> {
  const beforeDueMs = before?.dueDate ? before.dueDate.toMillis() : null;
  const update: Record<string, unknown> = {
    startTime: Timestamp.fromDate(start),
    dueDate: Timestamp.fromDate(end),
    allDay,
    updatedAt: v.serverTime,
  };
  if (timeMode) update.timeMode = timeMode;
  if (before && v.pushable({ ...before, allDay, ...(timeMode ? { timeMode } : {}) })) update['googleSync.state'] = PENDING;
  if (!before?.originalDueDate) update.originalDueDate = Timestamp.fromDate(end);
  else if (beforeDueMs !== null && end.getTime() > beforeDueMs) update.rescheduleCount = (before?.rescheduleCount ?? 0) + 1;
  return update;
}

/** A task with no time at all (a Time file's CLEAR in Date): nothing goes to the calendar. */
export function clearTimesPatch(before: Before, v: PatchValues): Record<string, unknown> {
  const update: Record<string, unknown> = { startTime: null, dueDate: null, allDay: false, updatedAt: v.serverTime };
  if (before?.googleSync) update['googleSync.state'] = PENDING;
  return update;
}

/** Status, kept in step with `done` (status Done means done). */
export function statusPatch(before: Before, status: TaskStatus, v: PatchValues): Record<string, unknown> {
  const wasDone = Boolean(before?.done);
  const done = status === 'Done';
  const update: Record<string, unknown> = {
    status,
    done,
    cancelledAt: status === 'Cancelled' ? v.serverTime : null,
    statusLog: v.append({ at: v.now(), status }),
    updatedAt: v.serverTime,
  };
  if (done && !wasDone) update.completedAt = v.serverTime;
  else if (!done && wasDone) update.completedAt = null;
  return update;
}

/** The fields that need no bookkeeping. A project brings its area and folder along. */
export interface TaskFieldsPatch {
  title?: string;
  type?: TaskType;
  timeMode?: TimeMode;
  notes?: string;
  /** Hours the task needs (the time plan); null clears it. */
  estimateHours?: number | null;
  project?: { id: string | null; areaId: string | null; bucketId: string | null };
  priority?: Priority;
  /** The deadline, "yyyy-mm-dd"; null clears it. */
  deadline?: string | null;
  tags?: string[];
  subtasks?: TaskSubtask[];
}

export function fieldsPatch(before: Before, patch: TaskFieldsPatch, v: PatchValues): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  if (patch.title !== undefined) fields.title = patch.title;
  if (patch.type !== undefined) fields.type = patch.type;
  if (patch.timeMode !== undefined) fields.timeMode = patch.timeMode;
  if (patch.notes !== undefined) fields.notes = patch.notes;
  if (patch.estimateHours !== undefined) fields.estimateHours = patch.estimateHours;
  if (patch.priority !== undefined) fields.priority = patch.priority;
  if (patch.deadline !== undefined) fields.deadline = patch.deadline;
  if (patch.tags !== undefined) fields.tags = patch.tags;
  if (patch.subtasks !== undefined) fields.subtasks = patch.subtasks;
  if (patch.project) {
    fields.projectId = patch.project.id;
    fields.areaId = patch.project.id ? patch.project.areaId : null;
    fields.bucketId = patch.project.id ? patch.project.bucketId : null;
  }
  const update: Record<string, unknown> = { ...fields, updatedAt: v.serverTime };
  if (before && (fields.title !== undefined || fields.timeMode !== undefined) && v.pushable({ ...before, ...(fields as Partial<FirestoreTask>) })) update['googleSync.state'] = PENDING;
  return update;
}

/**
 * The same changes on one date of a series: written into the series'
 * exceptions map ("exceptions.2026-12-08.startTime"), never onto the
 * series itself. A date keeps its series' project.
 */
export function occurrencePatch(key: string, fields: Record<string, unknown>, seriesFields: Record<string, unknown>, v: PatchValues): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(fields)) out[`exceptions.${key}.${field}`] = value;
  return { ...out, ...seriesFields, updatedAt: v.serverTime };
}
