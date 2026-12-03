// Performs the writes recurringPlan.ts plans for a recurring task's save
// or delete.

import { getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { assignNewRef } from '@/src/shared/refs/registry';
import { archiveTask, createTask, replaceOccurrence, updateTask } from '@/src/shared/firestore/taskWrites';
import { taskRef } from '@/src/shared/firestore/refs';
import type { SeriesWrite } from './recurringPlan';

export async function runWrites(uid: string, writes: SeriesWrite[]): Promise<void> {
  // "This and following": the series that carries on keeps the series' ref
  // (an exported file's Recurring row still means it); the part that ended
  // gets a new ref.
  let ended: { taskId: string; ref: string } | null = null;
  for (const write of writes) {
    switch (write.kind) {
      case 'exception':
        await replaceOccurrence(uid, write.seriesId, write.key, write.exception);
        break;
      case 'update':
        await updateTask(uid, write.taskId, write.input);
        break;
      case 'endSeries': {
        const ref = (await getDoc(taskRef(uid, write.taskId))).data()?.ref;
        if (ref) ended = { taskId: write.taskId, ref };
        await updateDoc(taskRef(uid, write.taskId), {
          rrule: write.rrule,
          exceptions: write.exceptions,
          updatedAt: serverTimestamp(),
        });
        break;
      }
      case 'create': {
        const { done, rrule, ...rest } = write.form;
        const takeOver = rrule && ended ? ended.ref : null;
        const id = await createTask(uid, {
          ...rest,
          timeMode: rest.timeMode,
          createdBy: uid,
          rrule,
          exceptions: write.exceptions,
          ref: takeOver,
        });
        if (takeOver && ended) {
          await assignNewRef(uid, 'recurring', taskRef(uid, ended.taskId));
          ended = null;
        }
        // A one-off task split off already done keeps that.
        if (done && !rrule) await updateDoc(taskRef(uid, id), { done: true, status: 'Done', completedAt: serverTimestamp() });
        break;
      }
      case 'archive':
        await archiveTask(uid, write.taskId);
        break;
    }
  }
}
