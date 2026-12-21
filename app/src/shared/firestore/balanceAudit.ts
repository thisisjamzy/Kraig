// The balance audit's pure part (moved out of reconciliation.ts on 21 Dec
// 2026 so the Dredda transfer's health check can use it without Firebase):
// each wallet's balance worked out again from its starting balance, every
// transaction and transfer that touched it, and its balance adjustments,
// next to the stored one. reconciliation.ts reads Firestore and re-exports
// all of this.
//
// Pure.

import type { FirestoreAccount, FirestoreTransaction, FirestoreTransfer } from './types';
import { countsInFigures } from './types';

export interface AccountAudit {
  accountId: string;
  name: string;
  currency: string;
  archived: boolean;
  startingBalance: number;
  // Balance changes made outside any entry (reconciliations, clearing
  // the unaccounted balance), see FirestoreAccount.balanceAdjustments.
  adjustments: number;
  storedBalance: number;
  expectedBalance: number;
  // expectedBalance - storedBalance, rounded, zeroed out under EPSILON so
  // ordinary floating-point noise never reads as a real mismatch.
  difference: number;
  transactionCount: number;
  transferCount: number;
  // The reconciled figure is negative — not itself a bug in the audit, but
  // exactly the "expenses this account couldn't actually cover" signal the
  // household asked this feature to surface, see applyBalanceCorrections's
  // header.
  goesNegative: boolean;
}

// A transaction/transfer referencing an accountId that doesn't match any
// account this uid currently has — the one case a plain per-account balance
// comparison above can never surface: the entry doesn't just make some
// account's balance wrong, it's invisible to every account's math entirely
// (bump() below has nowhere to attribute its delta), so a mis-typed or
// stale accountId from a migration/import would otherwise pass a "no
// mismatches" audit silently. `role` distinguishes which side of a transfer
// is the dangling reference — a transfer can have one orphaned side and one
// valid side.
export interface OrphanedEntry {
  kind: 'transaction' | 'transfer';
  id: string;
  description: string;
  amount: number;
  accountId: string;
  role: 'account' | 'from' | 'to';
}

export interface BalanceAudit {
  accounts: AccountAudit[];
  orphaned: OrphanedEntry[];
  // Reconciled before balanceAdjustments existed: what was reconciled
  // can't be told apart from a fault any more, so the stored balance is
  // taken as right (saveBalanceBaselines writes that once).
  needsBaseline: string[];
}

export const EPSILON = 0.005;

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export type AuditTransaction = Pick<FirestoreTransaction, 'id' | 'accountId' | 'amount' | 'direction' | 'description'> & {
  signedAmount?: number;
  excluded?: boolean;
  isFrozenSavings?: boolean;
};
export type AuditTransfer = Pick<FirestoreTransfer, 'id' | 'fromAccountId' | 'toAccountId' | 'amount' | 'description'> & { charges?: number };

/** The audit itself, on records already read (pure, for the tests). */
export function computeAudit(
  accountDocs: FirestoreAccount[],
  transactions: AuditTransaction[],
  transfers: AuditTransfer[],
  reconciled: Set<string>,
  /** Every wallet id there is, when auditing only some of them. */
  knownIds: Set<string> = new Set(accountDocs.map((a) => a.id))
): BalanceAudit {
  const knownAccountIds = knownIds;
  const orphaned: OrphanedEntry[] = [];

  const deltas = new Map<string, number>();
  const counts = new Map<string, { tx: number; tr: number }>();
  function bump(accountId: string | undefined, delta: number, kind: 'tx' | 'tr') {
    if (!accountId) return;
    deltas.set(accountId, (deltas.get(accountId) ?? 0) + delta);
    const entry = counts.get(accountId) ?? { tx: 0, tr: 0 };
    entry[kind] += 1;
    counts.set(accountId, entry);
  }

  transactions.forEach((t) => {
    // An excluded transaction (a debt changed to record only) had its
    // balance effect reversed when it was excluded.
    if (!countsInFigures(t)) return;
    // Frozen savings only ever set money aside (lockedAmount), they never
    // changed currentBalance (aggregation.ts's writeTransactionContribution).
    if (t.isFrozenSavings) return;
    // signedAmount is written alongside every transaction by
    // aggregation.ts, but fall back to deriving it the same way for any
    // doc old enough (or written by a path) to lack it.
    const signedAmount = t.signedAmount ?? (t.direction === 'Inflow' ? t.amount : -t.amount);
    if (!knownAccountIds.has(t.accountId)) {
      orphaned.push({
        kind: 'transaction',
        id: t.id,
        description: t.description ?? '',
        amount: t.amount,
        accountId: t.accountId,
        role: 'account',
      });
    }
    bump(t.accountId, signedAmount, 'tx');
  });

  transfers.forEach((t) => {
    const charges = t.charges ?? 0;
    if (!knownAccountIds.has(t.fromAccountId)) {
      orphaned.push({
        kind: 'transfer',
        id: t.id,
        description: t.description ?? '',
        amount: t.amount,
        accountId: t.fromAccountId,
        role: 'from',
      });
    }
    if (!knownAccountIds.has(t.toAccountId)) {
      orphaned.push({
        kind: 'transfer',
        id: t.id,
        description: t.description ?? '',
        amount: t.amount,
        accountId: t.toAccountId,
        role: 'to',
      });
    }
    bump(t.fromAccountId, -(t.amount + charges), 'tr');
    bump(t.toAccountId, t.amount, 'tr');
  });

  const needsBaseline: string[] = [];
  const accounts = accountDocs.map((account) => {
    const delta = deltas.get(account.id) ?? 0;
    const storedBalance = round2(account.currentBalance);
    const legacy = account.balanceAdjustments === undefined && (reconciled.has(account.id) || Boolean(account.isSystemWallet));
    if (legacy) needsBaseline.push(account.id);
    const adjustments = round2(legacy ? storedBalance - account.startingBalance - delta : (account.balanceAdjustments ?? 0));
    const expectedBalance = round2(account.startingBalance + delta + adjustments);
    const rawDifference = round2(expectedBalance - storedBalance);
    const entry = counts.get(account.id) ?? { tx: 0, tr: 0 };
    return {
      accountId: account.id,
      name: account.name,
      currency: account.currency,
      archived: account.archived,
      startingBalance: account.startingBalance,
      adjustments,
      storedBalance,
      expectedBalance,
      difference: Math.abs(rawDifference) < EPSILON ? 0 : rawDifference,
      transactionCount: entry.tx,
      transferCount: entry.tr,
      goesNegative: expectedBalance < -EPSILON,
    };
  });

  return { accounts, orphaned, needsBaseline };
}
