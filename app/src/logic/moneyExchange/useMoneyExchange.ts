'use client';

// The Money file (brief 3 Dec 2026, data workflow, Money): export a range
// of months, and import the file back. The decisions are pure
// (shared/exchange: moneyExport, readWorkbook, moneyImport, moneyApply);
// this hook loads what is in Dreda, gives every Money record its ID before
// an export, saves the snapshot, and runs the import's steps through the
// app's own Money functions with a log under users/{uid}/settings.
//
// Import steps: upload > columns (only when a header matches no column) >
// review (a tab per sheet) > ready > applying > finished (Download
// report, Retry failed, Undo).

import { useCallback, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { deleteField, doc, getDoc, limit, orderBy, query, serverTimestamp, setDoc, Timestamp, updateDoc, type DocumentReference } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import {
  accountRef, accountsRef, bucketLineItemRef, bucketRef, bucketsRef, categoriesRef, categoryRef, debtRef, debtsRef, exportRef, exportsRef, transactionRef, transactionsRef, transferRef, transfersRef,
} from '@/src/shared/firestore/refs';
import { useBucketLineItemsByBucket } from '@/src/shared/hooks/useBucketLineItemsByBucket';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useTimeZone } from '@/src/shared/hooks/useAccountability';
import { useCurrencyContext } from '@/src/shared/firestore/queries';
import { useFinanceData } from '@/src/logic/financeInsights/useFinanceData';
import {
  archiveBucket, createBucketLineItemWrite, createBucketWrite, createDebtImportWrite, createTransactionWithAggregationWrite, createTransferWithAggregationWrite, deleteBucket, deleteBucketLineItem,
  deleteTransactionWithAggregation, deleteTransferWithAggregation, restoreBucket, updateTransactionWithAggregation, updateTransferWithAggregation,
} from '@/src/shared/firestore/aggregation';
import { editItemPlan, restoreItem, retireItem, updateBucketFields, updateItemFields } from '@/src/shared/firestore/bucketBudget';
import { createCategoryImportWrite } from '@/src/shared/firestore/categoryWrites';
import { deleteDebt, setDebtDirection, updateDebtDetails } from '@/src/shared/firestore/debtWrites';
import { ensureRefs } from '@/src/shared/refs/registry';
import { parseRef, type RefKind } from '@/src/shared/refs/format';
import { editedTransactionTime, withTransactionTime } from '@/src/viewmodels/transactionTime';
import type { FirestoreAccount, FirestoreBucket, FirestoreCategory, FirestoreDebt, FirestoreExportSnapshot, FirestoreTransaction, FirestoreTransfer } from '@/src/shared/firestore/types';
import { localInstant, localParts } from '@/src/shared/exchange/dateTime';
import { saveExportSnapshot, useExportSheets } from '@/src/shared/exchange/snapshotWrite';
import { deliverWorkbook, startCopy, type ExportFormat } from '@/src/shared/exchange/exportWorkbook';
import { exportToast } from '@/src/shared/exchange/workbookText';
import { buildMoneyExport, nextMonth, UNACCOUNTED_ID } from '@/src/shared/exchange/moneyExport';
import { MONEY_SCHEMA } from '@/src/shared/exchange/schema/money';
import { readMoneyWorkbook, type FileRead } from '@/src/shared/exchange/readWorkbook';
import { choiceProblem, columnQuestions, rememberable, startingChoices, type ColumnChoices, type ColumnQuestion } from '@/src/shared/exchange/columnMapping';
import { NO_MONEY_CHOICES, planMoneyImport, type MoneyChoices, type MoneyLive, type MoneyReview, type MoneyRow } from '@/src/shared/exchange/moneyImport';
import {
  buildMoneySteps, NO_MONEY_APPLY_CHOICES, runMoneySteps, toMinutes, undoMoneySteps,
  type MoneyApplyChoices, type MoneyIO, type MoneyRunResult, type MoneyStep, type MoneySummary, type MoneyUndoReport, type ResolvedTransfer, type ResolvedTx,
} from '@/src/shared/exchange/moneyApply';
import { showToast } from '@/src/widgets/Toast/Toast';

/** The month keys (yyyy-mm) in the user's zone. */
export function monthOf(at: Date, timeZone: string): string {
  return localParts(at, timeZone).date.slice(0, 7);
}
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}
export const MAX_MONTHS = 24;

/** Everything the Money file reads, every record (archived ones too: their IDs still match). */
export function useMoneyData() {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const accounts = useFirestoreCollection<FirestoreAccount>(useMemo(() => (uid ? query(accountsRef(uid)) : null), [uid]));
  const categories = useFirestoreCollection<FirestoreCategory>(useMemo(() => (uid ? query(categoriesRef(uid)) : null), [uid]));
  const buckets = useFirestoreCollection<FirestoreBucket>(useMemo(() => (uid ? query(bucketsRef(uid)) : null), [uid]));
  const { itemsByBucket, loading: itemsLoading } = useBucketLineItemsByBucket(buckets.data);
  const transactions = useFirestoreCollection<FirestoreTransaction>(useMemo(() => (uid ? query(transactionsRef(uid)) : null), [uid]));
  const transfers = useFirestoreCollection<FirestoreTransfer>(useMemo(() => (uid ? query(transfersRef(uid)) : null), [uid]));
  const debts = useFirestoreCollection<FirestoreDebt>(useMemo(() => (uid ? query(debtsRef(uid)) : null), [uid]));
  const items = useMemo(() => Object.values(itemsByBucket).flat(), [itemsByBucket]);
  const loading = accounts.loading || categories.loading || buckets.loading || itemsLoading || transactions.loading || transfers.loading || debts.loading;
  return {
    uid,
    loading,
    accounts: accounts.data,
    categories: categories.data,
    buckets: buckets.data,
    items,
    transactions: transactions.data,
    transfers: transfers.data,
    debts: debts.data,
  };
}

// ---------------------------------------------------------------------------
// Export

export function useMoneyExport() {
  const d = useMoneyData();
  const timeZone = useTimeZone();
  const { ctx } = useCurrencyContext();
  const finance = useFinanceData();
  const [busy, setBusy] = useState(false);

  /** Exports `from` to `to` (yyyy-mm). Plan changes apply from the month after unless given. */
  const exportMonths = useCallback(
    async (from: string, to: string, appliesFrom?: string, format: ExportFormat = 'xlsx'): Promise<string | null> => {
      const uid = d.uid;
      if (!uid || busy || d.loading) return null;
      // Copy for AI: the copy starts inside the click.
      const copy = format === 'copy' ? startCopy() : undefined;
      setBusy(true);
      try {
        // 1. Every record without an ID gets one (as the Time export does).
        const missing: { kind: RefKind; docRef: DocumentReference }[] = [];
        for (const a of d.accounts) if (!a.ref && a.id !== UNACCOUNTED_ID) missing.push({ kind: 'wallet', docRef: accountRef(uid, a.id) });
        for (const c of d.categories) if (!c.ref) missing.push({ kind: 'category', docRef: categoryRef(uid, c.id) });
        for (const b of d.buckets) if (!b.ref) missing.push({ kind: 'basket', docRef: bucketRef(uid, b.id) });
        for (const i of d.items) if (!i.ref) missing.push({ kind: 'basketItem', docRef: bucketLineItemRef(uid, i.goalId, i.id) });
        for (const t of d.transactions) if (!t.ref) missing.push({ kind: 'transaction', docRef: transactionRef(uid, t.id) });
        for (const t of d.transfers) if (!t.ref) missing.push({ kind: 'transaction', docRef: transferRef(uid, t.id) });
        for (const x of d.debts) if (!x.ref) missing.push({ kind: 'debt', docRef: debtRef(uid, x.id) });
        const written = missing.length ? await ensureRefs(uid, missing) : new Map<string, string>();
        const withRef = <T extends { id: string; ref?: string | null }>(rows: T[], path: (r: T) => DocumentReference): T[] => rows.map((r) => (r.ref ? r : { ...r, ref: written.get(path(r).path) ?? null }));

        // 2. Budget's figures for the last month of the range.
        const budget = finance.data.budget?.(to);
        const figures = new Map((budget?.items ?? []).map((i) => [i.itemId, { planned: i.available, spent: i.actual, left: i.remaining }]));
        // Each month's plan, for Income use (what each income and loan was planned to pay).
        const months: Record<string, { itemId: string; type: string; available: number; funding: { lineId: string; amount: number }[] }[]> = {};
        for (let m = from; m <= to; m = nextMonth(m)) {
          months[m] = (finance.data.budget?.(m)?.items ?? []).map((i) => ({ itemId: i.itemId, type: i.type, available: i.available, funding: i.funding }));
        }

        const exportDoc = doc(exportsRef(uid));
        const applies = appliesFrom ?? nextMonth(to);
        const built = buildMoneyExport({
          from, to, timeZone, currency: ctx.display, exportId: exportDoc.id, now: new Date(), appliesFrom: applies,
          accounts: withRef(d.accounts, (r) => accountRef(uid, r.id)),
          categories: withRef(d.categories, (r) => categoryRef(uid, r.id)),
          buckets: withRef(d.buckets, (r) => bucketRef(uid, r.id)),
          items: withRef(d.items, (r) => bucketLineItemRef(uid, r.goalId, r.id)),
          transactions: withRef(d.transactions, (r) => transactionRef(uid, r.id)),
          transfers: withRef(d.transfers, (r) => transferRef(uid, r.id)),
          debts: withRef(d.debts, (r) => debtRef(uid, r.id)),
          figures,
          months,
        });

        // 3. The snapshot first: the import compares the file against it.
        await saveExportSnapshot(uid, exportDoc.id, {
          mode: 'money', schema: MONEY_SCHEMA, week: null, range: built.workbook.about.find(([k]) => k === 'Range')?.[1] ?? null, from, to, appliesFrom: applies,
          timeZone, counts: built.counts, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        }, built.snapshot);

        // 4. The file.
        const n = built.counts.Transactions ?? 0;
        const ok = await deliverWorkbook(built.workbook, format, copy);
        showToast(exportToast(format, ok, built.workbook, `${n} ${n === 1 ? 'transaction' : 'transactions'}`));
        return built.workbook.fileName;
      } catch (err) {
        copy?.cancel();
        console.error('[Money] export failed', err);
        showToast('The export did not finish. Nothing was changed; try again.');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [d, busy, timeZone, ctx.display, finance.data]
  );

  return { busy, loading: d.loading || finance.loading, exportMonths, timeZone };
}

/** An empty Money workbook: the sheets, Lists and instructions, no rows. */
export async function downloadMoneyTemplate(timeZone: string, currency: string, now = new Date()) {
  const month = monthOf(now, timeZone);
  const built = buildMoneyExport({
    from: month, to: month, timeZone, currency, exportId: 'template', now, appliesFrom: month,
    accounts: [], categories: [], buckets: [], items: [], transactions: [], transfers: [], debts: [], figures: new Map(),
  });
  built.workbook.fileName = 'dreda-money-template.xlsx';
  // Unaccounted money stays on Wallets, so a template row can name it.
  const { workbookBytes, saveFile } = await import('@/src/shared/exchange/exportWorkbook');
  saveFile(await workbookBytes(built.workbook), built.workbook.fileName);
}

// ---------------------------------------------------------------------------
// Import

export type MoneyImportStep = 'upload' | 'columns' | 'review' | 'ready' | 'applying' | 'finished';
const COLUMNS_KEY = 'dreda.moneyImport.columns';

export interface MoneyRunView {
  status: 'idle' | 'running' | 'stopping' | 'stopped' | 'completed' | 'rolling_back' | 'rolled_back' | 'failed';
  steps: MoneyStep[];
  /** Step key → its state. */
  state: Record<string, { status: 'waiting' | 'imported' | 'failed' | 'removed' | 'kept'; error?: string }>;
  result: MoneyRunResult | null;
  undo: MoneyUndoReport | null;
  progress: { done: number; total: number };
}
const IDLE: MoneyRunView = { status: 'idle', steps: [], state: {}, result: null, undo: null, progress: { done: 0, total: 0 } };

/** Firestore takes no undefined: drop it, keep Timestamps. */
function plain(v: unknown): unknown {
  if (v === undefined) return null;
  if (v === null || typeof v !== 'object' || v instanceof Timestamp || v instanceof Date) return v;
  if (Array.isArray(v)) return v.map(plain);
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).map(([k, x]) => [k, plain(x)]));
}

export function useMoneyImport() {
  const d = useMoneyData();
  const uid = d.uid;
  const timeZone = useTimeZone();
  const { ctx } = useCurrencyContext();
  const exportsQ = useMemo(() => (uid ? query(exportsRef(uid), orderBy('createdAt', 'desc'), limit(10)) : null), [uid]);
  const exports = useFirestoreCollection<FirestoreExportSnapshot>(exportsQ);

  const [step, setStep] = useState<MoneyImportStep>('upload');
  const [fileName, setFileName] = useState<string | null>(null);
  const [file, setFile] = useState<Extract<FileRead, { ok: true }> | null>(null);
  const [raw, setRaw] = useState<XLSX.WorkBook | null>(null);
  const [matrices, setMatrices] = useState<Record<string, unknown[][]> | null>(null);
  const [questions, setQuestions] = useState<ColumnQuestion[]>([]);
  const [columns, setColumns] = useState<ColumnChoices>({});
  const [retired, setRetired] = useState<Record<string, Date | null>>({});
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<MoneyChoices>(NO_MONEY_CHOICES);
  const [applyChoices, setApplyChoices] = useState<MoneyApplyChoices>(NO_MONEY_APPLY_CHOICES);
  const [run, setRun] = useState<MoneyRunView>(IDLE);
  const stopRef = useRef(false);
  const importId = useRef<string | null>(null);
  const now = useMemo(() => new Date(), []);

  const live: MoneyLive = useMemo(
    () => ({ accounts: d.accounts, categories: d.categories, buckets: d.buckets, items: d.items, transactions: d.transactions, transfers: d.transfers, debts: d.debts, retired }),
    [d.accounts, d.categories, d.buckets, d.items, d.transactions, d.transfers, d.debts, retired]
  );

  // The export this file came from: its Export ID, else the latest Money export.
  const hit = useMemo(() => {
    const id = file?.about['Export ID'];
    const money = exports.data.filter((e) => e.mode === 'money');
    return (id && money.find((e) => e.id === id)) || (!id ? money[0] : undefined) || null;
  }, [file, exports.data]);
  // A long export keeps its rows in pages (snapshotStore.ts).
  const hitSheets = useExportSheets(uid, hit);
  const snapshot = useMemo(
    () => (hit && hitSheets.sheets ? { sheets: hitSheets.sheets as Record<string, { id: string; values: Record<string, unknown> }[]>, from: hit.from ?? null, to: hit.to ?? null, appliesFrom: hit.appliesFrom ?? null } : null),
    [hit, hitSheets.sheets]
  );
  const loading = d.loading || exports.loading || hitSheets.loading;

  const review: MoneyReview | null = useMemo(() => {
    if (!file || loading) return null;
    return planMoneyImport({ file, live, snapshot, timeZone, currency: ctx.display, now }, choices);
  }, [file, live, snapshot, timeZone, ctx.display, now, choices, loading]);

  // ---- Upload ----

  const openReview = useCallback(
    async (read: Extract<FileRead, { ok: true }>) => {
      const known = new Set([...d.accounts, ...d.categories, ...d.buckets, ...d.items, ...d.transactions, ...d.transfers, ...d.debts].map((x) => x.ref).filter(Boolean) as string[]);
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
      setChoices(NO_MONEY_CHOICES);
      setApplyChoices(NO_MONEY_APPLY_CHOICES);
      setRun(IDLE);
      setStep('review');
    },
    [uid, d.accounts, d.categories, d.buckets, d.items, d.transactions, d.transfers, d.debts]
  );

  const handleFile = useCallback(
    async (f: File) => {
      setError(null);
      try {
        const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array', cellDates: false, raw: true });
        const sheets: Record<string, unknown[][]> = {};
        for (const name of wb.SheetNames) sheets[name] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' });
        const read = readMoneyWorkbook(sheets);
        if (!read.ok) return setError(read.reason);
        setRaw(wb);
        setMatrices(sheets);
        setFileName(f.name);
        const asked = columnQuestions(read, sheets, readRemembered());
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
    const read = readMoneyWorkbook(matrices, columns);
    if (!read.ok) return setError(read.reason);
    try {
      const before = readRemembered();
      for (const [sheet, m] of Object.entries(rememberable(columns))) before[sheet] = { ...before[sheet], ...m };
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(before));
    } catch {
      // Not remembered this time.
    }
    await openReview(read);
  }, [matrices, columns, columnsProblem, openReview]);

  // ---- Review choices ----

  const isTicked = useCallback((r: MoneyRow) => r.selectable && r.problems.length === 0 && (applyChoices.ticked[r.key] ?? r.selected), [applyChoices.ticked]);
  const tick = useCallback((keys: string[], on: boolean) => setApplyChoices((c) => ({ ...c, ticked: { ...c.ticked, ...Object.fromEntries(keys.map((k) => [k, on])) } })), []);
  const pickConflict = useCallback((rowKey: string, field: string, pick: 'dreda' | 'file') => setApplyChoices((c) => ({ ...c, conflictPick: { ...c.conflictPick, [rowKey]: { ...c.conflictPick[rowKey], [field]: pick } } })), []);
  const chooseDuplicate = useCallback((rowKey: string, choice: 'existing' | 'new') => setChoices((c) => ({ ...c, duplicates: { ...c.duplicates, [rowKey]: choice } })), []);

  // ---- Ready ----

  const ready: { steps: MoneyStep[]; summary: MoneySummary } | null = useMemo(() => {
    if (!review) return null;
    return buildMoneySteps(review, live, applyChoices);
  }, [review, live, applyChoices]);
  const [frozen, setFrozen] = useState<{ steps: MoneyStep[]; summary: MoneySummary } | null>(null);
  const goReady = useCallback(() => {
    setFrozen(null);
    setStep('ready');
  }, []);

  // ---- Applying ----

  const logPath = (id: string) => `users/${uid}/settings/import-${id}`;
  function io(id: string, steps: MoneyStep[]): MoneyIO {
    const db = getFirebaseFirestore();
    const index = new Map(steps.map((s, i) => [s.key, i]));
    const tz = timeZone;
    const dayDate = (month: string, day: number | null) => {
      if (!day) return null;
      const [y, m] = month.split('-').map(Number);
      return new Date(y, m - 1, Math.min(day, new Date(y, m, 0).getDate()));
    };
    const deletes = (patch: Record<string, unknown>) => Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null && /^(changesFrom|monthOverrides|fundingOverrides)\./.test(k) ? deleteField() : v]));
    const txInput = async (mode: 'create' | 'update', txId: string, t: ResolvedTx) => {
      const minutes = toMinutes(t.time);
      let time;
      if (mode === 'create') time = withTransactionTime(t.day, minutes, new Date(), tz);
      else {
        const stored = (await getDoc(transactionRef(uid!, txId))).data();
        time = stored ? editedTransactionTime(stored as never, t.day, minutes, tz) : withTransactionTime(t.day, minutes, new Date(), tz);
      }
      return {
        id: txId, ...time, type: t.type, description: t.description, accountId: t.accountId, categoryId: t.categoryId, amount: t.amount,
        direction: (t.type === 'Income' ? 'Inflow' : 'Outflow') as 'Inflow' | 'Outflow', ...(t.bucketItem !== undefined ? { bucketItem: t.bucketItem } : {}),
      };
    };
    const trInput = async (mode: 'create' | 'update', trId: string, t: ResolvedTransfer) => {
      const minutes = toMinutes(t.time);
      let time;
      if (mode === 'create') time = withTransactionTime(t.day, minutes, new Date(), tz);
      else {
        const stored = (await getDoc(transferRef(uid!, trId))).data();
        time = stored ? editedTransactionTime(stored as never, t.day, minutes, tz) : withTransactionTime(t.day, minutes, new Date(), tz);
      }
      return { id: trId, ...time, description: t.description, fromAccountId: t.fromAccountId, toAccountId: t.toAccountId, amount: t.amount, charges: t.charges, kind: t.kind, ...(t.bucketItem !== undefined ? { bucketItem: t.bucketItem } : {}) };
    };
    const u = uid!;
    return {
      createCategory: (name, type) => createCategoryImportWrite(u, name, type),
      updateCategory: (cid, patch) => updateDoc(categoryRef(u, cid), patch),
      createBasket: (s) => createBucketWrite(u, { name: s.name, description: '', deadline: null, currency: ctx.base, kind: s.kind, type: s.type, ...(s.month ? { repeats: 'once', startMonth: s.month } : {}) }),
      updateBasket: (bid, patch) => updateBucketFields(u, bid, patch),
      archiveBasket: (bid, archived) => (archived ? archiveBucket(u, bid) : restoreBucket(u, bid)),
      deleteBasket: (bid) => deleteBucket(u, bid),
      createItem: async (bucketId, s, categoryId) => {
        const itemId = await createBucketLineItemWrite(u, bucketId, s.basketKind, {
          name: s.name, description: '', amount: s.amount, priority: 'Medium', necessity: 'MustHave', categoryId: categoryId ?? '', categoryType: s.type, accountId: null,
          dueDate: dayDate(s.activeFrom, s.dueDay), recurrence: s.recurring ? { frequency: 'Monthly', interval: 1 } : null, itemKind: s.kind, activeFrom: s.activeFrom,
        });
        if (s.note) await updateItemFields(u, bucketId, itemId, { notes: s.note });
        return itemId;
      },
      updateItem: (bucketId, itemId, patch) => updateItemFields(u, bucketId, itemId, deletes(patch)),
      planItem: (s) => editItemPlan(u, s.bucketId, s.id, s.month, s.change, 'future', { ...s.current, due: null }),
      retireItem: (bucketId, itemId, lastMonth) => retireItem(u, bucketId, itemId, lastMonth),
      restoreItem: (bucketId, itemId) => restoreItem(u, bucketId, itemId),
      deleteItem: (bucketId, itemId) => deleteBucketLineItem(u, bucketId, itemId),
      restoreItemDoc: (bucketId, itemId, data) => setDoc(bucketLineItemRef(u, bucketId, itemId), { ...data, updatedAt: serverTimestamp() } as never),
      createDebt: async (s) => {
        const debtId = await createDebtImportWrite(u, { name: s.person, description: '', debtType: 'existing', accountId: null, principalAmount: s.amount, currency: ctx.base, priority: 'medium', startDate: new Date(), notes: s.notes, lender: s.person }, ctx);
        if (s.direction === 'owed') await setDebtDirection(u, debtId, 'owed');
        if (s.due) await updateDoc(debtRef(u, debtId), { expectedDate: Timestamp.fromDate(localInstant(s.due, '00:00', tz)) });
        return debtId;
      },
      updateDebt: (did, patch) => updateDebtDetails(u, did, patch),
      deleteDebt: (did) => deleteDebt(u, did, ctx),
      writeTransaction: async (mode, txId, t) => {
        const input = await txInput(mode, txId, t);
        if (mode === 'create') await createTransactionWithAggregationWrite({ ...input, createdBy: u, bucketItem: input.bucketItem ?? null }, ctx);
        else await updateTransactionWithAggregation(u, input, ctx);
      },
      deleteTransaction: (txId) => deleteTransactionWithAggregation(u, txId, ctx),
      restoreTransaction: async (txId, t, ref, saved) => {
        // The same document: balances and stats through the usual write, with
        // the old ref, then every stored field as it was.
        const input = await txInput('create', txId, t);
        await createTransactionWithAggregationWrite({ ...input, createdBy: u, bucketItem: input.bucketItem ?? null, restoreRef: ref }, ctx);
        await setDoc(transactionRef(u, txId), { ...saved, ...(ref ? { ref } : {}) } as never, { merge: true });
      },
      restoreTransfer: async (trId, t, ref, saved) => {
        const input = await trInput('create', trId, t);
        await createTransferWithAggregationWrite({ ...input, createdBy: u, bucketItem: input.bucketItem ?? null, restoreRef: ref });
        await setDoc(transferRef(u, trId), { ...saved, ...(ref ? { ref } : {}) } as never, { merge: true });
      },
      read: async (record) => {
        const path =
          record.kind === 'category' ? categoryRef(u, record.id)
          : record.kind === 'basket' ? bucketRef(u, record.id)
          : record.kind === 'item' ? bucketLineItemRef(u, record.bucketId ?? '', record.id)
          : record.kind === 'debt' ? debtRef(u, record.id)
          : record.kind === 'transaction' ? transactionRef(u, record.id)
          : transferRef(u, record.id);
        const snap = await getDoc(path as DocumentReference);
        return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      },
      writeTransfer: async (mode, trId, t) => {
        const input = await trInput(mode, trId, t);
        if (mode === 'create') await createTransferWithAggregationWrite({ ...input, createdBy: u, bucketItem: input.bucketItem ?? null });
        else await updateTransferWithAggregation(u, input);
      },
      deleteTransfer: (trId) => deleteTransferWithAggregation(u, trId),
      log: async (s, status, extra = {}) => {
        const i = index.get(s.key);
        setRun((r) => ({ ...r, state: { ...r.state, [s.key]: { status, error: extra.error } } }));
        await updateDoc(doc(db, logPath(id)), { [`steps.s${i}.status`]: status, [`steps.s${i}.error`]: extra.error ?? null, ...(extra.created ? { [`steps.s${i}.created`]: extra.created } : {}) });
      },
    };
  }

  async function apply() {
    const draft = frozen ?? ready;
    if (!draft || !uid || !draft.steps.length) return;
    setFrozen(draft);
    const id = doc(exportsRef(uid)).id;
    importId.current = id;
    stopRef.current = false;
    const state = Object.fromEntries(draft.steps.map((s) => [s.key, { status: 'waiting' as const }]));
    setRun({ ...IDLE, status: 'running', steps: draft.steps, state, progress: { done: 0, total: draft.steps.length } });
    setStep('applying');
    try {
      // The log first, so a closed tab leaves a record of what was meant.
      await setDoc(doc(getFirebaseFirestore(), logPath(id)), plain({
        kind: 'moneyImport', importId: id, fileName: fileName ?? 'file', status: 'running', startedAt: serverTimestamp(), at: serverTimestamp(), undoneAt: null,
        steps: Object.fromEntries(draft.steps.map((s, i) => [`s${i}`, { step: s, status: 'waiting', error: null, created: null }])),
      }) as Record<string, unknown>);
      const result = await runMoneySteps(draft.steps, io(id, draft.steps), {
        shouldStop: () => stopRef.current,
        onStep: (done, total) => setRun((r) => ({ ...r, progress: { done, total } })),
      });
      const status = result.stopped ? 'stopped' : 'completed';
      await updateDoc(doc(getFirebaseFirestore(), logPath(id)), { status, finishedAt: serverTimestamp() }).catch(() => undefined);
      setRun((r) => ({ ...r, status, result }));
      setStep('finished');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The import could not start.');
      setRun((r) => ({ ...r, status: 'failed' }));
      setStep('finished');
    }
  }

  function stop() {
    if (run.status !== 'running') return;
    stopRef.current = true;
    setRun((r) => ({ ...r, status: 'stopping' }));
  }

  async function retryFailed() {
    const id = importId.current;
    const prev = run.result;
    if (!id || !prev) return;
    stopRef.current = false;
    setRun((r) => ({ ...r, status: 'running' }));
    const result = await runMoneySteps(run.steps, io(id, run.steps), { createdBefore: prev.created, doneBefore: prev.done, afterBefore: prev.after, onStep: (done, total) => setRun((r) => ({ ...r, progress: { done, total } })) });
    setRun((r) => ({ ...r, status: 'completed', result }));
  }

  async function undo() {
    const id = importId.current;
    const result = run.result;
    if (!id || !result) return;
    setRun((r) => ({ ...r, status: 'rolling_back', progress: { done: 0, total: result.done.length } }));
    try {
      const report = await undoMoneySteps(run.steps, result, io(id, run.steps), { onStep: (done, total) => setRun((r) => ({ ...r, progress: { done, total } })) });
      await updateDoc(doc(getFirebaseFirestore(), logPath(id)), { status: 'rolled_back', undoneAt: serverTimestamp() }).catch(() => undefined);
      setRun((r) => ({ ...r, status: 'rolled_back', undo: report }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not undo the import.');
      setRun((r) => ({ ...r, status: 'stopped' }));
    }
  }

  /** The uploaded file with a Result column and the new IDs filled in. */
  async function downloadReport() {
    if (!raw || !review || !uid) return;
    const created = run.result?.created ?? {};
    // New IDs: read each created record's ref.
    const refOf = async (s: MoneyStep, newId: string): Promise<string | null> => {
      const path: DocumentReference | null =
        s.op === 'createCategory' ? categoryRef(uid, newId)
        : s.op === 'createBasket' ? bucketRef(uid, newId)
        : s.op === 'createItem' && s.basket ? bucketLineItemRef(uid, 'id' in s.basket ? s.basket.id : (created[s.basket.step] ?? 'x'), newId)
        : s.op === 'createDebt' ? debtRef(uid, newId)
        : s.op === 'createTransaction' ? transactionRef(uid, newId)
        : s.op === 'createTransfer' ? transferRef(uid, newId)
        : null;
      if (!path) return null;
      return ((await getDoc(path)).data() as { ref?: string } | undefined)?.ref ?? null;
    };
    const out = XLSX.utils.book_new();
    for (const name of raw.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(raw.Sheets[name], { header: 1, raw: true, defval: '' });
      const sheetRows = review.rows.filter((r) => SHEET_NAMES[r.sheet] === name);
      if (sheetRows.length && rows.length) {
        rows[0] = [...rows[0], 'Result'];
        for (const r of sheetRows) {
          const line = rows[r.rowNumber - 1];
          if (!line) continue;
          const steps = run.steps.filter((s) => s.key === r.key || s.key.startsWith(`${r.key}:`));
          const states = steps.map((s) => run.state[s.key]?.status);
          let result: string;
          const made = steps.find((s) => s.op.startsWith('create') && created[s.key]);
          if (made && !states.includes('removed')) {
            const ref = await refOf(made, created[made.key]).catch(() => null);
            if (ref) line[0] = ref;
            result = ref ? `Created ${ref}` : 'Created';
          } else if (states.includes('removed')) result = 'Applied, then undone';
          else if (states.includes('imported')) result = 'Updated';
          else if (states.includes('failed')) result = `Failed: ${steps.map((s) => run.state[s.key]?.error).find(Boolean) ?? ''}`;
          else if (r.kind === 'unchanged') result = 'Skipped: no change';
          else if (r.problems.length) result = `Skipped: ${r.problems.join(' ')}`;
          else result = `Skipped: ${r.duplicate ? 'duplicate, not ticked' : r.conflicts.length ? 'changed in Dreda since, not ticked' : 'not ticked'}`;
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
    a.download = (fileName ?? 'dreda-money.xlsx').replace(/\.xlsx?$/i, '') + '-report.xlsx';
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
    importId.current = null;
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
    actions: { handleFile, chooseColumn, confirmColumns, tick, pickConflict, chooseDuplicate, goReady, apply, stop, retryFailed, undo, downloadReport, reset },
  };
}

export type MoneyImport = ReturnType<typeof useMoneyImport>;

const SHEET_NAMES: Record<string, string> = { categories: 'Categories', baskets: 'Baskets', items: 'Basket items', transactions: 'Transactions', debts: 'Debts' };

function readRemembered(): ColumnChoices {
  try {
    return JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? '{}') as ColumnChoices;
  } catch {
    return {};
  }
}
