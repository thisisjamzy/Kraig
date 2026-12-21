'use client';

// Client-side balance audit — recomputes each account's currentBalance from
// scratch (startingBalance + every transaction and transfer that actually
// touched it) and compares that against the live, incrementally-maintained
// currentBalance field (aggregation.ts). The two are supposed to always
// agree — aggregation.ts keeps currentBalance in lockstep with every write
// the live app itself makes, in a single Firestore transaction alongside
// the transaction/transfer doc, regardless of what date the entry is
// backdated to (a July 3rd income logged after July 4-30 already exist
// still lands as a plain +amount to currentBalance, order never matters).
// What CAN drift the two apart is anything that ever wrote a transaction or
// transfer document without going through aggregation.ts at all — a
// one-off Firestore Console edit, a script run directly against
// production, a bug in a past version of the app — leaving currentBalance
// stuck at whatever it was, silently wrong from then on with nothing in
// the UI ever surfacing it. This is the user-triggered "make sure the
// numbers still add up" check for exactly that: nothing here runs
// automatically or patches anything on its own, it only ever computes and
// reports — applying a fix is a separate, explicit step
// (src/logic/reconcileBalances/useLogic.ts calls applyBalanceCorrections
// only after the household has reviewed the results).
//
// Reconciling (src/shared/firestore/unaccountedBalance.ts) sets each
// wallet to the balance the household reports and moves the gap into the
// Unjustified wallet, with no transaction or transfer behind either
// change; clearing the unaccounted balance zeroes that wallet the same
// way. Each such change is kept on the account as balanceAdjustments and
// counted here, so the audit agrees with a reconciliation instead of
// proposing to put the unaccounted money back into the wallets.
//
// Mirrors scripts/lib/recomputeStats.ts's account-balance formula, with one
// correction: that script's transfer loop only subtracts a transfer's
// `amount` from fromAccountId, forgetting `charges` (see its own
// balanceDeltas loop) — aggregation.ts's createTransferWithAggregation
// debits fromAccountId by `amount + charges`, so this audit does too, or a
// wallet with any charged transfer would show a permanent phantom
// mismatch.

import { getDocs, query, where, writeBatch } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { accountsRef, accountRef, reconciliationsRef, transactionsRef, transfersRef } from './refs';
import type { FirestoreAccount } from './types';
import { computeAudit, round2, type AuditTransaction, type AuditTransfer, type BalanceAudit } from './balanceAudit';

export { computeAudit, type AccountAudit, type BalanceAudit, type OrphanedEntry } from './balanceAudit';

/**
 * Reads every account, transaction, and transfer this uid owns. Returns one
 * AccountAudit row per account (mismatched or not — the caller decides what
 * to show/highlight) plus any transaction/transfer whose accountId doesn't
 * resolve to a real account at all. Read-only: never writes anything.
 */
export async function auditAccountBalances(uid: string): Promise<BalanceAudit> {
  const [accountsSnap, txSnap, trSnap, recSnap] = await Promise.all([
    getDocs(accountsRef(uid)),
    getDocs(transactionsRef(uid)),
    getDocs(transfersRef(uid)),
    getDocs(reconciliationsRef(uid)),
  ]);
  const reconciled = new Set<string>();
  recSnap.forEach((doc) => Object.keys(doc.data().reportedBalances ?? {}).forEach((id) => reconciled.add(id)));
  return computeAudit(
    accountsSnap.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as FirestoreAccount),
    txSnap.docs.map((doc) => ({ ...doc.data(), id: doc.id })),
    trSnap.docs.map((doc) => ({ ...doc.data(), id: doc.id })),
    reconciled
  );
}

export interface WalletRecords {
  account: FirestoreAccount;
  transactions: (AuditTransaction & { date: Date })[];
  transfers: (AuditTransfer & { date: Date })[];
  checks: { performedAt: Date; reportedBalances: Record<string, number>; ledgerBalancesAtTime: Record<string, number>; adjustments?: Record<string, number> }[];
  audit: BalanceAudit;
}

/**
 * One wallet's audit: only its own transactions and transfers are read
 * (three queries, not the whole ledger), checked the same way as the full
 * audit, with everything the wallet page's window statement needs.
 */
export async function auditWallet(uid: string, walletId: string): Promise<WalletRecords> {
  const [accountsSnap, txSnap, outSnap, inSnap, recSnap] = await Promise.all([
    getDocs(accountsRef(uid)),
    getDocs(query(transactionsRef(uid), where('accountId', '==', walletId))),
    getDocs(query(transfersRef(uid), where('fromAccountId', '==', walletId))),
    getDocs(query(transfersRef(uid), where('toAccountId', '==', walletId))),
    getDocs(reconciliationsRef(uid)),
  ]);
  const accounts = accountsSnap.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as FirestoreAccount);
  const account = accounts.find((a) => a.id === walletId);
  if (!account) throw new Error('This wallet no longer exists.');
  const transactions = txSnap.docs.map((doc) => ({ ...doc.data(), id: doc.id, date: doc.data().date.toDate() }));
  // A transfer from the wallet to itself would be read twice.
  const seen = new Set<string>();
  const transfers = [...outSnap.docs, ...inSnap.docs]
    .filter((doc) => (seen.has(doc.id) ? false : (seen.add(doc.id), true)))
    .map((doc) => ({ ...doc.data(), id: doc.id, date: doc.data().date.toDate() }));
  const checks = recSnap.docs.map((doc) => {
    const r = doc.data();
    return { performedAt: r.performedAt.toDate(), reportedBalances: r.reportedBalances ?? {}, ledgerBalancesAtTime: r.ledgerBalancesAtTime ?? {}, adjustments: r.adjustments };
  });
  const reconciled = new Set(checks.some((c) => walletId in c.reportedBalances) ? [walletId] : []);
  const audit = computeAudit([account], transactions, transfers, reconciled, new Set(accounts.map((a) => a.id)));
  return { account, transactions, transfers, checks, audit };
}


/**
 * The once-only start of balanceAdjustments for wallets reconciled before
 * it existed (BalanceAudit.needsBaseline): the adjustments that make the
 * audit agree with the balance stored now.
 */
export async function saveBalanceBaselines(uid: string, audit: BalanceAudit): Promise<void> {
  if (audit.needsBaseline.length === 0) return;
  const batch = writeBatch(getFirebaseFirestore());
  for (const row of audit.accounts) {
    if (audit.needsBaseline.includes(row.accountId)) batch.update(accountRef(uid, row.accountId), { balanceAdjustments: row.adjustments });
  }
  await batch.commit();
}

/**
 * The balanceAdjustments each wallet needs so the audit agrees with the
 * balance it is about to be set to (a reconciliation's reported figure,
 * or 0 when the unaccounted balance is cleared): whatever the entries
 * don't explain is, from now on, a deliberate change and not a fault.
 */
export function adjustmentsFor(audit: BalanceAudit, newBalances: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of audit.accounts) {
    const next = newBalances[row.accountId];
    if (next === undefined) continue;
    out[row.accountId] = round2(row.adjustments + next - row.expectedBalance);
  }
  return out;
}

/**
 * Writes the audited expectedBalance to each given account's currentBalance
 * in one batch. Only ever called with rows the household explicitly
 * selected after reviewing auditAccountBalances' output — see
 * src/logic/reconcileBalances/useLogic.ts.
 */
export async function applyBalanceCorrections(
  uid: string,
  corrections: { accountId: string; expectedBalance: number }[]
): Promise<void> {
  if (corrections.length === 0) return;
  const db = getFirebaseFirestore();
  const batch = writeBatch(db);
  for (const correction of corrections) {
    batch.update(accountRef(uid, correction.accountId), { currentBalance: correction.expectedBalance });
  }
  await batch.commit();
}
