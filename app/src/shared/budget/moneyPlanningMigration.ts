// The money planning migration (brief revision 4: 3.1, 3.3, 4.1, 4.3, 5.1),
// worked out as a plan before anything is written. Pure: the script
// (scripts/migrateMoneyPlanning.ts) loads the documents, prints this plan's
// counts on a dry run, and writes it only with --apply, which waits for
// the owner's go-ahead. Tested in test/moneyPlanningMigration.test.ts.
//
//   1. Income lines: each Income basket item becomes an incomeLines doc with
//      the same id (so every funding entry still resolves). Debt financing
//      items are loans, not income: they are not copied.
//   2. Loans: every funding entry on a debt's old line becomes { debtId },
//      and the debt gets fundingMovedAt.
//   3. Old Income baskets are archived, never deleted.
//   4. Transfer basket items are read as recorded moves for their month
//      (counted; nothing is changed).
//   5. Plan a transfer records (Transfer items in a loan's transfer basket):
//      one into a savings wallet becomes a goal source (loan); any other a
//      planned move. Counted for the owner; converted in Phase 2 with them.
//   6. Savings baskets with a target and deadline, and wallets with a locked
//      amount, are offered as goals once, never converted silently.

import { basketRepeats } from './flow';
import { kindFromLegacy } from '@/src/viewmodels/incomeLines';

type Doc = Record<string, unknown> & { id: string };

export interface MigrationInput {
  baskets: Doc[];
  /** Line items by basket id. */
  items: Record<string, Doc[]>;
  debts: Doc[];
  accounts: Doc[];
  /** Ids already in incomeLines (a rerun skips them). */
  existingIncomeLineIds: Set<string>;
}

export interface FundingRewrite {
  bucketId: string;
  itemId: string;
  /** Field paths and their new values. */
  set: Record<string, unknown>;
  entries: number;
}

export interface MigrationPlan {
  incomeLines: { id: string; bucketId: string; data: Record<string, unknown> }[];
  skippedDebtFinancing: number;
  alreadyMigrated: number;
  debtsMoved: { debtId: string; lineId: string }[];
  fundingRewrites: FundingRewrite[];
  incomeBasketsToArchive: string[];
  transferBasketItems: number;
  planATransfer: { toSavings: number; other: number };
  savingsBasketsToOffer: { id: string; name: string }[];
  lockedWalletsToOffer: { id: string; name: string; lockedAmount: number }[];
}

const SAVINGS_ACCOUNT_TYPE = 'Savings Account';

function rewriteList(list: unknown, lineToDebt: Map<string, string>): { list: unknown[]; changed: number } | null {
  if (!Array.isArray(list)) return null;
  let changed = 0;
  const out = list.map((e) => {
    const lineId = (e as { lineId?: string })?.lineId;
    const debtId = lineId ? lineToDebt.get(lineId) : undefined;
    if (!debtId) return e;
    changed += 1;
    return { debtId, amount: (e as { amount?: number | null }).amount ?? null };
  });
  return changed ? { list: out, changed } : null;
}

export function planMoneyPlanningMigration(input: MigrationInput): MigrationPlan {
  const incomeBaskets = input.baskets.filter((b) => b.type === 'Income');
  const plan: MigrationPlan = {
    incomeLines: [],
    skippedDebtFinancing: 0,
    alreadyMigrated: 0,
    debtsMoved: [],
    fundingRewrites: [],
    incomeBasketsToArchive: incomeBaskets.filter((b) => !b.archived).map((b) => b.id),
    transferBasketItems: 0,
    planATransfer: { toSavings: 0, other: 0 },
    savingsBasketsToOffer: [],
    lockedWalletsToOffer: [],
  };

  // 1. Income lines.
  for (const b of incomeBaskets) {
    for (const it of input.items[b.id] ?? []) {
      const kind = kindFromLegacy(String(it.name ?? ''), it.incomeSubtype as string | null);
      if (!kind) {
        plan.skippedDebtFinancing += 1;
        continue;
      }
      if (input.existingIncomeLineIds.has(it.id)) {
        plan.alreadyMigrated += 1;
        continue;
      }
      // No repeat of its own: its basket's schedule (a one-off basket gives
      // a one-off line, due on the item's date), never a blanket Monthly.
      const freq = (it.recurrence as { frequency?: string } | null)?.frequency ?? legacyCadence(b);
      plan.incomeLines.push({
        id: it.id,
        bucketId: b.id,
        data: {
          name: it.name,
          kind,
          mode: it.incomeMode === 'trickle' ? 'trickle' : 'lump_sum',
          amount: it.amount ?? 0,
          cadence: freq,
          expectedOn: it.dueDate ?? null,
          walletId: it.accountId ?? null,
          currency: it.currency ?? b.currency ?? null,
          legacyBucketId: b.id,
          archived: Boolean(it.archived || b.archived),
        },
      });
    }
  }

  // 2. Loans: lines tied to a debt.
  const lineToDebt = new Map<string, string>();
  for (const d of input.debts) {
    if (typeof d.incomeLineId === 'string' && d.incomeLineId && !d.fundingMovedAt) {
      lineToDebt.set(d.incomeLineId, d.id);
      plan.debtsMoved.push({ debtId: d.id, lineId: d.incomeLineId });
    }
  }
  for (const b of input.baskets) {
    if (b.type === 'Income') continue;
    for (const it of input.items[b.id] ?? []) {
      const set: Record<string, unknown> = {};
      let entries = 0;
      const own = rewriteList(it.funding, lineToDebt);
      if (own) {
        set.funding = own.list;
        entries += own.changed;
      }
      for (const [month, list] of Object.entries((it.fundingOverrides as Record<string, unknown>) ?? {})) {
        const r = rewriteList(list, lineToDebt);
        if (r) {
          set[`fundingOverrides.${month}`] = r.list;
          entries += r.changed;
        }
      }
      for (const [month, change] of Object.entries((it.changesFrom as Record<string, { funding?: unknown }>) ?? {})) {
        const r = rewriteList(change?.funding, lineToDebt);
        if (r) {
          set[`changesFrom.${month}.funding`] = r.list;
          entries += r.changed;
        }
      }
      if (entries) plan.fundingRewrites.push({ bucketId: b.id, itemId: it.id, set, entries });
    }
  }

  // 4 and 5. Transfer baskets.
  const savingsWallets = new Set(input.accounts.filter((a) => a.type === SAVINGS_ACCOUNT_TYPE).map((a) => a.id));
  for (const b of input.baskets.filter((x) => x.type === 'Transfer')) {
    const fromLoan = Boolean(b.defaultDebtId) || (typeof b.defaultLineId === 'string' && lineToDebt.has(b.defaultLineId));
    for (const it of input.items[b.id] ?? []) {
      if (!fromLoan) plan.transferBasketItems += 1;
      else if (savingsWallets.has(String(it.toAccountId ?? ''))) plan.planATransfer.toSavings += 1;
      else plan.planATransfer.other += 1;
    }
  }

  // 6. Savings to offer as goals.
  plan.savingsBasketsToOffer = input.baskets
    .filter((b) => b.type === 'Savings' && !b.archived && typeof b.targetAmount === 'number' && b.targetAmount > 0 && b.deadline)
    .map((b) => ({ id: b.id, name: String(b.name ?? '') }));
  plan.lockedWalletsToOffer = input.accounts
    .filter((a) => !a.archived && typeof a.lockedAmount === 'number' && a.lockedAmount > 0)
    .map((a) => ({ id: a.id, name: String(a.name ?? ''), lockedAmount: a.lockedAmount as number }));
  return plan;
}

/** The counts the dry run prints and the report quotes. */
export function migrationCounts(plan: MigrationPlan): Record<string, number> {
  return {
    'Income lines to copy': plan.incomeLines.length,
    'Income lines already copied': plan.alreadyMigrated,
    'Debt financing lines (loans, not copied)': plan.skippedDebtFinancing,
    'Loans whose funding moves to { debtId }': plan.debtsMoved.length,
    'Items with funding entries rewritten': plan.fundingRewrites.length,
    'Funding entries rewritten': plan.fundingRewrites.reduce((s, r) => s + r.entries, 0),
    'Income baskets to archive': plan.incomeBasketsToArchive.length,
    'Transfer basket items read as moves': plan.transferBasketItems,
    'Plan a transfer records into savings (goal sources)': plan.planATransfer.toSavings,
    'Plan a transfer records to other wallets (moves)': plan.planATransfer.other,
    'Savings baskets to offer as goals': plan.savingsBasketsToOffer.length,
    'Wallets with a locked amount to offer as goals': plan.lockedWalletsToOffer.length,
  };
}

/** An old income item with no repeat of its own repeats as its basket does (flow.ts basketRepeats). */
export function legacyCadence(basket: { readonly [key: string]: unknown }): 'Once' | 'Monthly' {
  const repeats = basket.repeats === 'once' || basket.repeats === 'monthly' ? basket.repeats : null;
  return basketRepeats({ repeats, kind: basket.kind === 'Fixed' ? 'Fixed' : 'Variable' }) === 'once' ? 'Once' : 'Monthly';
}
