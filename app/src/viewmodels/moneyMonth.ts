// The money month (money planning brief, revision 4, section 2): every
// figure the Budget pages show for one month, from income lines, items,
// goals and moves. Pure; the sample month (moneyMonthSample.ts) proves it
// in test 7. Phase 2's screens read this through a hook.
//
// Rules (section 2):
//   - Next 7 days: unpaid payment items due today to today + 6 inclusive;
//     allowances never count, nor items already paid.
//   - Overdue: unpaid payment items due before today.
//   - Needs a move: what is left to move for expense items whose money has
//     arrived; a share waiting for income not yet received is not counted.
//   - Moves count for the month they are for (forMonth), and paid another
//     way leaves the money to move.
//
// The report (owner, 20 Dec 2026): Budget shows the whole month, so `plan`
// and `soFar` count every source and every use. Borrowed money stays apart
// from income (`income` never holds it) but is part of what there is to
// spend, or a month paid for by a loan reads as a deficit:
//   - a loan counts what arrived this month, or what it pays for this
//     month when it came earlier; a planned one counts when expected;
//   - coming in = income (received when it beat the plan), other income
//     and borrowed money; going out = spending and savings, each at least
//     what was really spent or saved, and spending outside the plan.

import { countsFor, expectedIn, isBorrowing, type IncomeLineView, type IncomeTx } from './incomeLines';
import { goalPlan, savedFor, type GoalPlan } from './goals';
import { wholePercent } from './budgetCard';
import { movesForMonth, type MoveRecorded, type MoveResolutionInput, type PairMove } from './plans/plannedTransfers';
import type { FeeWallet, MoveWay } from './walletFees';
import type { GoalSource } from '@/src/shared/firestore/types';

/** The managed basket of dated repayments (shared/firestore/debtSchedule.ts). */
export const REPAYMENTS_BASKET = 'debt-repayments';
/** Repayments that live on their debt only (shared/budget/debtPlanItems.ts). */
export const DEBT_PLANS_BASKET = 'debt-plans';

export interface MonthItem {
  id: string;
  name: string;
  basketId: string;
  basketName: string;
  planned: number;
  paid: number;
  /** The wallet it is paid from. */
  walletId: string | null;
  due: Date | null;
  /** A spending allowance (Food's weekly amount), not a payment due. */
  allowance?: boolean;
  funding: { lineId: string; amount: number }[];
  /** When it was last paid this month, and from which wallet (B4, B5). */
  paidOn?: Date | null;
  paidFromWalletId?: string | null;
  /** Repeats monthly: the day of the month (B5's "Repeats every month on the 12th"). */
  repeatsDay?: number | null;
  /** A repayment read from its debt, not a basket item: it opens the debt. */
  debtId?: string | null;
}

export interface MonthGoal {
  id: string;
  name: string;
  target: number;
  targetDate: Date;
  walletId: string;
  sources: GoalSource[];
  /** Already in the wallet for this goal when it was made (B8). */
  alreadySaved?: number;
}

export interface MonthContribution {
  goalId: string;
  amount: number;
  debtId?: string | null;
  date: Date;
}

export interface MoneyMonthInput {
  month: string;
  today: Date;
  currency: string;
  incomeLines: IncomeLineView[];
  /** Income received (any month: each counts for its forMonth). */
  income: IncomeTx[];
  items: MonthItem[];
  goals: MonthGoal[];
  contributions: MonthContribution[];
  recordedMoves: MoveRecorded[];
  resolutions: MoveResolutionInput[];
  wallets: (FeeWallet & { id: string })[];
  /**
   * Loans paying for items (3.3): never income, but a source of money to
   * move from the wallet the loan lands in. `key` is the funding key
   * ("debt:<id>"); received when the loan has come in.
   */
  loans?: { key: string; name: string; walletId: string | null; received: number; expected?: number; expectedOn?: Date | null }[];
  /** Savings basket items: planned, and planned or saved, whichever is more. */
  basketSavings?: { planned: number; committed: number };
  /** The month as recorded, whatever it was recorded against. */
  actuals?: { spent: number; saved: number; withdrawn: number; unplannedSpent: number; fees: number };
  preferFor?: (fromWalletId: string, toWalletId: string) => 'cheapest' | MoveWay;
}

export interface MoneyMonth {
  expenses: { planned: number; paid: number; toGo: number; percent: number; next7Days: number; overdue: number; needsMove: number };
  income: { expected: number; received: number; toCome: number; percent: number; planned: number; notPlanned: number; perLine: { id: string; name: string; expected: number; received: number; planned: number }[] };
  savings: { saved: number; target: number; percent: number; plannedThisMonth: number; fromLoans: number; goals: (GoalPlan & { id: string; name: string })[] };
  transfers: { total: number; moved: number; toGo: number; percent: number; chargesDue: number; chargesPaid: number; paidOtherWay: number; moves: PairMove[] };
  /** Loan money this month. `arrived` came in this month; `earlier` came before and pays for this month. */
  borrowed: { total: number; arrived: number; earlier: number; expected: number; perLoan: BorrowedLoan[] };
  /** Income received with no income line to count it. */
  otherIncome: number;
  plan: { comingIn: number; income: number; spending: number; saving: number; left: number };
  soFar: { cameIn: number; income: number; borrowed: number; spent: number; saved: number; fromSavings: number };
}

export interface BorrowedLoan {
  key: string;
  debtId: string | null;
  name: string;
  walletId: string | null;
  amount: number;
  state: 'arrived' | 'earlier' | 'expected';
  on: Date | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0));
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function moneyMonth(input: MoneyMonthInput): MoneyMonth {
  const { month, today } = input;
  const start = dayStart(today);
  const in7 = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  const left = (i: MonthItem) => Math.max(0, r2(i.planned - i.paid));
  const unpaidPayments = input.items.filter((i) => !i.allowance && left(i) > 0.004 && i.due);

  // Moves: expense items' shares and goals' income sources, per wallet pair.
  const receivedOf = (lineId: string) => sum(input.income.filter((t) => t.lineId === lineId && !isBorrowing(t) && countsFor(t) === month).map((t) => t.amount));
  const lines = [
    ...input.incomeLines.map((l) => ({ itemId: l.id, name: l.name, walletId: l.walletId, received: receivedOf(l.id) })),
    ...(input.loans ?? []).map((l) => ({ itemId: l.key, name: l.name, walletId: l.walletId, received: l.received })),
  ];
  const goalShares = input.goals.flatMap((g) =>
    g.sources
      .filter((s) => s.type === 'income' && s.incomeLineId && (s.mode ?? 'fixed') === 'fixed' && (s.amount ?? 0) > 0)
      .map((s) => ({ itemId: g.id, name: g.name, bucketName: 'Savings', fundingLineId: s.incomeLineId!, walletId: g.walletId, amount: s.amount!, planned: s.amount!, due: monthEnd(month), savings: true }))
  );
  const itemShares = input.items.flatMap((i) => i.funding.map((f) => ({ itemId: i.id, name: i.name, bucketName: i.basketName, fundingLineId: f.lineId, walletId: i.walletId, amount: f.amount, planned: f.amount, due: i.due, savings: false })));
  const walletById = new Map(input.wallets.map((w) => [w.id, w]));
  const moves = movesForMonth({ month, lines, items: [...itemShares, ...goalShares], recorded: input.recordedMoves, resolutions: input.resolutions, wallet: (id) => walletById.get(id), preferFor: input.preferFor });

  const plannedExp = sum(input.items.map((i) => i.planned));
  const paidExp = sum(input.items.map((i) => i.paid));
  const expenses = {
    planned: plannedExp,
    paid: paidExp,
    toGo: r2(plannedExp - paidExp),
    percent: wholePercent(paidExp, plannedExp),
    next7Days: sum(unpaidPayments.filter((i) => i.due! >= start && i.due! < in7).map(left)),
    overdue: sum(unpaidPayments.filter((i) => i.due! < start).map(left)),
    needsMove: sum(moves.filter((m) => !m.savingsOnly && !m.waiting).map((m) => m.toGo)),
  };

  const goalPlannedFrom = (lineId: string) => sum(input.goals.flatMap((g) => g.sources.filter((s) => s.type === 'income' && s.incomeLineId === lineId && (s.mode ?? 'fixed') === 'fixed').map((s) => s.amount ?? 0)));
  const perLine = input.incomeLines
    .filter((l) => !l.archived)
    .map((l) => ({
      id: l.id,
      name: l.name,
      expected: expectedIn(l, month),
      received: receivedOf(l.id),
      planned: r2(sum(input.items.flatMap((i) => i.funding.filter((f) => f.lineId === l.id).map((f) => f.amount))) + goalPlannedFrom(l.id)),
    }));
  const expected = sum(perLine.map((l) => l.expected));
  const received = sum(perLine.map((l) => l.received));
  const plannedInc = sum(perLine.map((l) => l.planned));
  const income = { expected, received, toCome: r2(Math.max(0, expected - received)), percent: wholePercent(received, expected), planned: plannedInc, notPlanned: r2(Math.max(0, expected - plannedInc)), perLine };

  const goals = input.goals.map((g) => ({ id: g.id, name: g.name, ...goalPlan(g, (g.alreadySaved ?? 0) + savedFor(g.id, input.contributions), today, input.currency) }));
  const saved = sum(goals.map((g) => g.saved));
  const target = sum(input.goals.map((g) => g.target));
  const savings = {
    saved,
    target,
    percent: wholePercent(saved, target),
    plannedThisMonth: sum(goals.map((g) => g.planned)),
    fromLoans: sum(input.contributions.filter((c) => c.debtId).map((c) => c.amount)),
    goals,
  };

  const total = sum(moves.map((m) => m.total));
  const moved = sum(moves.map((m) => Math.min(m.moved, m.total)));
  const transfers = {
    total,
    moved,
    toGo: sum(moves.map((m) => m.toGo)),
    percent: wholePercent(moved, total),
    chargesDue: sum(moves.map((m) => m.chargeDue)),
    chargesPaid: sum(moves.map((m) => m.chargesPaid)),
    paidOtherWay: sum(input.resolutions.filter((r) => r.month === month).map((r) => r.amount)),
    moves,
  };

  const borrowed = borrowedIn(input);
  const thisMonth = input.contributions.filter((c) => countsFor(c) === month);
  const lineIds = new Set(perLine.map((l) => l.id));
  const otherIncome = sum(input.income.filter((t) => !isBorrowing(t) && countsFor(t) === month && !(t.lineId && lineIds.has(t.lineId))).map((t) => t.amount));
  const act = input.actuals;
  const debtPaid = sum(input.items.filter((i) => i.debtId).map((i) => i.paid));
  const outside = act ? Math.max(0, r2(act.unplannedSpent + act.fees - debtPaid)) : 0;
  const toGoals = sum(thisMonth.filter((c) => !c.debtId).map((c) => c.amount));
  const loansToGoals = sum(thisMonth.filter((c) => c.debtId).map((c) => c.amount));
  const planIncome = r2(sum(perLine.map((l) => Math.max(l.expected, l.received))) + otherIncome);
  const comingIn = r2(planIncome + borrowed.total);
  const spending = r2(sum(input.items.map((i) => Math.max(i.planned, i.paid))) + outside);
  const saving = r2(Math.max(savings.plannedThisMonth, toGoals) + loansToGoals + (input.basketSavings?.committed ?? 0));
  const plan = { comingIn, income: planIncome, spending, saving, left: r2(comingIn - spending - saving) };

  const gotIncome = r2(received + otherIncome);
  const netSaved = act ? r2(act.saved - act.withdrawn) : r2(toGoals + loansToGoals);
  const soFar = {
    cameIn: r2(gotIncome + borrowed.arrived),
    income: gotIncome,
    borrowed: borrowed.arrived,
    spent: act ? act.spent : paidExp,
    saved: Math.max(0, netSaved),
    fromSavings: Math.max(0, r2(-netSaved)),
  };

  return { expenses, income, savings, transfers, borrowed, otherIncome, plan, soFar };
}

/** Each loan's money in the month (see the report's rules above). */
function borrowedIn(input: MoneyMonthInput): MoneyMonth['borrowed'] {
  const { month } = input;
  const keyOf = (debtId: string | null | undefined) => (debtId ? `debt:${debtId}` : 'loan');
  const arrived = new Map<string, { amount: number; on: Date }>();
  for (const t of input.income) {
    if (!isBorrowing(t) || countsFor(t) !== month) continue;
    const at = arrived.get(keyOf(t.debtId));
    arrived.set(keyOf(t.debtId), { amount: r2((at?.amount ?? 0) + t.amount), on: at && at.on > t.date ? at.on : t.date });
  }
  const used = new Map<string, number>();
  const addUse = (key: string, amount: number) => used.set(key, r2((used.get(key) ?? 0) + amount));
  for (const i of input.items) for (const f of i.funding) if (f.lineId.startsWith('debt:')) addUse(f.lineId, f.amount);
  for (const c of input.contributions) if (c.debtId && countsFor(c) === month) addUse(keyOf(c.debtId), c.amount);

  const loans = new Map((input.loans ?? []).map((l) => [l.key, l]));
  const perLoan: BorrowedLoan[] = [];
  for (const key of new Set([...arrived.keys(), ...loans.keys()])) {
    const loan = loans.get(key);
    const at = arrived.get(key);
    const base = { key, debtId: key.startsWith('debt:') ? key.slice(5) : null, name: loan?.name ?? 'Borrowed money', walletId: loan?.walletId ?? null };
    if (at) perLoan.push({ ...base, amount: at.amount, state: 'arrived', on: at.on });
    if (!loan) continue;
    if (loan.received <= 0.004) {
      // Planned: money to spend only in the month it is expected.
      if (!at && (loan.expected ?? 0) > 0.004 && loan.expectedOn && countsFor({ date: loan.expectedOn }) === month) perLoan.push({ ...base, amount: loan.expected!, state: 'expected', on: loan.expectedOn });
      continue;
    }
    const before = r2(Math.min(used.get(key) ?? 0, loan.received) - (at?.amount ?? 0));
    if (before > 0.004) perLoan.push({ ...base, key: `${key}:earlier`, amount: before, state: 'earlier', on: null });
  }
  const of = (state: BorrowedLoan['state']) => sum(perLoan.filter((l) => l.state === state).map((l) => l.amount));
  return { total: sum(perLoan.map((l) => l.amount)), arrived: of('arrived'), earlier: of('earlier'), expected: of('expected'), perLoan };
}

function monthEnd(month: string): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0);
}
