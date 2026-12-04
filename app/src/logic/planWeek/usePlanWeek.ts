'use client';

// Plan your week (brief 3 Dec 2026, data workflow, 6.1), steps 1 to 3:
//   1. Export: the week (next week by default), what to include, the areas
//      and this export's working hours; then the Time workbook downloads.
//   2. Copy the prompt for the AI chat.
//   3. Wait for the file to come back (the import step is phase 3).
// Where the user left it is the latest Time export's `stage`, in
// users/{uid}/exports, so it carries across days and devices.
//
// Before the file is built every exported record without a ref gets one
// (shared/refs/registry ensureRefs), so every row has an ID.

import { useCallback, useMemo, useState } from 'react';
import { doc, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, type DocumentReference } from 'firebase/firestore';
import { useFirestoreCollection, useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { areasRef, exportRef, exportsRef, insightsSettingsRef, projectRef, projectsRef, sectionRef, sectionsRef, areaRef, taskRef, weekPrioritiesRef, weekPriorityRef } from '@/src/shared/firestore/refs';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useAllTasks } from '@/src/shared/hooks/useAllTasks';
import { useCalendarEvents } from '@/src/shared/hooks/useCalendarEvents';
import { useTimeZone } from '@/src/shared/hooks/useAccountability';
import { useSettings } from '@/src/shared/firestore/queries';
import { ensureRefs, settleRefClaims } from '@/src/shared/refs/registry';
import type { RefKind } from '@/src/shared/refs/format';
import { isRecurring } from '@/src/shared/tasks/recurringTasks';
import type {
  FirestoreArea,
  FirestoreExportSnapshot,
  FirestoreInsightsSettings,
  FirestoreProject,
  FirestoreSection,
  FirestoreTask,
  FirestoreWeekPriority,
} from '@/src/shared/firestore/types';
import { addDaysTo, isoWeekOf, localInstant, localParts, longDateText, weekDates, weekMonday } from '@/src/shared/exchange/dateTime';
import { formatWeekHours, hoursFromSettings, type WeekHours } from '@/src/shared/exchange/workingHours';
import { saveExportSnapshot } from '@/src/shared/exchange/snapshotWrite';
import { deliverWorkbook, startCopy, type ExportFormat } from '@/src/shared/exchange/exportWorkbook';
import { exportToast } from '@/src/shared/exchange/workbookText';
import { buildTimeExport, defaultWeek, INCLUDE_ALL, SHORTEST_BLOCK, type TimeInclude } from '@/src/shared/exchange/timeExport';
import { TIME_SCHEMA, timePrompt } from '@/src/shared/exchange/schema/time';
import { showToast } from '@/src/widgets/Toast/Toast';
import { blockedText, inProgress, latestTimeExport, stepOf, weekLabel, type WeekOption } from '@/src/viewmodels/planWeek';

export { todayPlanPrompt } from '@/src/viewmodels/planWeek';

export function useLatestTimeExport() {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const q = useMemo(() => (uid ? query(exportsRef(uid), orderBy('createdAt', 'desc'), limit(5)) : null), [uid]);
  const exports = useFirestoreCollection<FirestoreExportSnapshot>(q);
  return { latest: latestTimeExport(exports.data), loading: exports.loading, uid };
}

export function usePlanWeek() {
  const { latest, loading: exportsLoading, uid } = useLatestTimeExport();
  const timeZone = useTimeZone();
  const { data: settings } = useSettings();
  const now = useMemo(() => new Date(), []);
  const today = localParts(now, timeZone).date;

  const areasQ = useMemo(() => (uid ? query(areasRef(uid)) : null), [uid]);
  const foldersQ = useMemo(() => (uid ? query(sectionsRef(uid)) : null), [uid]);
  const projectsQ = useMemo(() => (uid ? query(projectsRef(uid)) : null), [uid]);
  const prioritiesQ = useMemo(() => (uid ? query(weekPrioritiesRef(uid)) : null), [uid]);
  const areas = useFirestoreCollection<FirestoreArea>(areasQ);
  const folders = useFirestoreCollection<FirestoreSection>(foldersQ);
  const projects = useFirestoreCollection<FirestoreProject>(projectsQ);
  const priorities = useFirestoreCollection<FirestoreWeekPriority>(prioritiesQ);
  const tasks = useAllTasks();
  const insightsDoc = useMemo(() => (uid ? insightsSettingsRef(uid) : null), [uid]);
  const insights = useFirestoreDoc<FirestoreInsightsSettings>(insightsDoc);

  const weeks: WeekOption[] = useMemo(
    () => [0, 7, 14].map((d) => isoWeekOf(addDaysTo(today, d))).map((week) => ({ week, label: weekLabel(week, today) })),
    [today]
  );

  // The form, for this export only.
  const [week, setWeek] = useState<string | null>(null);
  const [include, setInclude] = useState<TimeInclude>(INCLUDE_ALL);
  const [areaIds, setAreaIds] = useState<string[] | null>(null);
  const [hoursEdit, setHours] = useState<WeekHours | null>(null);
  const [busy, setBusy] = useState(false);
  /** Why the last export stopped before building the file (unconfirmed IDs). */
  const [blocked, setBlocked] = useState<string | null>(null);

  const chosenWeek = week ?? defaultWeek(today);
  const currency = settings?.defaultCurrency ?? 'XAF';
  const latestStage = latest?.stage;
  const hours = useMemo(() => hoursEdit ?? hoursFromSettings(insights.data ?? {}), [hoursEdit, insights.data]);

  // Calendar events in the chosen week (a day either side for long events).
  const monday = weekMonday(chosenWeek) ?? today;
  const fromMs = localInstant(addDaysTo(monday, -1), '00:00', timeZone).getTime();
  const toMs = localInstant(addDaysTo(monday, 8), '00:00', timeZone).getTime();
  const events = useCalendarEvents(fromMs, toMs);

  const loading = exportsLoading || areas.loading || folders.loading || projects.loading || tasks.loading || insights.loading;
  // Today's "Import your plan" opens step 3 (/projects/plan?step=import).
  const [askedForImport] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('step') === 'import');
  const step = askedForImport && inProgress(latest) ? 'import' : stepOf(latest);
  const liveAreas = useMemo(() => areas.data.filter((a) => !a.archived), [areas.data]);

  const toggleInclude = useCallback((key: keyof TimeInclude) => setInclude((i) => ({ ...i, [key]: !i[key] })), []);
  const toggleArea = useCallback(
    (id: string) =>
      setAreaIds((cur) => {
        const all = liveAreas.map((a) => a.id);
        const set = new Set(cur ?? all);
        if (set.has(id)) set.delete(id);
        else set.add(id);
        return set.size === all.length ? null : [...set];
      }),
    [liveAreas]
  );

  const exportWeek = useCallback(async (format: ExportFormat = 'xlsx') => {
    if (!uid || busy) return;
    // Copy for AI: the copy starts inside the click.
    const copy = format === 'copy' ? startCopy() : undefined;
    if (areaIds !== null && areaIds.length === 0) {
      showToast('Choose at least one area.');
      return;
    }
    setBusy(true);
    setBlocked(null);
    try {
      // 0. IDs made on this device must be confirmed by the server first,
      // or the file could carry an ID that turns out to be taken.
      const settled = await settleRefClaims(uid);
      if (!settled.ok) {
        setBlocked(blockedText(settled.reason, settled.pending));
        return;
      }
      // 1. Every record without an ID gets one.
      const missing: { kind: RefKind; docRef: DocumentReference }[] = [];
      for (const a of areas.data) if (!a.ref && !a.archived) missing.push({ kind: 'area', docRef: areaRef(uid, a.id) });
      for (const f of folders.data) if (!f.ref && !f.archived) missing.push({ kind: 'folder', docRef: sectionRef(uid, f.id) });
      for (const p of projects.data) if (!p.ref && p.status !== 'Archived') missing.push({ kind: 'project', docRef: projectRef(uid, p.id) });
      for (const t of tasks.data) if (!t.ref) missing.push({ kind: isRecurring(t) ? 'recurring' : 'task', docRef: taskRef(uid, t.id) });
      for (const p of priorities.data) if (!p.ref) missing.push({ kind: 'weekPriority', docRef: weekPriorityRef(uid, p.id) });
      const written = missing.length ? await ensureRefs(uid, missing) : new Map<string, string>();
      const withRef = <T extends { id: string; ref?: string | null }>(rows: T[], path: (id: string) => DocumentReference): T[] =>
        rows.map((r) => (r.ref ? r : { ...r, ref: written.get(path(r.id).path) ?? null }));

      // 2. Build the file and its snapshot.
      const exportDoc = doc(exportsRef(uid));
      const built = buildTimeExport({
        week: chosenWeek,
        timeZone,
        currency,
        exportId: exportDoc.id,
        now: new Date(),
        hours,
        include,
        areaIds,
        areas: withRef(areas.data, (id) => areaRef(uid, id)),
        folders: withRef(folders.data, (id) => sectionRef(uid, id)),
        projects: withRef(projects.data, (id) => projectRef(uid, id)),
        tasks: withRef<FirestoreTask>(tasks.data, (id) => taskRef(uid, id)),
        events: events.data,
        priorities: withRef(priorities.data, (id) => weekPriorityRef(uid, id)),
      });

      // 3. The snapshot first: the import compares the file against it.
      await saveExportSnapshot(uid, exportDoc.id, {
        mode: 'time',
        schema: TIME_SCHEMA,
        week: chosenWeek,
        range: null,
        timeZone,
        weekHours: formatWeekHours(hours),
        counts: built.counts,
        stage: 'exported',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }, built.snapshot);

      // 4. The file (exceljs loads now, not before).
      const tasksCount = built.counts.Tasks ?? 0;
      const ok = await deliverWorkbook(built.workbook, format, copy);
      showToast(exportToast(format, ok, built.workbook, `${tasksCount} ${tasksCount === 1 ? 'task' : 'tasks'}`));
    } catch (err) {
      copy?.cancel();
      console.error('[PlanWeek] export failed', err);
      showToast('The export did not finish. Nothing was changed; try again.');
    } finally {
      setBusy(false);
    }
  }, [uid, busy, areaIds, areas.data, folders.data, projects.data, tasks.data, priorities.data, chosenWeek, timeZone, currency, hours, include, events.data]);

  const setStage = useCallback(
    async (stage: NonNullable<FirestoreExportSnapshot['stage']>) => {
      if (!uid || !latest) return;
      await updateDoc(exportRef(uid, latest.id), { stage, updatedAt: serverTimestamp() });
    },
    [uid, latest]
  );

  /** The prompt for the exported week, from the values the file carries. */
  const prompt = useMemo(() => {
    if (!latest?.week) return '';
    const days = weekDates(latest.week);
    return timePrompt({
      week: latest.week,
      weekStart: longDateText(days[0]),
      weekEnd: longDateText(days[6]),
      timeZone: latest.timeZone,
      workingHours: latest.weekHours ?? '',
      shortestBlock: SHORTEST_BLOCK,
    });
  }, [latest]);

  const copyPrompt = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      showToast('Prompt copied. Paste it into your AI chat with the file.');
      if (latestStage === 'exported') await setStage('promptCopied');
    } catch {
      showToast('Could not copy. Select the prompt and copy it yourself.');
    }
  }, [prompt, latestStage, setStage]);

  return {
    loading,
    step,
    latest,
    exportedWeekLabel: latest?.week ? weekLabel(latest.week, today) : '',
    weeks,
    form: { week: chosenWeek, include, areaIds, hours, areas: liveAreas },
    busy,
    blocked,
    prompt,
    actions: {
      setWeek,
      toggleInclude,
      toggleArea,
      setHours,
      resetHours: () => setHours(null),
      exportWeek,
      copyPrompt,
      /** Back to step 2 from the waiting step. */
      showPrompt: () => setStage('exported'),
      startAgain: () => setStage('dismissed'),
    },
  };
}

export type PlanWeekLogic = ReturnType<typeof usePlanWeek>;
