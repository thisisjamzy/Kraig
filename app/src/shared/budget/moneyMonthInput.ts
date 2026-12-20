// The money month's input from live data (money planning brief, revision
// 4, section 2): the month budget's items, the income lines, savings
// goals, recorded moves and paid another way, all in the display
// currency. Pure (no Firestore calls), so useMoneyMonth stays a thin
// loader and this mapping can be tested.
//
// - Expenses are the month budget's Expense items. Savings basket items
//   are not spending; they become goals when the owner accepts the offer.
// - Income lines come from the incomeLines collection; an old Income
//   basket item that was never copied (and is not a loan's line) is still
//   read, through incomeLineFromLegacy.
// - Income received is every Income transaction that counts for the
//   month (forMonth, else its date), recorded against its line through
//   bucketItem (a migrated line keeps its old item's id).

import type { ItemMonth } from './monthBudget';
import { convert } from '@/src/shared/firestore/currency';
import type { CurrencyContext } from '@/src/shared/firestore/currency';
import type { FirestoreAccount, FirestoreDebt, FirestoreGoal, FirestoreIncomeLine, FirestoreMoveResolution, FirestoreTransaction, FirestoreTransfer } from '@/src/shared/firestore/types';
import { countsFor, expectedIn, incomeLineFromLegacy, isBorrowing, plansIn, type IncomeLineView, type IncomeTx } from '@/src/viewmodels/incomeLines';
import { incomeSubtypeOfTransaction } from './flow';
import { debtPlanItems } from './debtPlanItems';
import { moveMonth } from '@/src/viewmodels/plans/plannedTransfers';
import type { MoneyMonthInput, MonthItem } from '@/src/viewmodels/moneyMonth';

export interface LiveMonth {
  month: string;
  today: Date;
  ctx: CurrencyContext;
  items: ItemMonth[];
  /** Basket id to its default wallet (defaultPaidFrom "account:<id>"). */
  basketWallet: Map<string, string | null>;
  incomeLines: FirestoreIncomeLine[];
  /** Transactions dated in the month and those whose forMonth is the month. */
  transactions: FirestoreTransaction[];
  /** Transfers dated in the month and those whose forMonth is the month. */
  transfers: FirestoreTransfer[];
  /** Every transfer tagged to a goal, any month. */
  goalTransfers: FirestoreTransfer[];
  goals: FirestoreGoal[];
  resolutions: FirestoreMoveResolution[];
  accounts: FirestoreAccount[];
  /** Debts not archived: their plans' payments are expenses of the month. */
  debts?: FirestoreDebt[];
  repaymentItems?: Map<string, Set<string>>;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function moneyMonthInput(live: LiveMonth): MoneyMonthInput {
  const { ctx } = live;
  const accountCurrency = new Map(live.accounts.map((a) => [a.id, a.currency]));
  const display = (amount: number, currency: string | null | undefined) => r2(convert(amount, currency || ctx.display, ctx.display, ctx.rates));

  const own: IncomeLineView[] = live.incomeLines.map((d) => ({
    id: d.id,
    name: d.name,
    kind: d.kind,
    mode: d.mode,
    amount: display(d.amount, d.currency ?? accountCurrency.get(d.walletId)),
    trickleEvery: d.trickleEvery ?? null,
    trickleAmount: d.trickleAmount == null ? null : display(d.trickleAmount, d.currency ?? accountCurrency.get(d.walletId)),
    cadence: d.cadence ?? null,
    expectedOn: d.expectedOn?.toDate() ?? null,
    walletId: d.walletId ?? null,
    currency: ctx.display,
    linkedExpenseId: d.linkedExpenseId ?? null,
    legacy: false,
    legacyBucketId: d.legacyBucketId ?? null,
    archived: Boolean(d.archived),
    changesFrom: plansIn(d.changesFrom, (n) => display(n, d.currency ?? accountCurrency.get(d.walletId))),
    monthOverrides: plansIn(d.monthOverrides, (n) => display(n, d.currency ?? accountCurrency.get(d.walletId))),
  }));
  const ownIds = new Set(own.map((l) => l.id));
  const legacy = live.items
    .filter((i) => i.type === 'Income' && !ownIds.has(i.itemId) && !i.archived)
    .map((i) =>
      incomeLineFromLegacy(i.itemId, i.bucketId, {
        name: i.name,
        amount: i.planned,
        accountId: i.accountId,
        currency: ctx.display,
        incomeMode: i.incomeMode,
        incomeSubtype: i.incomeSubtype,
        dueDate: i.due,
        recurrence: { frequency: i.frequency },
      })
    )
    .filter((l): l is IncomeLineView => l !== null);
  const incomeLines = [...own, ...legacy];

  const seenTx = new Set<string>();
  const income: IncomeTx[] = [];
  const walletOf = new Map<IncomeTx, string>();
  for (const t of live.transactions) {
    if (seenTx.has(t.id) || t.type !== 'Income') continue;
    seenTx.add(t.id);
    // Older loans carry no subtype: the debt link or the description says so.
    const borrowed = isBorrowing(t) || incomeSubtypeOfTransaction(t) === 'debt_financing';
    const tx: IncomeTx = {
      amount: display(t.amount, accountCurrency.get(t.accountId)),
      date: t.date.toDate(),
      forMonth: t.forMonth ?? null,
      type: t.type,
      incomeSubtype: borrowed ? 'debt_financing' : (t.incomeSubtype ?? null),
      lineId: borrowed ? null : (t.incomeLineId ?? t.bucketItem?.itemId ?? null),
      debtId: borrowed ? (t.linkedDebtId ?? null) : null,
    };
    income.push(tx);
    walletOf.set(tx, t.accountId);
  }
  // Income recorded without picking its line is most likely the line still
  // waiting for that amount in that wallet (within 10%, as monthBudget's
  // incomeMatch): without this it would count as expected and as received.
  const got = new Set(income.filter((t) => t.lineId && countsFor(t) === live.month).map((t) => t.lineId));
  for (const t of income) {
    if (t.lineId || isBorrowing(t) || countsFor(t) !== live.month) continue;
    const line = incomeLines.find((l) => {
      const expected = l.archived || l.mode === 'trickle' || got.has(l.id) || l.walletId !== walletOf.get(t) ? 0 : expectedIn(l, live.month);
      return expected > 0 && Math.abs(t.amount - expected) <= expected * 0.1;
    });
    if (!line) continue;
    t.lineId = line.id;
    got.add(line.id);
  }

  const txById = new Map(live.transactions.map((t) => [t.id, t]));
  const lastPaid = (ids: string[]) => {
    let paidOn: Date | null = null;
    let paidFromWalletId: string | null = null;
    for (const id of ids) {
      const t = txById.get(id);
      const d = t?.date?.toDate();
      if (t && d && (!paidOn || d > paidOn)) {
        paidOn = d;
        paidFromWalletId = t.accountId ?? null;
      }
    }
    return { paidOn, paidFromWalletId };
  };
  const items: MonthItem[] = live.items
    .filter((i) => i.type === 'Expense')
    .map((i) => ({
      id: i.itemId,
      name: i.name,
      basketId: i.bucketId,
      basketName: i.bucketName,
      planned: i.planned,
      paid: i.actual,
      walletId: i.automation.accountId ?? i.accountId ?? live.basketWallet.get(i.bucketId) ?? null,
      due: i.due,
      allowance: i.itemKind === 'allowance',
      funding: i.funding,
      ...lastPaid(i.transactionIds),
      repeatsDay: i.recurring && i.due ? i.due.getDate() : null,
    }));
  items.push(
    ...debtPlanItems({
      month: live.month,
      today: live.today,
      debts: live.debts ?? [],
      items: live.items,
      transactions: live.transactions,
      repaymentItems: live.repaymentItems ?? new Map(),
      lineWallet: (id) => incomeLines.find((l) => l.id === id)?.walletId ?? null,
      display,
      accountCurrency,
    })
  );
  const savingsItems = live.items.filter((i) => i.type === 'Savings');
  const total = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0));

  const goals = live.goals
    .filter((g) => !g.archived)
    .map((g) => ({ id: g.id, name: g.name, target: g.target, targetDate: g.targetDate.toDate(), walletId: g.walletId, sources: g.sources ?? [], alreadySaved: g.alreadySaved ?? 0 }));
  const contributions = live.goalTransfers
    .filter((t) => t.goalId)
    .map((t) => ({ goalId: t.goalId!, amount: display(t.amount, accountCurrency.get(t.toAccountId)), debtId: t.debtId ?? null, date: t.date.toDate() }));

  const byId = new Map<string, FirestoreTransfer>();
  for (const t of live.transfers) byId.set(t.id, t);
  const recordedMoves = [...byId.values()]
    .map((t) => ({
      id: t.id,
      fromAccountId: t.fromAccountId,
      toAccountId: t.toAccountId,
      amount: display(t.amount, accountCurrency.get(t.fromAccountId)),
      date: t.date.toDate(),
      forMonth: t.forMonth ?? null,
      charges: t.charges == null ? null : display(t.charges, accountCurrency.get(t.fromAccountId)),
    }))
    .filter((t) => moveMonth(t) === live.month);

  return {
    month: live.month,
    today: live.today,
    currency: ctx.display,
    incomeLines,
    income,
    items,
    basketSavings: { planned: total(savingsItems.map((i) => i.planned)), committed: total(savingsItems.map((i) => Math.max(i.planned, i.actual))) },
    goals,
    contributions,
    recordedMoves,
    resolutions: live.resolutions.map((r) => ({ fromWalletId: r.fromWalletId, toWalletId: r.toWalletId, month: r.month, amount: r.amount, how: r.how, itemIds: r.itemIds ?? null })),
    wallets: live.accounts.map((a) => ({ ...a, id: a.id })),
  };
}
