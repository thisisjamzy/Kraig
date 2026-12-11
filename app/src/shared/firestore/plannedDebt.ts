'use client';

// Planned debt, the write side (brief "funding and planned debt", Part 3).
// A planned debt is a debt with status 'planned' plus a Debt financing
// income line in an Income basket, linked both ways; baskets are funded by
// that line like by any other (funding.ts). Nothing here records money:
// "It came in" goes through Add transaction, then markPlannedDebtReceived
// turns the plan into the real debt.

import { doc, getDoc, getDocs, query, serverTimestamp, Timestamp, updateDoc, where } from 'firebase/firestore';
import { bucketLineItemRef, bucketRef, bucketsRef, debtRef, debtsRef, transactionRef, transactionsRef } from './refs';
import { createBucketLineItemWrite, createBucketWrite, createTransactionWithAggregationWrite, deleteBucketLineItem, recordBucketLineItemPayment, storedInterest, syncDebtInterest, type DebtInterestInput } from './aggregation';
import { deleteDebt } from './debtWrites';
import type { CurrencyContext } from './currency';
import { retireItem, skipItemMonth } from './bucketBudget';
import { saveScheduledRepayment } from './debtSchedule';
import type { PlannedDebtConfidence } from './types';
import { setDocWithRef } from '@/src/shared/refs/registry';
import { planDebtPurpose, type DebtPurpose } from '@/src/viewmodels/plannedDebt';
import { linkItems } from './funding';
import { debtFundingKey, debtLineKey, isDebtKey, fundingPatch, storedFundingIn } from '@/src/shared/budget/funding';
import type { FundingEntry } from './types';
import { itemOccurrenceDetail } from '@/src/shared/budget/monthBudget';

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
function addMonth(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number);
  return monthOf(new Date(y, m - 1 + delta, 1));
}

// "What will this pay for?" (brief "income links", 7 Dec 2026, Part 5):
// existing items linked to the debt's line (viewmodels/plannedDebt.ts's
// planDebtPurpose), a new basket only when chosen, or decide later.
export type PlannedPurpose = DebtPurpose;

export interface PlannedDebtInput {
  name: string;
  lender: string;
  notes: string;
  expectedAmount: number;
  expectedDate: Date;
  walletId: string | null;
  confidence: PlannedDebtConfidence;
  currency: string;
  /** No longer used (money planning brief 3.3): a loan has no income line. */
  incomeBucketId?: string | null;
  /** No longer used: kept so older callers still compile. */
  categoryId?: string | null;
  plannedRepayments: { date: Date; amount: number }[];
  purpose: PlannedPurpose;
  /** Interest once it comes in (9 Dec 2026); it starts on the day it arrives. */
  interest?: DebtInterestInput | null;
}

/**
 * Plans a debt: the debt (status 'planned', nothing owed yet) and what it
 * is for: tie items to the loan, create a basket it funds, or decide later.
 * Since 11 Dec 2026 (money planning brief 3.3) a loan is never an income
 * line: what it pays for is linked to the debt itself (`{ debtId }`).
 * Returns the ids, with the loan's funding key as `lineId`.
 */
export async function createPlannedDebt(uid: string, input: PlannedDebtInput): Promise<{ debtId: string; lineId: string; bucketId: string | null }> {
  const month = monthOf(input.expectedDate);
  const lineName = input.name.trim() || (input.lender.trim() ? `Loan from ${input.lender.trim()}` : 'Planned loan');
  const debtDoc = doc(debtsRef(uid));
  await setDocWithRef(uid, 'debt', debtDoc, {
    name: lineName,
    description: '',
    debtType: 'cash',
    accountId: input.walletId,
    // Nothing is owed until it arrives: every debt figure reads these.
    principalAmount: 0,
    currentBalance: 0,
    totalRepaid: 0,
    currency: input.currency,
    priority: 'medium',
    startDate: Timestamp.fromDate(input.expectedDate),
    paymentPlan: { type: 'none' },
    notes: input.notes,
    lender: input.lender.trim(),
    direction: 'owe',
    status: 'planned',
    expectedDate: Timestamp.fromDate(input.expectedDate),
    expectedAmount: input.expectedAmount,
    expectedWalletId: input.walletId,
    confidence: input.confidence,
    plannedRepayments: input.plannedRepayments.length ? input.plannedRepayments.map((r) => ({ date: Timestamp.fromDate(r.date), amount: r.amount })) : null,
    interest: storedInterest(input.interest, input.expectedDate),
    interestAccrued: 0,
    interestPaid: 0,
    principalRepaid: 0,
    outcome: null,
    archivedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  } as never);
  const debtId = debtDoc.id;

  const lineId = debtFundingKey(debtId);

  let bucketId: string | null = null;
  const plan = planDebtPurpose(input.purpose);
  if (plan.links.length) {
    // Linked for the debt's month only: the loan comes once, so the
    // items keep whatever pays for them in other months.
    const picks = await Promise.all(
      plan.links.map(async (l) => {
        const [itemSnap, bucketSnap] = await Promise.all([getDoc(bucketLineItemRef(uid, l.bucketId, l.itemId)), getDoc(bucketRef(uid, l.bucketId))]);
        const item = itemSnap.data();
        const recurring = item ? (itemOccurrenceDetail(item as never, month, bucketSnap.data() as never)?.recurring ?? false) : false;
        return { bucketId: l.bucketId, itemId: l.itemId, recurring, entries: [{ lineId, amount: null }] };
      })
    );
    await linkItems(uid, month, picks, 'month');
  } else if (plan.createBasket) {
    bucketId = await createBucketWrite(uid, {
      name: lineName,
      description: `What ${lineName} is for.`,
      deadline: null,
      currency: input.currency,
      kind: 'Variable',
      type: 'Expense',
      startMonth: month,
      repeats: 'once',
      cadence: 'Once',
      defaultLineId: lineId,
    });
  }
  return { debtId, lineId, bucketId };
}

/**
 * "It came in" (or partly): the income was recorded through Add
 * transaction against the debt's line. The debt becomes active: owed what
 * arrived, from the day it arrived, in that wallet; its planned repayments
 * become its repayment plan; the income is linked to it as its borrowing.
 */
export async function markPlannedDebtReceived(
  uid: string,
  debtId: string,
  received: { amount: number; date: Date; accountId: string | null; incomeLineId: string | null; transactionId?: string | null }
): Promise<void> {
  const snap = await getDoc(debtRef(uid, debtId));
  const debt = snap.data();
  if (!debt || debt.status !== 'planned') return;
  const lineId = received.incomeLineId ?? debt.incomeLineId ?? null;
  // The income just recorded against the line.
  let transactionId: string | null = received.transactionId ?? null;
  if (!transactionId && !lineId) {
    // A loan with no income line (planned since 11 Dec 2026): the borrowing tied to it.
    const linked = await getDocs(query(transactionsRef(uid), where('linkedDebtId', '==', debtId)));
    const latest = linked.docs.map((d) => ({ id: d.id, at: d.data().loggedAt?.toMillis?.() ?? d.data().date.toMillis() })).sort((a, b) => b.at - a.at)[0];
    transactionId = latest?.id ?? null;
  }
  if (!transactionId && lineId) {
    const linked = await getDocs(query(transactionsRef(uid), where('bucketItem.itemId', '==', lineId)));
    const latest = linked.docs.map((d) => ({ id: d.id, at: d.data().loggedAt?.toMillis?.() ?? d.data().date.toMillis() })).sort((a, b) => b.at - a.at)[0];
    if (latest) {
      transactionId = latest.id;
      await updateDoc(transactionRef(uid, latest.id), { linkedDebtId: debtId, incomeSubtype: 'debt_financing', updatedAt: serverTimestamp() });
    }
  }
  const repaid = debt.totalRepaid ?? 0;
  // Interest planned with it starts on the day it came in.
  const interest = debt.interest && debt.interest.rate > 0 ? { ...debt.interest, startDate: Timestamp.fromDate(received.date) } : null;
  await updateDoc(debtRef(uid, debtId), {
    status: 'active',
    principalAmount: received.amount,
    currentBalance: Math.max(0, received.amount - repaid),
    interest,
    startDate: Timestamp.fromDate(received.date),
    accountId: received.accountId ?? debt.accountId ?? null,
    borrowingTransactionId: transactionId,
    outcome: { receivedAmount: received.amount, receivedAt: Timestamp.fromDate(received.date), transactionId },
    updatedAt: serverTimestamp(),
  });
  // Came in on a past day: the interest since then.
  if (interest) await syncDebtInterest(uid, debtId);
  const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
  for (const r of debt.plannedRepayments ?? []) {
    await saveScheduledRepayment(
      uid,
      debtId,
      {
        date: r.date.toDate(),
        amountMode: 'set',
        amount: r.amount,
        paidFrom: received.accountId ? { kind: 'account', accountId: received.accountId } : null,
        automation: 'remind',
        note: 'Planned before the loan came in',
      },
      fmt
    );
  }
}

/**
 * "It did not happen": the debt is kept, as not happened, with what was
 * tied to it; its income line stops counting from its month. Funded items
 * stay where they are, unfunded, until the user chooses (resolveFunded).
 */
export async function markPlannedDebtNotHappened(uid: string, debtId: string): Promise<void> {
  const debt = (await getDoc(debtRef(uid, debtId))).data();
  if (!debt) return;
  await updateDoc(debtRef(uid, debtId), { status: 'not_happened', updatedAt: serverTimestamp() });
  if (debt.incomeLineId && debt.incomeBucketId && debt.expectedDate) {
    await retireItem(uid, debt.incomeBucketId, debt.incomeLineId, addMonth(monthOf(debt.expectedDate.toDate()), -1));
  }
}

/** "Change the date": the debt and its line move; one-off funded items move with them when asked. */
export async function changePlannedDebtDate(
  uid: string,
  debtId: string,
  to: Date,
  moveItems: { bucketId: string; itemId: string; due: Date | null; recurring: boolean }[] | null
): Promise<void> {
  const debt = (await getDoc(debtRef(uid, debtId))).data();
  if (!debt) return;
  await updateDoc(debtRef(uid, debtId), { expectedDate: Timestamp.fromDate(to), startDate: Timestamp.fromDate(to), updatedAt: serverTimestamp() });
  if (debt.incomeLineId && debt.incomeBucketId) {
    await updateDoc(bucketLineItemRef(uid, debt.incomeBucketId, debt.incomeLineId), { dueDate: Timestamp.fromDate(to), activeFrom: monthOf(to), updatedAt: serverTimestamp() });
  }
  for (const item of moveItems ?? []) {
    if (item.recurring) continue; // A repeating item keeps its months.
    const day = item.due ? item.due.getDate() : to.getDate();
    const next = new Date(to.getFullYear(), to.getMonth(), Math.min(day, new Date(to.getFullYear(), to.getMonth() + 1, 0).getDate()));
    await updateDoc(bucketLineItemRef(uid, item.bucketId, item.itemId), { dueDate: Timestamp.fromDate(next), updatedAt: serverTimestamp() });
  }
}

/** What to do with one funded item when the money came in short or not at all. */
export type FundedChoice = { kind: 'keep' } | { kind: 'postpone'; month: string } | { kind: 'move'; lineId: string } | { kind: 'retire' };

/**
 * Applies the user's choices, item by item, for `month`: postpone to a
 * later month (a one-off moves; a repeating item skips this month), fund
 * from another line, or retire it for this month (skipped). Nothing is
 * changed for an item left on 'keep'.
 */
export async function resolveFunded(
  uid: string,
  month: string,
  choices: { bucketId: string; itemId: string; recurring: boolean; due: Date | null; choice: FundedChoice }[]
): Promise<void> {
  for (const c of choices) {
    const ref = bucketLineItemRef(uid, c.bucketId, c.itemId);
    if (c.choice.kind === 'move') {
      const patch = fundingPatch(month, [{ lineId: c.choice.lineId, amount: null }], 'month', c.recurring);
      await updateDoc(ref, { ...patch.set, updatedAt: serverTimestamp() });
    }
    else if (c.choice.kind === 'retire') await skipItemMonth(uid, c.bucketId, c.itemId, month);
    else if (c.choice.kind === 'postpone') {
      if (c.recurring) {
        await skipItemMonth(uid, c.bucketId, c.itemId, month);
      } else {
        const [y, m] = c.choice.month.split('-').map(Number);
        const day = Math.min(c.due?.getDate() ?? 1, new Date(y, m, 0).getDate());
        await updateDoc(ref, { dueDate: Timestamp.fromDate(new Date(y, m - 1, day)), updatedAt: serverTimestamp() });
      }
    }
  }
}

/**
 * "It came in" straight from the planned debt (D10, D11; 9 Dec 2026): the
 * income is recorded on the debt's line as Debt financing, into the
 * wallet, then the plan becomes the real debt (markPlannedDebtReceived).
 */
export async function recordPlannedDebtIncome(
  uid: string,
  debtId: string,
  received: { amount: number; date: Date; accountId: string },
  ctx: CurrencyContext
): Promise<void> {
  const debt = (await getDoc(debtRef(uid, debtId))).data();
  if (!debt || debt.status !== 'planned') throw new Error('This plan has already been settled.');
  const lineId = debt.incomeLineId ?? null;
  const bucketId = debt.incomeBucketId ?? null;
  if (!lineId || !bucketId || debt.fundingMovedAt) {
    // No income line (money planning brief 3.3): the borrowing on its own, tied to the debt.
    const id = doc(transactionsRef(uid)).id;
    await createTransactionWithAggregationWrite(
      {
        id,
        date: received.date,
        type: 'Income',
        description: debt.name,
        accountId: received.accountId,
        categoryId: null,
        amount: received.amount,
        direction: 'Inflow',
        createdBy: uid,
        incomeSubtype: 'debt_financing',
        linkedDebtId: debtId,
      },
      ctx
    );
    await markPlannedDebtReceived(uid, debtId, { amount: received.amount, date: received.date, accountId: received.accountId, incomeLineId: null, transactionId: id });
    return;
  }
  const line = (await getDoc(bucketLineItemRef(uid, bucketId, lineId))).data();
  await recordBucketLineItemPayment(
    uid,
    bucketId,
    lineId,
    received.amount,
    received.amount >= (debt.expectedAmount ?? 0) - 0.5,
    {
      accountId: received.accountId,
      categoryId: line?.categoryId ?? null,
      date: received.date,
      description: debt.name,
      categoryType: 'Income',
      incomeSubtype: 'debt_financing',
      occurrenceMonth: monthOf(debt.expectedDate?.toDate() ?? received.date),
    },
    ctx
  );
  await markPlannedDebtReceived(uid, debtId, { amount: received.amount, date: received.date, accountId: received.accountId, incomeLineId: lineId });
}

/** D09A: the picked items are paid by the debt's line in its month. */
export async function linkPlannedItems(uid: string, lineId: string, month: string, picks: { bucketId: string; itemId: string; recurring: boolean }[]): Promise<void> {
  await linkItems(
    uid,
    month,
    picks.map((p) => ({ ...p, entries: [{ lineId, amount: null }] })),
    'month'
  );
}

/**
 * A planned transfer paid for by a planned debt: when the loan comes in,
 * part of it moves to another wallet (savings, say). It is a one-off
 * Transfer item, from the wallet the loan lands in to `toAccountId`, in
 * the loan's month, linked to the loan's income line; it lives in the
 * loan's transfer basket (made the first time).
 */
export async function addPlannedTransfer(
  uid: string,
  debtId: string,
  input: { amount: number; toAccountId: string; date: Date; name: string }
): Promise<string> {
  const debt = (await getDoc(debtRef(uid, debtId))).data();
  if (!debt) throw new Error('This plan was not found.');
  const key = debtLineKey({ ...debt, id: debtId });
  if (!debt.expectedWalletId) throw new Error('Choose the wallet the loan lands in first (Edit plan).');
  if (debt.expectedWalletId === input.toAccountId) throw new Error('Pick a different wallet from the one the loan lands in.');
  const month = monthOf(debt.expectedDate?.toDate() ?? input.date);
  const existing = isDebtKey(key) ? await getDocs(query(bucketsRef(uid), where('defaultDebtId', '==', debtId))) : await getDocs(query(bucketsRef(uid), where('defaultLineId', '==', key)));
  const basket = existing.docs.find((d) => d.data().type === 'Transfer' && !d.data().archived);
  const bucketId =
    basket?.id ??
    (await createBucketWrite(uid, {
      name: `${debt.name}: transfers`,
      description: `Money moved when ${debt.name} comes in.`,
      deadline: null,
      currency: debt.currency,
      kind: 'Variable',
      type: 'Transfer',
      startMonth: month,
      repeats: 'once',
      cadence: 'Once',
      defaultLineId: key,
    }));
  return createBucketLineItemWrite(uid, bucketId, 'Variable', {
    name: input.name.trim() || 'Transfer',
    description: `From ${debt.name}`,
    amount: input.amount,
    priority: 'Medium',
    necessity: 'MustHave',
    categoryId: '',
    categoryType: 'Transfer',
    accountId: debt.expectedWalletId,
    toAccountId: input.toAccountId,
    charges: 0,
    dueDate: input.date,
    recurrence: { frequency: 'Once', interval: 1 },
    itemKind: null,
    activeFrom: month,
    funding: [{ lineId: key, amount: null }],
  });
}

/**
 * Takes one item off a planned debt for its month: only this loan's entry
 * goes; anything else paying for the item stays. Returns the item's
 * entries before, for Undo (restorePlannedItem).
 */
export async function unlinkPlannedItem(uid: string, lineId: string, month: string, pick: { bucketId: string; itemId: string; recurring: boolean }): Promise<FundingEntry[]> {
  const [item, basket] = await Promise.all([getDoc(bucketLineItemRef(uid, pick.bucketId, pick.itemId)), getDoc(bucketRef(uid, pick.bucketId))]);
  const before = item.exists() ? storedFundingIn(item.data(), month, basket.data() ?? undefined) : [];
  await linkItems(uid, month, [{ ...pick, entries: before.filter((e) => e.lineId !== lineId) }], 'month');
  return before;
}

/** Undo for unlinkPlannedItem: the item's entries as they were. */
export async function restorePlannedItem(uid: string, month: string, pick: { bucketId: string; itemId: string; recurring: boolean }, entries: FundingEntry[]): Promise<void> {
  await linkItems(uid, month, [{ ...pick, entries }], 'month');
}

/**
 * D09M "Delete plan": the items it paid for are unlinked for its month,
 * its income line is removed, then the debt.
 */
export async function deletePlannedDebt(uid: string, debtId: string, funded: { bucketId: string; itemId: string; recurring: boolean }[], ctx: CurrencyContext): Promise<void> {
  const debt = (await getDoc(debtRef(uid, debtId))).data();
  if (!debt) return;
  const month = monthOf(debt.expectedDate?.toDate() ?? new Date());
  if (funded.length) await linkItems(uid, month, funded.map((f) => ({ ...f, entries: [] })), 'month');
  if (debt.incomeLineId && debt.incomeBucketId) {
    const line = await getDoc(bucketLineItemRef(uid, debt.incomeBucketId, debt.incomeLineId));
    if (line.exists()) await deleteBucketLineItem(uid, debt.incomeBucketId, debt.incomeLineId);
  }
  await deleteDebt(uid, debtId, ctx);
}
