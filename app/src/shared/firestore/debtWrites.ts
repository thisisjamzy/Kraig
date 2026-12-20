'use client';

// Debt writes beyond creating a debt and recording a repayment (those stay
// in aggregation.ts, which Add transaction and Import also use): the wallet
// effect switch and the cash-debt edits that move money (through
// src/shared/debt/walletEffectRun.ts, in one runTransaction), undo, details,
// payment plan, archive and delete. Every change adds an entry to the
// debt's activity log (users/{uid}/debts/{id}/activity).

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type Transaction,
} from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { debtActivityRef, debtRef, repaymentsRef, transactionsRef } from './refs';
import { fromStored, toStored } from './storedDates';
import type { CurrencyContext } from './currency';
import type { DebtPaidFrom, DebtPriority, FirestoreDebt, FirestoreDebtInterest, FirestoreDebtPaymentPlan, FirestoreRepayment } from './types';
import { storedInterest, syncDebtInterest, type DebtInterestInput } from './aggregation';
import { debtFigures, interestTermsOf } from '@/src/shared/debt/interest';
import type { WalletChange } from '@/src/shared/debt/walletEffect';
import {
  runDeleteDebt,
  runWalletChange,
  undoWalletChange,
  type LedgerDoc,
  type LedgerStore,
  type RunResult,
} from '@/src/shared/debt/walletEffectRun';

/** walletEffectRun's store, on Firestore: paths live under users/{uid}. */
export function debtLedgerStore(uid: string): LedgerStore {
  const db = getFirebaseFirestore();
  const ref = (path: string) => doc(db, 'users', uid, ...path.split('/'));
  return {
    async linkedTransactionIds(debtId) {
      const snap = await getDocs(query(transactionsRef(uid), where('linkedDebtId', '==', debtId)));
      return snap.docs.map((d) => d.id);
    },
    async repaymentIds(debtId) {
      const snap = await getDocs(repaymentsRef(uid, debtId));
      return snap.docs.map((d) => d.id);
    },
    newId: () => crypto.randomUUID(),
    run: (fn) =>
      runTransaction(db, (tx: Transaction) =>
        fn({
          async get(path) {
            const snap = await tx.get(ref(path));
            return snap.exists() ? (fromStored(snap.data()) as LedgerDoc) : null;
          },
          set: (path, data) => void tx.set(ref(path), toStored(data) as LedgerDoc),
          merge: (path, data) => void tx.set(ref(path), toStored(data) as LedgerDoc, { merge: true }),
          delete: (path) => void tx.delete(ref(path)),
        })
      ),
  };
}

/**
 * Switches a debt between cash debt and record only, or edits a cash
 * debt's amount, account or date, correcting balances and month figures in
 * the same transaction. Returns the change id for undo.
 */
export async function changeDebtWalletEffect(
  uid: string,
  debtId: string,
  change: WalletChange,
  ctx: CurrencyContext,
  format?: (n: number) => string
): Promise<RunResult> {
  const result = await runWalletChange(debtLedgerStore(uid), { debtId, change, ctx, now: new Date(), changeId: crypto.randomUUID(), uid, format });
  await syncInterestIfAny(uid, debtId);
  return result;
}

export async function undoDebtChange(uid: string, debtId: string, changeId: string): Promise<void> {
  await undoWalletChange(debtLedgerStore(uid), { debtId, changeId, undoId: crypto.randomUUID(), now: new Date(), uid });
  await syncInterestIfAny(uid, debtId);
}

/** A changed amount or date changes the interest: work it out again (only a debt with interest). */
async function syncInterestIfAny(uid: string, debtId: string): Promise<void> {
  const snap = await getDoc(debtRef(uid, debtId));
  if (snap.exists() && interestTermsOf(snap.data())) await syncDebtInterest(uid, debtId);
}

const RATE_WORD: Record<FirestoreDebtInterest['ratePeriod'], string> = { year: 'a year', month: 'a month', week: 'a week', day: 'a day' };
const interestText = (i: FirestoreDebtInterest | null | undefined) =>
  !i || !(i.rate > 0) ? 'None' : `${i.rate}% ${RATE_WORD[i.ratePeriod]}, ${i.method === 'compound' ? `compound ${i.compounding ?? 'monthly'}` : 'simple'}`;

/**
 * Sets or removes a debt's interest, then works out what is left, the
 * interest figures and every repayment's split again.
 */
export async function updateDebtInterest(uid: string, debtId: string, input: DebtInterestInput | null): Promise<void> {
  await runTransaction(getFirebaseFirestore(), async (tx) => {
    const snap = await tx.get(debtRef(uid, debtId));
    const debt = snap.data();
    if (!debt) throw new Error('This debt no longer exists.');
    const interest = storedInterest(input, debt.startDate.toDate());
    tx.update(debtRef(uid, debtId), { interest, updatedAt: serverTimestamp() });
    const from = interestText(debt.interest);
    const to = interestText(interest);
    if (from !== to) writeDebtActivity(tx, uid, debtId, { kind: 'interest', title: 'Interest changed', changes: [{ label: 'Interest', from, to }] });
  });
  await syncDebtInterest(uid, debtId);
}

export async function deleteDebt(uid: string, debtId: string, ctx: CurrencyContext): Promise<void> {
  const activity = await getDocs(debtActivityRef(uid, debtId));
  await runDeleteDebt(debtLedgerStore(uid), { debtId, ctx, now: new Date(), uid, activityIds: activity.docs.map((d) => d.id) });
}

/** Adds an activity entry inside a write that's already running. */
export function writeDebtActivity(
  tx: Transaction,
  uid: string,
  debtId: string,
  entry: { kind: string; title: string; changes?: { label: string; from: string; to: string }[]; lines?: string[] }
): string {
  const id = crypto.randomUUID();
  tx.set(doc(collection(getFirebaseFirestore(), 'users', uid, 'debts', debtId, 'activity'), id), {
    at: Timestamp.now(),
    kind: entry.kind,
    title: entry.title,
    changes: entry.changes ?? [],
    lines: entry.lines ?? [],
    plan: null,
    undoneAt: null,
    undoOf: null,
  });
  return id;
}

export interface DebtDetailsInput {
  name: string;
  lender: string;
  priority: DebtPriority;
  notes: string;
}

const PRIORITY_WORD: Record<DebtPriority, string> = { high: 'High', medium: 'Medium', low: 'Low' };

/** Name, lender, priority and notes: no money moves. */
export async function updateDebtDetails(uid: string, debtId: string, input: Partial<DebtDetailsInput>): Promise<void> {
  await runTransaction(getFirebaseFirestore(), async (tx) => {
    const snap = await tx.get(debtRef(uid, debtId));
    const debt = snap.data();
    if (!debt) throw new Error('This debt no longer exists.');
    const changes: { label: string; from: string; to: string }[] = [];
    if (input.name !== undefined && input.name !== debt.name) changes.push({ label: 'Name', from: debt.name, to: input.name });
    if (input.lender !== undefined && input.lender !== (debt.lender ?? '')) changes.push({ label: 'Lender', from: debt.lender || 'None', to: input.lender || 'None' });
    if (input.priority !== undefined && input.priority !== debt.priority) changes.push({ label: 'Priority', from: PRIORITY_WORD[debt.priority], to: PRIORITY_WORD[input.priority] });
    const notesChanged = input.notes !== undefined && input.notes !== debt.notes;
    if (changes.length === 0 && !notesChanged) return;
    tx.update(debtRef(uid, debtId), { ...input, updatedAt: serverTimestamp() });
    // Notes are saved as you type; they don't fill the log.
    if (changes.length) writeDebtActivity(tx, uid, debtId, { kind: 'details', title: changes.length === 1 ? `${changes[0].label} changed` : 'Details changed', changes });
  });
}

export interface DebtPlanInput {
  amount: number;
  interval: 'weekly' | 'biweekly' | 'monthly' | 'yearly';
  firstPayment: Date;
  paidFrom: DebtPaidFrom | null;
  automation: 'off' | 'remind' | 'prepare';
}

export const INTERVAL_WORD: Record<DebtPlanInput['interval'], string> = { weekly: 'weekly', biweekly: 'every 2 weeks', monthly: 'monthly', yearly: 'yearly' };

export function planText(plan: FirestoreDebtPaymentPlan, format: (n: number) => string): string {
  const r = plan.type === 'recurring' ? plan.recurring : undefined;
  if (!r) return 'No plan';
  return `${format(r.amount)} ${INTERVAL_WORD[r.interval]}`;
}

/**
 * Sets or clears the payment plan. `scope: 'next'` changes only the next
 * payment (its amount and date) and leaves the plan as it is after it.
 */
export async function updateDebtPlan(
  uid: string,
  debtId: string,
  input: DebtPlanInput | null,
  scope: 'future' | 'next',
  format: (n: number) => string
): Promise<void> {
  await runTransaction(getFirebaseFirestore(), async (tx) => {
    const snap = await tx.get(debtRef(uid, debtId));
    const debt = snap.data() as Omit<FirestoreDebt, 'id'> | undefined;
    if (!debt) throw new Error('This debt no longer exists.');
    const current = debt.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
    let next: FirestoreDebtPaymentPlan;
    let title: string;
    if (scope === 'next' && current && input) {
      next = { type: 'recurring', recurring: { ...current, nextOverride: { amount: input.amount, date: Timestamp.fromDate(input.firstPayment) } } };
      title = 'Next payment changed';
    } else {
      next = input
        ? {
            type: 'recurring',
            recurring: {
              amount: input.amount,
              interval: input.interval,
              nextPaymentDate: Timestamp.fromDate(input.firstPayment),
              isActive: true,
              paidFrom: input.paidFrom,
              automation: input.automation,
              nextOverride: null,
            },
          }
        : { type: 'none' };
      title = input ? (current ? 'Payment plan changed' : 'Payment plan set') : 'Payment plan removed';
    }
    tx.update(debtRef(uid, debtId), { paymentPlan: next, updatedAt: serverTimestamp() });
    const from = planText(debt.paymentPlan, format);
    const to = scope === 'next' && input ? `${format(input.amount)} on ${input.firstPayment.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : planText(next, format);
    writeDebtActivity(tx, uid, debtId, { kind: 'plan', title, changes: from === to ? [] : [{ label: scope === 'next' ? 'Next payment' : 'Payment plan', from, to }] });
  });
  // "Everything left" scheduled repayments follow the new plan.
  await (await import('./debtSchedule')).syncScheduledLines(uid, debtId).catch(() => undefined);
}

export async function setDebtArchived(uid: string, debtId: string, archived: boolean): Promise<void> {
  await runTransaction(getFirebaseFirestore(), async (tx) => {
    tx.update(debtRef(uid, debtId), { archivedAt: archived ? serverTimestamp() : null, updatedAt: serverTimestamp() });
    writeDebtActivity(tx, uid, debtId, { kind: 'archived', title: archived ? 'Archived' : 'Restored from the archive' });
  });
}

/**
 * Forgive a debt owed to you, or record that one you owe was cancelled by
 * the other party (owner, 23 Nov 2026). The remaining amount goes to 0 and
 * the status to Forgiven or Cancelled. No wallet moves: it is not a
 * payment, so nothing appears in Transactions. Reopen with reopenDebt.
 */
export async function settleDebt(uid: string, debtId: string, input: { kind: 'forgiven' | 'cancelled'; date: Date; note: string }): Promise<void> {
  const repayments = (await getDocs(repaymentsRef(uid, debtId))).docs.map((d) => ({ ...(d.data() as FirestoreRepayment), id: d.id }));
  await runTransaction(getFirebaseFirestore(), async (tx) => {
    const snap = await tx.get(debtRef(uid, debtId));
    const debt = snap.data();
    if (!debt) throw new Error('This debt no longer exists.');
    if (debt.status === 'forgiven' || debt.status === 'cancelled') throw new Error('This debt is already settled.');
    // With interest, what is written off includes the interest added up to
    // the day it was settled; interest stops there.
    const amount = interestTermsOf(debt)
      ? debtFigures(debt, repayments.filter((r) => r.date.toDate() <= input.date), input.date).figures.currentBalance
      : (debt.currentBalance ?? 0);
    tx.update(debtRef(uid, debtId), {
      status: input.kind,
      currentBalance: 0,
      settledEvent: { kind: input.kind, amount, date: Timestamp.fromDate(input.date), note: input.note.trim(), at: Timestamp.now() },
      updatedAt: serverTimestamp(),
    });
    writeDebtActivity(tx, uid, debtId, {
      kind: input.kind,
      title: input.kind === 'forgiven' ? 'Forgiven' : 'Cancelled',
      lines: [`${Math.round(amount).toLocaleString('en-US')} ${debt.currency} written off on ${input.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`, ...(input.note.trim() ? [input.note.trim()] : [])],
    });
  });
  // Its Debt repayments lines follow: removed once settled, back when reopened.
  await (await import('./debtSchedule')).syncScheduledLines(uid, debtId).catch(() => undefined);
}

/** Reverses settleDebt: the remaining amount comes back, the status is open again. */
export async function reopenDebt(uid: string, debtId: string): Promise<void> {
  await runTransaction(getFirebaseFirestore(), async (tx) => {
    const snap = await tx.get(debtRef(uid, debtId));
    const debt = snap.data();
    if (!debt) throw new Error('This debt no longer exists.');
    const back = debt.settledEvent?.amount ?? Math.max(0, (debt.principalAmount ?? 0) - (debt.totalRepaid ?? 0));
    tx.update(debtRef(uid, debtId), { status: 'active', currentBalance: back, settledEvent: null, updatedAt: serverTimestamp() });
    writeDebtActivity(tx, uid, debtId, { kind: 'reopened', title: 'Reopened', lines: [`${Math.round(back).toLocaleString('en-US')} ${debt.currency} open again`] });
  });
  // Its Debt repayments lines follow: removed once settled, back when reopened.
  await (await import('./debtSchedule')).syncScheduledLines(uid, debtId).catch(() => undefined);
}

/** Who owes whom: set once, when the debt is created. */
export async function setDebtDirection(uid: string, debtId: string, direction: 'owe' | 'owed'): Promise<void> {
  await runTransaction(getFirebaseFirestore(), async (tx) => {
    tx.update(debtRef(uid, debtId), { direction, updatedAt: serverTimestamp() });
  });
}

/**
 * "Skip this one" (D07R): the next repeating payment does not happen; the
 * plan carries on from the one after. Returns what it replaced, for Undo.
 */
export async function skipNextPayment(uid: string, debtId: string): Promise<{ nextPaymentDate: Timestamp; nextOverride: { amount: number; date: Timestamp } | null }> {
  const { addInterval } = await import('./aggregation');
  return runTransaction(getFirebaseFirestore(), async (tx) => {
    const snap = await tx.get(debtRef(uid, debtId));
    const debt = snap.data() as Omit<FirestoreDebt, 'id'> | undefined;
    const current = debt?.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
    if (!debt || !current || !current.isActive) throw new Error('This debt has no repeating payment to skip.');
    const before = { nextPaymentDate: current.nextPaymentDate, nextOverride: current.nextOverride ?? null };
    const skipped = current.nextOverride ? current.nextOverride.date.toDate() : current.nextPaymentDate.toDate();
    const next = addInterval(current.nextPaymentDate.toDate(), current.interval);
    tx.update(debtRef(uid, debtId), {
      paymentPlan: { type: 'recurring', recurring: { ...current, nextPaymentDate: Timestamp.fromDate(next), nextOverride: null } },
      updatedAt: serverTimestamp(),
    });
    const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    writeDebtActivity(tx, uid, debtId, { kind: 'plan', title: 'Payment skipped', lines: [`The payment on ${day(skipped)} was skipped. Next one on ${day(next)}.`] });
    return before;
  }).then(async (before) => {
    await (await import('./debtSchedule')).syncScheduledLines(uid, debtId).catch(() => undefined);
    return before;
  });
}

/** Undo for "Skip this one": the next payment back as it was. */
export async function restoreNextPayment(uid: string, debtId: string, before: { nextPaymentDate: Timestamp; nextOverride: { amount: number; date: Timestamp } | null }): Promise<void> {
  await runTransaction(getFirebaseFirestore(), async (tx) => {
    const snap = await tx.get(debtRef(uid, debtId));
    const debt = snap.data() as Omit<FirestoreDebt, 'id'> | undefined;
    const current = debt?.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
    if (!debt || !current) throw new Error('The repeating payment has changed since.');
    tx.update(debtRef(uid, debtId), { paymentPlan: { type: 'recurring', recurring: { ...current, ...before } }, updatedAt: serverTimestamp() });
    writeDebtActivity(tx, uid, debtId, { kind: 'plan', title: 'Skip undone' });
  });
  await (await import('./debtSchedule')).syncScheduledLines(uid, debtId).catch(() => undefined);
}

/** A repayment's note (D08R, "Edit note"). */
export async function updateRepaymentNote(uid: string, debtId: string, repaymentId: string, note: string): Promise<void> {
  const { updateDoc } = await import('firebase/firestore');
  await updateDoc(doc(repaymentsRef(uid, debtId), repaymentId), { notes: note.trim() });
}
