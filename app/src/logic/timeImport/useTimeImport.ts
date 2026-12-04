'use client';

// Importing a returned Time file (brief 3 Dec 2026, data workflow, 4 to 6):
// Plan your week's step 4. The decisions are pure (shared/exchange:
// readWorkbook, timeImport, blockChecks, applyPlan); this hook reads the
// file and what is in Dreda, holds the person's choices, and drives the 24
// November runner with Firestore.
//
// Steps: review (Week tab first, then a tab per sheet) > ready (every
// count) > applying > finished (Open the week, Download report, Undo).

import { useCallback, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { arrayUnion, collection, doc, getDoc, getDocs, limit, query, serverTimestamp, updateDoc, where, writeBatch } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { useFirestoreCollection, useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { areasRef, exportRef, insightsSettingsRef, projectsRef, sectionsRef, weekPrioritiesRef } from '@/src/shared/firestore/refs';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useAllTasks } from '@/src/shared/hooks/useAllTasks';
import { useCalendarEvents } from '@/src/shared/hooks/useCalendarEvents';
import { useTimeZone } from '@/src/shared/hooks/useAccountability';
import { newTaskDoc } from '@/src/shared/firestore/taskWrites';
import { isPushableNow } from '@/src/shared/calendarSync/pending';
import { runCalendarSync } from '@/src/shared/calendarSync/runner';
import { planRefs } from '@/src/shared/refs/registry';
import { parseRef } from '@/src/shared/refs/format';
import { PROJECT_COLORS } from '@/src/viewmodels/projects';
import type { FirestoreArea, FirestoreInsightsSettings, FirestoreProject, FirestoreSection, FirestoreWeekPriority } from '@/src/shared/firestore/types';
import { addDaysTo, localInstant, weekMonday } from '@/src/shared/exchange/dateTime';
import { hoursFromSettings } from '@/src/shared/exchange/workingHours';
import { readTimeWorkbook, type FileRead } from '@/src/shared/exchange/readWorkbook';
import { choiceProblem, columnQuestions, rememberable, startingChoices, type ColumnChoices, type ColumnQuestion } from '@/src/shared/exchange/columnMapping';
import { NO_CHOICES, planTimeImport, type ReviewChoices, type ReviewRow, type TimeLive, type TimeReview } from '@/src/shared/exchange/timeImport';
import { buildApplyPlan, NO_APPLY_CHOICES, undoTimeImport, type ApplyChoices, type ApplySummary, type UndoReport } from '@/src/shared/exchange/applyPlan';
import { runImport, tally } from '@/src/shared/import/importRunner';
import { statusOp, type ImportPlan, type PlanItem, type WriteOp } from '@/src/shared/import/importLog';
import { markerValues, resolveMarkers } from '@/src/shared/import/writeMarkers';
import { useLatestTimeExport } from '@/src/logic/planWeek/usePlanWeek';
import { useExportSheets } from '@/src/shared/exchange/snapshotWrite';

export type TimeImportStep = 'upload' | 'columns' | 'review' | 'ready' | 'applying' | 'finished';

/** Column choices kept for next time, by sheet and normalised header (as the 24 Nov import does). */
const COLUMNS_KEY = 'dreda.timeImport.columns';

export interface TimeRunView {
  status: 'idle' | 'running' | 'stopping' | 'stopped' | 'completed' | 'rolling_back' | 'rolled_back' | 'failed';
  items: PlanItem[];
  current: string[];
  undo: UndoReport | null;
  undoing: { done: number; total: number } | null;
}

const IDLE: TimeRunView = { status: 'idle', items: [], current: [], undo: null, undoing: null };

export function useTimeImport() {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const timeZone = useTimeZone();
  const { latest } = useLatestTimeExport();
  const areas = useFirestoreCollection<FirestoreArea>(useMemo(() => (uid ? query(areasRef(uid)) : null), [uid]));
  const folders = useFirestoreCollection<FirestoreSection>(useMemo(() => (uid ? query(sectionsRef(uid)) : null), [uid]));
  const projects = useFirestoreCollection<FirestoreProject>(useMemo(() => (uid ? query(projectsRef(uid)) : null), [uid]));
  const priorities = useFirestoreCollection<FirestoreWeekPriority>(useMemo(() => (uid ? query(weekPrioritiesRef(uid)) : null), [uid]));
  const tasks = useAllTasks();
  const insights = useFirestoreDoc<FirestoreInsightsSettings>(useMemo(() => (uid ? insightsSettingsRef(uid) : null), [uid]));

  const [step, setStep] = useState<TimeImportStep>('upload');
  const [fileName, setFileName] = useState<string | null>(null);
  const [file, setFile] = useState<Extract<FileRead, { ok: true }> | null>(null);
  const [raw, setRaw] = useState<XLSX.WorkBook | null>(null);
  const [matrices, setMatrices] = useState<Record<string, unknown[][]> | null>(null);
  const [questions, setQuestions] = useState<ColumnQuestion[]>([]);
  const [columns, setColumns] = useState<ColumnChoices>({});
  const [retired, setRetired] = useState<Record<string, Date | null>>({});
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<ReviewChoices>(NO_CHOICES);
  const [applyChoices, setApplyChoices] = useState<ApplyChoices>(NO_APPLY_CHOICES);
  const [run, setRun] = useState<TimeRunView>(IDLE);
  const runPlan = useRef<ImportPlan | null>(null);
  const stopRef = useRef(false);
  const now = useMemo(() => new Date(), []);

  // The file's week decides which calendar events load.
  const week = (file?.about.Week && /^\d{4}-W\d{2}$/.test(file.about.Week) ? file.about.Week : null) ?? latest?.week ?? null;
  const monday = week ? weekMonday(week) : null;
  const events = useCalendarEvents(
    monday ? localInstant(addDaysTo(monday, -1), '00:00', timeZone).getTime() : 0,
    monday ? localInstant(addDaysTo(monday, 8), '00:00', timeZone).getTime() : 0
  );

  const live: TimeLive = useMemo(
    () => ({ areas: areas.data, folders: folders.data, projects: projects.data, tasks: tasks.data, priorities: priorities.data, events: events.data ?? [], retired }),
    [areas.data, folders.data, projects.data, tasks.data, priorities.data, events.data, retired]
  );
  // A long export keeps its rows in pages (snapshotStore.ts).
  const latestSheets = useExportSheets(uid, latest);
  const loading = areas.loading || folders.loading || projects.loading || tasks.loading || priorities.loading || insights.loading || latestSheets.loading;

  const review: TimeReview | null = useMemo(() => {
    if (!file || loading) return null;
    return planTimeImport(
      { file, live, snapshot: latest && latestSheets.sheets && latest.week === (file.about.Week || latest.week) ? { ...latest, sheets: latestSheets.sheets as typeof latest.sheets } : null, timeZone, hours: hoursFromSettings(insights.data ?? {}), now, exportedWeek: latest?.week ?? null },
      choices
    );
  }, [file, live, latest, latestSheets.sheets, timeZone, insights.data, now, choices, loading]);

  // ---- Upload ----

  /** Opens the review of a file read with its column choices. */
  const openReview = useCallback(
    async (read: Extract<FileRead, { ok: true }>) => {
      // IDs that are not among the records: ask the registry when each was deleted.
      const known = new Set([...areas.data, ...folders.data, ...projects.data, ...tasks.data, ...priorities.data].map((x) => x.ref).filter(Boolean) as string[]);
      const asked = new Set<string>();
      for (const s of read.sheets) for (const r of s.rows) {
        const p = parseRef(r.cells.id);
        if (p.ok && !known.has(p.ref)) asked.add(p.ref);
      }
      const found: Record<string, Date | null> = {};
      if (uid) {
        const db = getFirebaseFirestore();
        await Promise.all(
          [...asked].slice(0, 200).map(async (ref) => {
            const snap = await getDoc(doc(db, 'users', uid, 'refs', ref)).catch(() => null);
            const at = snap?.exists() ? (snap.data().deletedAt as { toDate?: () => Date } | null) : null;
            found[ref] = at?.toDate ? at.toDate() : null;
          })
        );
      }
      setRetired(found);
      setFile(read);
      setChoices(NO_CHOICES);
      setApplyChoices(NO_APPLY_CHOICES);
      setRun(IDLE);
      setStep('review');
    },
    [uid, areas.data, folders.data, projects.data, tasks.data, priorities.data]
  );

  const handleFile = useCallback(
    async (f: File) => {
      setError(null);
      try {
        const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array', cellDates: false, raw: true });
        const sheets: Record<string, unknown[][]> = {};
        for (const name of wb.SheetNames) sheets[name] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' });
        const read = readTimeWorkbook(sheets);
        if (!read.ok) return setError(read.reason);
        setRaw(wb);
        setMatrices(sheets);
        setFileName(f.name);
        // Headers that match no column: the columns step first, with likely matches chosen.
        const asked = columnQuestions(read, sheets, readRememberedColumns());
        setQuestions(asked);
        if (asked.length) {
          setColumns(startingChoices(asked));
          setStep('columns');
          return;
        }
        setColumns({});
        await openReview(read);
      } catch {
        setError('That file could not be read. Use the .xlsx your AI returned.');
      }
    },
    [openReview]
  );

  const chooseColumn = useCallback((sheet: string, header: string, key: string) => setColumns((c) => ({ ...c, [sheet]: { ...c[sheet], [header]: key } })), []);
  const columnsProblem = useMemo(() => choiceProblem(columns), [columns]);
  const confirmColumns = useCallback(async () => {
    if (!matrices || columnsProblem) return;
    const read = readTimeWorkbook(matrices, columns);
    if (!read.ok) return setError(read.reason);
    try {
      const before = readRememberedColumns();
      const add = rememberable(columns);
      for (const [sheet, m] of Object.entries(add)) before[sheet] = { ...before[sheet], ...m };
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(before));
    } catch {
      // Not remembered this time.
    }
    await openReview(read);
  }, [matrices, columns, columnsProblem, openReview]);

  // ---- Review choices ----

  const isTicked = useCallback((r: ReviewRow) => r.selectable && r.problems.length === 0 && (applyChoices.ticked[r.key] ?? r.selected), [applyChoices.ticked]);
  const tick = useCallback((keys: string[], on: boolean) => setApplyChoices((c) => ({ ...c, ticked: { ...c.ticked, ...Object.fromEntries(keys.map((k) => [k, on])) } })), []);
  const pickConflict = useCallback((rowKey: string, field: string, pick: 'dreda' | 'file') => setApplyChoices((c) => ({ ...c, conflictPick: { ...c.conflictPick, [rowKey]: { ...c.conflictPick[rowKey], [field]: pick } } })), []);
  const chooseClash = useCallback((rowKey: string, choice: 'keep' | 'dropTime') => setApplyChoices((c) => ({ ...c, clash: { ...c.clash, [rowKey]: choice } })), []);
  const chooseDuplicate = useCallback((rowKey: string, choice: 'existing' | 'new') => setChoices((c) => ({ ...c, duplicates: { ...c.duplicates, [rowKey]: choice } })), []);
  /** A block moved in the review (dragged, or its times edited): nothing is written until Apply. */
  const moveBlock = useCallback((rowKey: string, block: { date: string | null; start: string | null; end: string | null }) => {
    setChoices((c) => ({ ...c, overrides: { ...c.overrides, [rowKey]: block } }));
    setApplyChoices((c) => ({ ...c, ticked: { ...c.ticked, [rowKey]: true } }));
  }, []);

  // ---- Ready to apply ----

  const nextId = useCallback(() => doc(collection(getFirebaseFirestore(), 'users', uid ?? 'x', 'tasks')).id, [uid]);
  const ready: { plan: ImportPlan; summary: ApplySummary } | null = useMemo(() => {
    if (!uid || !review || (step !== 'ready' && step !== 'review')) return null;
    const importId = nextId();
    const source = `Created by a Time file (${fileName ?? 'file'})`;
    return buildApplyPlan({
      uid,
      importId,
      fileName: fileName ?? 'file',
      review,
      choices: applyChoices,
      live,
      newId: nextId,
      refs: planRefs,
      values: markerValues((t) => isPushableNow({ startTime: null, dueDate: null, ...t })),
      docs: {
        area: ({ name, colour, index }) => ({ name, emoji: null, color: colour || PROJECT_COLORS[index % PROJECT_COLORS.length], description: source, archived: false, importId }),
        folder: ({ name, areaId }) => ({ name, emoji: null, color: areas.data.find((a) => a.id === areaId)?.color ?? PROJECT_COLORS[0], description: source, areaId, archived: false, isDefault: false, importId }),
        project: ({ name, areaId, folderId, index, values }) => ({
          name, emoji: null, areaId, bucketId: folderId, color: values.colour || PROJECT_COLORS[index % PROJECT_COLORS.length], priority: values.priority || 'Medium',
          startDate: values.start ? localInstant(values.start, '00:00', review.timeZone) : null, endDate: values.due ? localInstant(values.due, '00:00', review.timeZone) : null,
          originalEndDate: values.due ? localInstant(values.due, '00:00', review.timeZone) : null, rescheduleCount: 0, status: values.status || 'Active', description: source, notes: values.notes ?? '', importId,
        }),
        task: (t) => {
          const base: Record<string, unknown> = newTaskDoc({
            title: t.title, emoji: null, type: 'ToDo', priority: t.priority, projectId: t.projectId, areaId: t.areaId, bucketId: t.bucketId,
            startTime: t.start ?? new Date(), dueDate: t.end ?? new Date(), allDay: t.allDay, timeMode: t.timeMode, notes: t.notes, createdBy: uid,
            rrule: t.rrule, exceptions: (t.exceptions ?? {}) as never,
          });
          delete base.createdAt;
          delete base.updatedAt;
          const done = t.status === 'Done';
          const out: Record<string, unknown> = {
            ...base, status: t.status, done, completedAt: null, deadline: t.deadline, estimateHours: t.estimateHours, tags: t.tags,
            subtasks: t.subtasks.map((title) => ({ id: nextId(), title, done: false })), importId,
          };
          if (!t.start) {
            Object.assign(out, { startTime: null, dueDate: null, originalDueDate: null, originalStartTime: null });
            delete out.googleSync;
          }
          return out;
        },
        priority: (p) => ({ ...p, importId }),
      },
    });
    // nextId reads uid.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, review, step, applyChoices, live, fileName]);
  const [frozen, setFrozen] = useState<{ plan: ImportPlan; summary: ApplySummary } | null>(null);

  // ---- Applying ----

  function io(p: ImportPlan) {
    const db = getFirebaseFirestore();
    const ref = (path: string) => doc(db, path);
    const isLog = (path: string) => path.includes('/settings/');
    const isEntry = (path: string) => /\/refs\/[^/]+$/.test(path);
    const real = { serverTime: () => serverTimestamp(), arrayUnion: (...v: unknown[]) => arrayUnion(...v) };
    return {
      now: () => serverTimestamp(),
      async commit(ops: WriteOp[]) {
        const batch = writeBatch(db);
        for (const op of ops) {
          if (op.type === 'delete') batch.delete(ref(op.path));
          else if (isLog(op.path) && op.type === 'set') batch.set(ref(op.path), op.data);
          else if (isLog(op.path)) batch.update(ref(op.path), op.data);
          else if (op.type === 'set') batch.set(ref(op.path), isEntry(op.path) ? resolveMarkers(op.data, real) : { ...resolveMarkers(op.data, real), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          else batch.update(ref(op.path), resolveMarkers(op.data, real));
        }
        await batch.commit();
      },
      async read(path: string) {
        const snap = await getDoc(ref(path));
        return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      },
      async isEmpty(kind: 'area' | 'folder' | 'project', id: string) {
        const none = async (field: string, coll: string) => (await getDocs(query(collection(db, 'users', p.uid, coll), where(field, '==', id), limit(1)))).empty;
        if (kind === 'project') return none('projectId', 'tasks');
        if (kind === 'folder') return (await none('bucketId', 'projects')) && (await none('bucketId', 'tasks'));
        return (await none('areaId', 'projects')) && (await none('areaId', 'buckets')) && (await none('areaId', 'tasks'));
      },
    };
  }

  const goReady = useCallback(() => {
    setFrozen(null);
    setStep('ready');
  }, []);

  async function apply() {
    const draft = frozen ?? ready;
    if (!draft || !uid) return;
    setFrozen(draft);
    const p = draft.plan;
    runPlan.current = p;
    stopRef.current = false;
    setRun({ ...IDLE, status: 'running', items: p.items.map((i) => ({ ...i })) });
    setStep('applying');
    try {
      const end = await runImport(p, io(p), {
        shouldStop: () => stopRef.current,
        onChunkStart: (s) => setRun((r) => ({ ...r, items: s.items, current: s.current })),
        onChunk: (s) => setRun((r) => ({ ...r, items: s.items, current: [] })),
      }, { fresh: true });
      setRun((r) => ({ ...r, status: end, items: p.items.map((i) => ({ ...i })), current: [] }));
      setStep('finished');
      if (end === 'completed') {
        // Plan your week is done for this export.
        if (latest) await updateDoc(exportRef(uid, latest.id), { stage: 'imported', updatedAt: serverTimestamp() }).catch(() => undefined);
        void runCalendarSync({ reason: 'manual' }).catch(() => undefined);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The import could not start.');
      setRun((r) => ({ ...r, status: 'failed', current: [] }));
      setStep('finished');
    }
  }

  async function stop() {
    const p = runPlan.current;
    if (!p || run.status !== 'running') return;
    stopRef.current = true;
    setRun((r) => ({ ...r, status: 'stopping' }));
    await io(p).commit([statusOp(p, 'stopping')]).catch(() => undefined);
  }

  async function retryFailed() {
    const p = runPlan.current;
    if (!p) return;
    setRun((r) => ({ ...r, status: 'running' }));
    const end = await runImport(p, io(p), { shouldStop: () => stopRef.current, onChunk: (s) => setRun((r) => ({ ...r, items: s.items })) }, { only: p.items.filter((i) => i.status === 'failed').map((i) => i.id) });
    setRun((r) => ({ ...r, status: end, items: p.items.map((i) => ({ ...i })) }));
  }

  async function undo() {
    const p = runPlan.current;
    if (!p) return;
    setRun((r) => ({ ...r, status: 'rolling_back', undoing: { done: 0, total: tally(p.items).imported } }));
    try {
      const report = await undoTimeImport(p, io(p), { onChunk: (done, total) => setRun((r) => ({ ...r, undoing: { done, total } })) });
      setRun((r) => ({ ...r, status: report.status, items: p.items.map((i) => ({ ...i })), undo: report, undoing: null }));
      if (latest && uid && report.status === 'rolled_back') await updateDoc(exportRef(uid, latest.id), { stage: 'promptCopied', updatedAt: serverTimestamp() }).catch(() => undefined);
      void runCalendarSync({ reason: 'manual' }).catch(() => undefined);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not undo the import.');
      setRun((r) => ({ ...r, status: 'stopped', undoing: null }));
    }
  }

  /** The uploaded file with a Result column and the new IDs filled in (5.7). */
  function downloadReport() {
    const p = runPlan.current;
    if (!raw || !p || !review) return;
    const bySource = new Map<string, PlanItem[]>();
    for (const i of p.items) {
      const m = /^(.*), row (\d+)$/.exec(i.where);
      if (!m) continue;
      const key = `${m[1]}|${m[2]}`;
      bySource.set(key, [...(bySource.get(key) ?? []), i]);
    }
    const out = XLSX.utils.book_new();
    for (const name of raw.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(raw.Sheets[name], { header: 1, raw: true, defval: '' });
      const sheetRows = review.rows.filter((r) => sheetName(r.sheet) === name);
      if (sheetRows.length && rows.length) {
        rows[0] = [...rows[0], 'Result'];
        for (const r of sheetRows) {
          const line = rows[r.rowNumber - 1];
          if (!line) continue;
          const items = bySource.get(`${name}|${r.rowNumber}`) ?? [];
          const made = items.find((i) => i.write?.kind === 'create' && i.status === 'imported' && typeof i.data.ref === 'string');
          let result: string;
          if (made) {
            line[0] = made.data.ref as string;
            result = `Created ${made.data.ref}`;
          } else if (items.some((i) => i.status === 'imported' || i.status === 'removed')) result = items.some((i) => i.status === 'removed') ? 'Updated, then undone' : 'Updated';
          else if (items.some((i) => i.status === 'failed')) result = `Failed: ${items.find((i) => i.error)?.error ?? ''}`;
          else if (r.kind === 'unchanged') result = 'Skipped: no change';
          else if (r.problems.length) result = `Skipped: ${r.problems.join(' ')}`;
          else result = `Skipped: ${r.tags.includes('clash') ? 'time clash, not ticked' : r.duplicate ? 'duplicate, not ticked' : r.conflicts.length ? 'changed in Dreda since, not ticked' : 'not ticked'}`;
          const padded = [...line];
          while (padded.length < rows[0].length - 1) padded.push('');
          padded[rows[0].length - 1] = result;
          rows[r.rowNumber - 1] = padded;
        }
      }
      XLSX.utils.book_append_sheet(out, XLSX.utils.aoa_to_sheet(rows), name);
    }
    const bytes = XLSX.write(out, { type: 'array', bookType: 'xlsx' });
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = (fileName ?? 'dreda-time.xlsx').replace(/\.xlsx?$/i, '') + '-report.xlsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function reset() {
    setFile(null);
    setRaw(null);
    setMatrices(null);
    setQuestions([]);
    setColumns({});
    setFileName(null);
    setError(null);
    setRun(IDLE);
    setFrozen(null);
    runPlan.current = null;
    setStep('upload');
  }

  return {
    step,
    setStep,
    loading,
    error,
    fileName,
    review,
    ready: frozen ?? ready,
    run,
    choices,
    applyChoices,
    isTicked,
    questions,
    columns,
    columnsProblem,
    actions: { handleFile, chooseColumn, confirmColumns, tick, pickConflict, chooseClash, chooseDuplicate, moveBlock, goReady, apply, stop, retryFailed, undo, downloadReport, reset },
  };
}

export type TimeImport = ReturnType<typeof useTimeImport>;

const SHEET_NAMES: Record<string, string> = { areas: 'Areas', folders: 'Folders', projects: 'Projects', recurring: 'Recurring', tasks: 'Tasks', priorities: 'Week priorities' };
const sheetName = (k: string) => SHEET_NAMES[k] ?? k;

function readRememberedColumns(): ColumnChoices {
  try {
    return JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? '{}') as ColumnChoices;
  } catch {
    return {};
  }
}
