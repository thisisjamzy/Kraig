// Applying a reviewed Money file (brief 3 Dec 2026, data workflow, 5,
// Money). Unlike the Time import, Money records can't be written in
// batches: a transaction moves wallet balances and monthly figures in its
// own transaction (aggregation.ts), and a basket item's plan change has its
// own rules (bucketBudget.ts). So the ticked rows become steps, parents
// first, applied one at a time through the same functions the app's own
// forms call. Each step keeps what Undo needs: the id it created, or the
// values it replaced. Undo runs the steps backwards with the inverse call.
//
// buildMoneySteps is pure. runMoneySteps and undoMoneySteps take the
// writes as `io`, so tests run them without Firestore.

import type { FirestoreBucketLineItem, FirestoreTransaction, FirestoreTransfer, ItemKind } from '@/src/shared/firestore/types';
import { planFor } from '@/src/shared/budget/itemLife';
import { fromWord, ITEM_KIND_WORDS } from './schema/money';
import { localParts } from './dateTime';
import { monthBefore, type MoneyLive, type MoneyReview, type MoneyRow, type Ref } from './moneyImport';
import { UNACCOUNTED_ID } from './moneyExport';

export interface MoneyApplyChoices {
  /** Row key → ticked. Absent: the review's starting selection. */
  ticked: Record<string, boolean>;
  /** Conflict rows: per field, keep Dreda's value or take the file's (default). */
  conflictPick: Record<string, Record<string, 'dreda' | 'file'>>;
}
export const NO_MONEY_APPLY_CHOICES: MoneyApplyChoices = { ticked: {}, conflictPick: {} };

/** A parent: an existing id, or the id a step before it creates. */
export type StepRef = { id: string } | { step: string } | null;

export type MoneyStep = { key: string; row: number; sheet: MoneyRow['sheet']; label: string } & (
  | { op: 'createCategory'; name: string; type: 'Expense' | 'Income' | 'Savings' }
  | { op: 'updateCategory'; id: string; patch: Record<string, unknown>; before: Record<string, unknown> }
  | { op: 'archiveCategory'; id: string }
  | { op: 'createBasket'; name: string; type: 'Expense' | 'Income' | 'Savings' | 'Transfer'; kind: 'Fixed' | 'Variable'; month: string | null }
  | { op: 'updateBasket'; id: string; patch: Record<string, unknown>; before: Record<string, unknown> }
  | { op: 'archiveBasket'; id: string }
  | { op: 'createItem'; basket: StepRef; category: StepRef; name: string; amount: number; dueDay: number | null; kind: ItemKind | null; note: string; activeFrom: string; type: 'Expense' | 'Income' | 'Savings' | 'Transfer'; recurring: boolean; basketKind: 'Fixed' | 'Variable' }
  | { op: 'updateItem'; id: string; bucketId: string; patch: Record<string, unknown>; before: Record<string, unknown>; category?: StepRef }
  | { op: 'planItem'; id: string; bucketId: string; month: string; change: { amount?: number; dueDay?: number; itemKind?: ItemKind }; current: { amount: number; dueDay: number | null; kind: ItemKind | null; recurring: boolean }; before: Record<string, unknown> }
  | { op: 'retireItem'; id: string; bucketId: string; lastMonth: string }
  | { op: 'deleteItem'; id: string; bucketId: string; saved: Record<string, unknown> }
  | { op: 'createDebt'; person: string; amount: number; direction: 'owe' | 'owed'; due: string | null; notes: string }
  | { op: 'updateDebt'; id: string; patch: { name?: string; notes?: string }; before: { name?: string; notes?: string } }
  | { op: 'deleteDebt'; id: string }
  | { op: 'createTransaction'; id: string; tx: TxValues }
  | { op: 'updateTransaction'; id: string; tx: TxValues; before: TxValues }
  | { op: 'deleteTransaction'; id: string; before: TxValues }
  | { op: 'createTransfer'; id: string; tr: TransferValues }
  | { op: 'updateTransfer'; id: string; tr: TransferValues; before: TransferValues }
  | { op: 'deleteTransfer'; id: string; before: TransferValues }
);

/** A transaction as the write functions take it (dates as yyyy-mm-dd and HH:mm, so the log stays plain data). */
export interface TxValues {
  day: string;
  /** null: the time it is applied (a new row), or the stored clock (an edit). */
  time: string | null;
  type: string;
  description: string;
  wallet: StepRef;
  category: StepRef;
  /** undefined: leave the link alone. */
  item?: { bucket: StepRef; item: StepRef } | null;
  amount: number;
}
export interface TransferValues {
  day: string;
  time: string | null;
  description: string;
  from: StepRef;
  to: StepRef;
  amount: number;
  charges: number;
  kind: string;
  item?: { bucket: StepRef; item: StepRef } | null;
}

export interface MoneySummary {
  steps: number;
  created: number;
  updated: number;
  archived: number;
  retired: number;
  deleted: number;
  /** Ticked rows that point at a new record whose row isn't ticked. */
  waiting: { row: number; label: string; reason: string }[];
}

const toMinutes = (hhmm: string | null) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null);
export { toMinutes };

/** The ticked rows become steps, parents first. */
export function buildMoneySteps(review: MoneyReview, live: MoneyLive, choices: MoneyApplyChoices = NO_MONEY_APPLY_CHOICES, newId: () => string = () => crypto.randomUUID()): { steps: MoneyStep[]; summary: MoneySummary } {
  const tz = review.timeZone;
  const ticked = (r: MoneyRow) => r.selectable && (choices.ticked[r.key] ?? r.selected);
  const rows = review.rows.filter(ticked);
  const created = new Map<string, string>(); // row key → step key that creates it
  const steps: MoneyStep[] = [];
  const summary: MoneySummary = { steps: 0, created: 0, updated: 0, archived: 0, retired: 0, deleted: 0, waiting: [] };

  const values = (r: MoneyRow) => {
    const pick = choices.conflictPick[r.key] ?? {};
    return Object.fromEntries(Object.entries(r.values).filter(([k]) => pick[k] !== 'dreda'));
  };
  const head = (r: MoneyRow) => ({ key: r.key, row: r.rowNumber, sheet: r.sheet, label: r.label });
  const stepRef = (ref: Ref | null | undefined, r: MoneyRow, what: string): StepRef | 'waiting' => {
    if (!ref) return null;
    if ('id' in ref) return { id: ref.id };
    const step = created.get(ref.newKey);
    if (step) return { step };
    const parent = review.rows.find((x) => x.key === ref.newKey);
    summary.waiting.push({ row: r.rowNumber, label: r.label, reason: `its ${what} (${parent?.label ?? 'new'}, row ${parent?.rowNumber ?? '?'}) is not ticked` });
    return 'waiting';
  };
  const num = (v: string | undefined) => (v === undefined || v === '' ? null : Number(v));

  // The order MONEY_EDITABLE applies in: categories, baskets, items, debts, transactions.
  const order: MoneyRow['sheet'][] = ['categories', 'baskets', 'items', 'debts', 'transactions'];
  for (const sheet of order) {
    for (const r of rows.filter((x) => x.sheet === sheet)) {
      const v = values(r);
      const h = head(r);
      if (sheet === 'categories') {
        if (r.creates && !r.target) {
          steps.push({ ...h, op: 'createCategory', name: v.name, type: v.type as 'Expense' });
          created.set(r.key, r.key);
        } else if (r.target) {
          const c = live.categories.find((x) => x.id === r.target!.id)!;
          const patch: Record<string, unknown> = {};
          if (v.name !== undefined) patch.name = v.name;
          if (v.type !== undefined) patch.transactionType = v.type;
          if (Object.keys(patch).length) steps.push({ ...h, op: 'updateCategory', id: c.id, patch, before: { name: c.name, transactionType: c.transactionType } });
          if (r.action === 'Archive') steps.push({ ...h, key: `${r.key}:archive`, op: 'archiveCategory', id: c.id });
        }
      } else if (sheet === 'baskets') {
        if (r.creates && !r.target) {
          steps.push({ ...h, op: 'createBasket', name: v.name, type: (v.type || 'Expense') as 'Expense', kind: (v.kind || 'Variable') as 'Variable', month: v.month || null });
          created.set(r.key, r.key);
        } else if (r.target) {
          const b = live.buckets.find((x) => x.id === r.target!.id)!;
          const patch: Record<string, unknown> = {};
          const before: Record<string, unknown> = {};
          if (v.name !== undefined) {
            patch.name = v.name;
            before.name = b.name;
          }
          if (v.type !== undefined) {
            patch.type = v.type;
            before.type = b.type ?? null;
          }
          if (v.kind !== undefined) {
            patch.kind = v.kind;
            before.kind = b.kind ?? null;
          }
          if (v.month !== undefined) {
            patch.startMonth = v.month || null;
            before.startMonth = b.startMonth ?? null;
          }
          if (Object.keys(patch).length) steps.push({ ...h, op: 'updateBasket', id: b.id, patch, before });
          if (r.action === 'Archive') steps.push({ ...h, key: `${r.key}:archive`, op: 'archiveBasket', id: b.id });
        }
      } else if (sheet === 'items') {
        if (r.creates && !r.target) {
          const basket = stepRef(r.links.basket, r, 'basket');
          const category = stepRef(r.links.category, r, 'category');
          if (basket === 'waiting' || category === 'waiting' || !basket) continue;
          const b = 'id' in basket ? live.buckets.find((x) => x.id === basket.id) : undefined;
          const newBasket = 'step' in basket ? review.rows.find((x) => x.key === basket.step) : undefined;
          const type = (b?.type ?? newBasket?.values.type ?? 'Expense') as 'Expense';
          const repeatsOnce = b ? b.repeats === 'once' : Boolean(newBasket?.values.month);
          steps.push({
            ...h, op: 'createItem', basket, category, name: v.name, amount: Number(v.amount), dueDay: num(v.dueDay), kind: (fromWord(ITEM_KIND_WORDS, v.kind ?? '') as ItemKind | null) ?? null,
            note: v.note ?? '', activeFrom: r.appliesFrom ?? review.appliesFrom, type, recurring: !repeatsOnce, basketKind: (b?.kind ?? newBasket?.values.kind ?? 'Variable') as 'Variable',
          });
          created.set(r.key, r.key);
        } else if (r.target) {
          const i = live.items.find((x) => x.id === r.target!.id)!;
          const patch: Record<string, unknown> = {};
          const before: Record<string, unknown> = {};
          if (v.name !== undefined) {
            patch.name = v.name;
            before.name = i.name;
          }
          if (v.note !== undefined) {
            patch.notes = v.note;
            before.notes = i.notes ?? '';
          }
          let category: StepRef | undefined;
          if (r.changes.some((c) => c.key === 'category')) {
            const c = stepRef(r.links.category, r, 'category');
            if (c === 'waiting') continue;
            category = c;
            before.categoryId = i.categoryId ?? null;
          }
          if (Object.keys(patch).length || category !== undefined) steps.push({ ...h, op: 'updateItem', id: i.id, bucketId: i.goalId, patch, before, ...(category !== undefined ? { category } : {}) });
          const change: { amount?: number; dueDay?: number; itemKind?: ItemKind } = {};
          if (v.amount !== undefined) change.amount = Number(v.amount);
          if (v.dueDay) change.dueDay = Number(v.dueDay);
          if (v.kind) change.itemKind = fromWord(ITEM_KIND_WORDS, v.kind) as ItemKind;
          const month = r.appliesFrom ?? review.appliesFrom;
          if (Object.keys(change).length) {
            const plan = planFor(i, month);
            const recurring = Boolean(i.recurrence?.frequency && i.recurrence.frequency !== 'Once');
            steps.push({
              ...h, key: `${r.key}:plan`, op: 'planItem', id: i.id, bucketId: i.goalId, month, change,
              current: { amount: plan.amount, dueDay: plan.dueDay, kind: plan.kind, recurring },
              before: recurring
                ? { [`changesFrom.${month}`]: i.changesFrom?.[month] ?? null, [`monthOverrides.${month}`]: i.monthOverrides?.[month] ?? null }
                : { amount: i.amount, itemKind: i.itemKind ?? null, dueDate: i.dueDate ?? null },
            });
          }
          if (r.action === 'Retire') steps.push({ ...h, key: `${r.key}:retire`, op: 'retireItem', id: i.id, bucketId: i.goalId, lastMonth: monthBefore(month) });
          if (r.action === 'Delete') steps.push({ ...h, key: `${r.key}:delete`, op: 'deleteItem', id: i.id, bucketId: i.goalId, saved: savedItem(i) });
        }
      } else if (sheet === 'debts') {
        if (r.creates && !r.target) {
          steps.push({ ...h, op: 'createDebt', person: v.person, amount: Number(v.amount), direction: v.direction === 'Owed to me' ? 'owed' : 'owe', due: v.due || null, notes: v.notes ?? '' });
          created.set(r.key, r.key);
        } else if (r.target) {
          const d = live.debts.find((x) => x.id === r.target!.id)!;
          const patch: { name?: string; notes?: string } = {};
          const before: { name?: string; notes?: string } = {};
          if (v.person !== undefined) {
            patch.name = v.person;
            before.name = d.name;
          }
          if (v.notes !== undefined) {
            patch.notes = v.notes;
            before.notes = d.notes ?? '';
          }
          if (Object.keys(patch).length) steps.push({ ...h, op: 'updateDebt', id: d.id, patch, before });
          if (r.action === 'Delete') steps.push({ ...h, key: `${r.key}:delete`, op: 'deleteDebt', id: d.id });
        }
      } else {
        // Transactions and transfers.
        const link = (rr: MoneyRow): { bucket: StepRef; item: StepRef } | null | undefined | 'waiting' => {
          if (rr.links.item === undefined) return undefined;
          if (rr.links.item === null) return null;
          const item = stepRef(rr.links.item, rr, 'item');
          if (item === 'waiting') return 'waiting';
          if (item && 'id' in item) {
            const it = live.items.find((x) => x.id === item.id);
            return { bucket: it ? { id: it.goalId } : null, item };
          }
          const newItem = review.rows.find((x) => x.key === (item as { step: string }).step);
          const bucket = newItem ? stepRef(newItem.links.basket, rr, 'basket') : null;
          if (bucket === 'waiting') return 'waiting';
          return { bucket, item };
        };
        if (r.creates && !r.target) {
          const wallet = stepRef(r.links.wallet, r, 'wallet');
          const category = stepRef(r.links.category, r, 'category');
          const item = link(r);
          if (wallet === 'waiting' || category === 'waiting' || item === 'waiting') continue;
          const id = newId();
          if (v.type === 'Transfer') {
            const to = stepRef(r.links.toWallet, r, 'to wallet');
            if (to === 'waiting') continue;
            const toSavings = to && 'id' in to && live.accounts.find((a) => a.id === to.id)?.type === 'Savings Account';
            steps.push({ ...h, op: 'createTransfer', id, tr: { day: v.date, time: v.time || null, description: v.description ?? '', from: wallet, to, amount: Number(v.amount), charges: 0, kind: toSavings ? 'Wallet to savings' : 'Wallet to wallet', item: item ?? null } });
          } else {
            steps.push({ ...h, op: 'createTransaction', id, tx: { day: v.date, time: v.time || null, type: v.type, description: v.description ?? '', wallet, category, item: item ?? null, amount: Number(v.amount) } });
          }
        } else if (r.target?.kind === 'transaction') {
          const t = live.transactions.find((x) => x.id === r.target!.id)!;
          const before = txValuesOf(t, tz);
          if (r.action === 'Delete') {
            steps.push({ ...h, key: `${r.key}:delete`, op: 'deleteTransaction', id: t.id, before });
            continue;
          }
          const wallet = r.links.wallet === undefined ? before.wallet : stepRef(r.links.wallet, r, 'wallet');
          const category = r.links.category === undefined ? before.category : stepRef(r.links.category, r, 'category');
          const item = link(r);
          if (wallet === 'waiting' || category === 'waiting' || item === 'waiting') continue;
          const next: TxValues = {
            day: v.date ?? before.day, time: v.time !== undefined ? v.time || null : null, type: v.type ?? before.type, description: v.description ?? before.description,
            wallet, category, amount: v.amount !== undefined ? Number(v.amount) : before.amount, ...(item !== undefined ? { item } : {}),
          };
          if (r.changes.length) steps.push({ ...h, op: 'updateTransaction', id: t.id, tx: next, before });
        } else if (r.target?.kind === 'transfer') {
          const t = live.transfers.find((x) => x.id === r.target!.id)!;
          const before = transferValuesOf(t, tz);
          if (r.action === 'Delete') {
            steps.push({ ...h, key: `${r.key}:delete`, op: 'deleteTransfer', id: t.id, before });
            continue;
          }
          const from = r.links.wallet === undefined ? before.from : stepRef(r.links.wallet, r, 'wallet');
          const to = r.links.toWallet === undefined ? before.to : stepRef(r.links.toWallet, r, 'to wallet');
          const item = link(r);
          if (from === 'waiting' || to === 'waiting' || item === 'waiting') continue;
          const next: TransferValues = {
            ...before, day: v.date ?? before.day, time: v.time !== undefined ? v.time || null : null, description: v.description ?? before.description,
            from, to, amount: v.amount !== undefined ? Number(v.amount) : before.amount, ...(item !== undefined ? { item } : {}),
          };
          if (r.changes.length) steps.push({ ...h, op: 'updateTransfer', id: t.id, tr: next, before });
        }
      }
    }
  }
  for (const s of steps) {
    summary.steps++;
    if (s.op.startsWith('create')) summary.created++;
    else if (s.op.startsWith('update') || s.op === 'planItem') summary.updated++;
    else if (s.op.startsWith('archive')) summary.archived++;
    else if (s.op === 'retireItem') summary.retired++;
    else if (s.op.startsWith('delete')) summary.deleted++;
  }
  return { steps, summary };
}

function savedItem(i: FirestoreBucketLineItem): Record<string, unknown> {
  const { id: _id, ...rest } = i as FirestoreBucketLineItem & { id: string };
  void _id;
  return rest as Record<string, unknown>;
}

function txValuesOf(t: FirestoreTransaction, tz: string): TxValues {
  const p = localParts((t.occurredAt ?? t.date).toDate(), tz);
  return {
    day: p.date, time: p.time, type: t.type, description: t.description ?? '', wallet: { id: t.accountId }, category: t.categoryId ? { id: t.categoryId } : null,
    item: t.bucketItem ? { bucket: { id: t.bucketItem.bucketId }, item: { id: t.bucketItem.itemId } } : null, amount: t.amount,
  };
}
function transferValuesOf(t: FirestoreTransfer, tz: string): TransferValues {
  const p = localParts((t.occurredAt ?? t.date).toDate(), tz);
  return {
    day: p.date, time: p.time, description: t.description ?? '', from: { id: t.fromAccountId }, to: { id: t.toAccountId }, amount: t.amount, charges: t.charges ?? 0, kind: t.kind ?? 'Wallet to wallet',
    item: t.bucketItem ? { bucket: { id: t.bucketItem.bucketId }, item: { id: t.bucketItem.itemId } } : null,
  };
}

// ---------------------------------------------------------------------------
// Running and undoing

/** The writes, injected (the hook passes the app's own functions). */
export interface MoneyIO {
  createCategory(name: string, type: 'Expense' | 'Income' | 'Savings'): Promise<string>;
  updateCategory(id: string, patch: Record<string, unknown>): Promise<void>;
  createBasket(s: Extract<MoneyStep, { op: 'createBasket' }>): Promise<string>;
  updateBasket(id: string, patch: Record<string, unknown>): Promise<void>;
  archiveBasket(id: string, archived: boolean): Promise<void>;
  deleteBasket(id: string): Promise<void>;
  createItem(bucketId: string, s: Extract<MoneyStep, { op: 'createItem' }>, categoryId: string | null): Promise<string>;
  updateItem(bucketId: string, id: string, patch: Record<string, unknown>): Promise<void>;
  planItem(s: Extract<MoneyStep, { op: 'planItem' }>): Promise<void>;
  retireItem(bucketId: string, id: string, lastMonth: string): Promise<void>;
  restoreItem(bucketId: string, id: string): Promise<void>;
  deleteItem(bucketId: string, id: string): Promise<void>;
  restoreItemDoc(bucketId: string, id: string, data: Record<string, unknown>): Promise<void>;
  createDebt(s: Extract<MoneyStep, { op: 'createDebt' }>): Promise<string>;
  updateDebt(id: string, patch: { name?: string; notes?: string }): Promise<void>;
  deleteDebt(id: string): Promise<void>;
  writeTransaction(mode: 'create' | 'update', id: string, tx: ResolvedTx): Promise<void>;
  deleteTransaction(id: string): Promise<void>;
  writeTransfer(mode: 'create' | 'update', id: string, tr: ResolvedTransfer): Promise<void>;
  deleteTransfer(id: string): Promise<void>;
  /** The step's progress, for the log (status and the id it created). */
  log(step: MoneyStep, status: 'imported' | 'failed' | 'removed' | 'kept', extra?: { created?: string; error?: string }): Promise<void>;
}

export interface ResolvedTx extends Omit<TxValues, 'wallet' | 'category' | 'item'> {
  accountId: string;
  categoryId: string | null;
  bucketItem?: { bucketId: string; itemId: string } | null;
}
export interface ResolvedTransfer extends Omit<TransferValues, 'from' | 'to' | 'item'> {
  fromAccountId: string;
  toAccountId: string;
  bucketItem?: { bucketId: string; itemId: string } | null;
}

export interface MoneyRunResult {
  /** Step key → id it created. */
  created: Record<string, string>;
  done: string[];
  failed: { key: string; row: number; label: string; error: string }[];
  stopped: boolean;
}

export function stepError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  if (/permission/i.test(text)) return 'Dreda refused this write (permissions).';
  if (/offline|unavailable|network/i.test(text)) return 'No connection: this one was not written.';
  return text || 'Could not write this one.';
}

/**
 * Runs the steps one at a time. A failed step is listed and the rest go
 * on, except steps that need what it would have created. `shouldStop` is
 * checked between steps (Stop).
 */
export async function runMoneySteps(steps: MoneyStep[], io: MoneyIO, hooks: { onStep?(done: number, total: number): void; shouldStop?(): boolean; createdBefore?: Record<string, string>; doneBefore?: string[] } = {}): Promise<MoneyRunResult> {
  const created: Record<string, string> = { ...(hooks.createdBefore ?? {}) };
  const done = new Set(hooks.doneBefore ?? []);
  const failed: MoneyRunResult['failed'] = [];
  const resolve = (ref: StepRef): string | null => {
    if (!ref) return null;
    if ('id' in ref) return ref.id;
    const id = created[ref.step];
    if (!id) throw new Error('What it points at was not imported.');
    return id;
  };
  const resolveItem = (l: TxValues['item']) => (l === undefined ? undefined : l === null ? null : { bucketId: resolve(l.bucket) ?? '', itemId: resolve(l.item) ?? '' });
  let n = 0;
  for (const s of steps) {
    if (hooks.shouldStop?.()) return { created, done: [...done], failed, stopped: true };
    n++;
    if (done.has(s.key)) continue;
    try {
      let id: string | undefined;
      switch (s.op) {
        case 'createCategory': id = await io.createCategory(s.name, s.type); break;
        case 'updateCategory': await io.updateCategory(s.id, s.patch); break;
        case 'archiveCategory': await io.updateCategory(s.id, { archived: true }); break;
        case 'createBasket': id = await io.createBasket(s); break;
        case 'updateBasket': await io.updateBasket(s.id, s.patch); break;
        case 'archiveBasket': await io.archiveBasket(s.id, true); break;
        case 'createItem': id = await io.createItem(resolve(s.basket)!, s, resolve(s.category)); break;
        case 'updateItem': await io.updateItem(s.bucketId, s.id, { ...s.patch, ...(s.category !== undefined ? { categoryId: resolve(s.category) } : {}) }); break;
        case 'planItem': await io.planItem(s); break;
        case 'retireItem': await io.retireItem(s.bucketId, s.id, s.lastMonth); break;
        case 'deleteItem': await io.deleteItem(s.bucketId, s.id); break;
        case 'createDebt': id = await io.createDebt(s); break;
        case 'updateDebt': await io.updateDebt(s.id, s.patch); break;
        case 'deleteDebt': await io.deleteDebt(s.id); break;
        case 'createTransaction':
        case 'updateTransaction': {
          const tx = s.tx;
          const accountId = resolve(tx.wallet);
          if (!accountId) throw new Error('No wallet.');
          await io.writeTransaction(s.op === 'createTransaction' ? 'create' : 'update', s.id, { ...tx, accountId, categoryId: resolve(tx.category), bucketItem: resolveItem(tx.item) });
          if (s.op === 'createTransaction') id = s.id;
          break;
        }
        case 'deleteTransaction': await io.deleteTransaction(s.id); break;
        case 'createTransfer':
        case 'updateTransfer': {
          const tr = s.tr;
          await io.writeTransfer(s.op === 'createTransfer' ? 'create' : 'update', s.id, { ...tr, fromAccountId: resolve(tr.from) ?? UNACCOUNTED_ID, toAccountId: resolve(tr.to) ?? '', bucketItem: resolveItem(tr.item) });
          if (s.op === 'createTransfer') id = s.id;
          break;
        }
        case 'deleteTransfer': await io.deleteTransfer(s.id); break;
      }
      if (id) created[s.key] = id;
      done.add(s.key);
      await io.log(s, 'imported', id ? { created: id } : {});
    } catch (err) {
      const error = stepError(err);
      failed.push({ key: s.key, row: s.row, label: s.label, error });
      await io.log(s, 'failed', { error }).catch(() => undefined);
    }
    hooks.onStep?.(n, steps.length);
  }
  return { created, done: [...done], failed, stopped: false };
}

export interface MoneyUndoReport {
  undone: number;
  /** Steps Undo left alone, with why. */
  kept: { row: number; label: string; reason: string }[];
}

/** Undo: the done steps backwards, each with its inverse. */
export async function undoMoneySteps(steps: MoneyStep[], result: Pick<MoneyRunResult, 'created' | 'done'>, io: MoneyIO, hooks: { onStep?(done: number, total: number): void } = {}): Promise<MoneyUndoReport> {
  const done = new Set(result.done);
  const todo = steps.filter((s) => done.has(s.key)).reverse();
  const kept: MoneyUndoReport['kept'] = [];
  let undone = 0;
  let n = 0;
  const id = (ref: StepRef) => (!ref ? null : 'id' in ref ? ref.id : (result.created[ref.step] ?? null));
  const item = (l: TxValues['item']) => (l === undefined ? undefined : l === null ? null : { bucketId: id(l.bucket) ?? '', itemId: id(l.item) ?? '' });
  for (const s of todo) {
    n++;
    try {
      const made = result.created[s.key];
      switch (s.op) {
        case 'createCategory': await io.updateCategory(made, { archived: true }); break;
        case 'updateCategory': await io.updateCategory(s.id, s.before); break;
        case 'archiveCategory': await io.updateCategory(s.id, { archived: false }); break;
        case 'createBasket': await io.deleteBasket(made); break;
        case 'updateBasket': await io.updateBasket(s.id, s.before); break;
        case 'archiveBasket': await io.archiveBasket(s.id, false); break;
        case 'createItem': await io.deleteItem(id(s.basket)!, made); break;
        case 'updateItem': await io.updateItem(s.bucketId, s.id, s.before); break;
        case 'planItem': await io.updateItem(s.bucketId, s.id, s.before); break;
        case 'retireItem': await io.restoreItem(s.bucketId, s.id); break;
        case 'deleteItem': await io.restoreItemDoc(s.bucketId, s.id, s.saved); break;
        case 'createDebt': await io.deleteDebt(made); break;
        case 'updateDebt': await io.updateDebt(s.id, s.before); break;
        case 'deleteDebt': kept.push({ row: s.row, label: s.label, reason: 'A deleted debt is not brought back. Add it again in Debts.' }); await io.log(s, 'kept'); continue;
        case 'createTransaction': await io.deleteTransaction(s.id); break;
        case 'updateTransaction': await io.writeTransaction('update', s.id, { ...s.before, accountId: id(s.before.wallet)!, categoryId: id(s.before.category), bucketItem: item(s.before.item) }); break;
        case 'deleteTransaction': await io.writeTransaction('create', s.id, { ...s.before, accountId: id(s.before.wallet)!, categoryId: id(s.before.category), bucketItem: item(s.before.item) }); break;
        case 'createTransfer': await io.deleteTransfer(s.id); break;
        case 'updateTransfer': await io.writeTransfer('update', s.id, { ...s.before, fromAccountId: id(s.before.from)!, toAccountId: id(s.before.to)!, bucketItem: item(s.before.item) }); break;
        case 'deleteTransfer': await io.writeTransfer('create', s.id, { ...s.before, fromAccountId: id(s.before.from)!, toAccountId: id(s.before.to)!, bucketItem: item(s.before.item) }); break;
      }
      undone++;
      await io.log(s, 'removed');
    } catch (err) {
      kept.push({ row: s.row, label: s.label, reason: stepError(err) });
    }
    hooks.onStep?.(n, todo.length);
  }
  return { undone, kept };
}

/** "3 created, 2 changed, 1 retired". */
export function moneySummaryText(s: MoneySummary): string {
  const parts = [
    s.created && `${s.created} created`,
    s.updated && `${s.updated} changed`,
    s.archived && `${s.archived} archived`,
    s.retired && `${s.retired} retired`,
    s.deleted && `${s.deleted} deleted`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Nothing to change';
}

