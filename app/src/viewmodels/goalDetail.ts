// A savings goal's page (money planning brief, revision 4, 4.3): B7 the
// Plan view, B7b the History view, B14 Add money, and B8's line under the
// sources. Pure: the sample month proves the figures (test/goalDetail).

import { andList } from './budgetPages';
import { goalPlan, type GoalPlan } from './goals';
import { ringShare } from './budgetCard';
import { waysToMove, type FeeWallet } from './walletFees';
import type { IncomeLineView } from './incomeLines';
import type { MonthGoal } from './moneyMonth';
import type { GoalSource } from '@/src/shared/firestore/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const monthYear = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const r2 = (n: number) => Math.round(n * 100) / 100;
const nth = (day: number) => `${day}${day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th'}`;

/** A transfer into the goal's wallet tagged with the goal. */
export interface GoalMove {
  id: string;
  amount: number;
  date: Date;
  fromWalletId: string | null;
  debtId: string | null;
}

export interface GoalContext {
  goal: MonthGoal & { alreadySaved?: number };
  moves: GoalMove[];
  incomeLines: IncomeLineView[];
  today: Date;
  currency: string;
  fmt: (n: number) => string;
  walletName: (id: string) => string;
  debtName: (id: string) => string;
}

export interface GoalRow {
  key: string;
  name: string;
  detail: string;
  amount: number | null;
  caption?: string;
  captionTone?: 'muted' | 'good' | 'warning' | 'link';
  ring?: { share: number; tone: 'primary' | 'warning' };
  href?: string;
}

export interface GoalDetail {
  title: string;
  plan: GoalPlan;
  hero: { label: string; figure: number; line: string; percent: number; stats: { label: string; value: string }[] };
  planRows: GoalRow[];
  callout: { tone: 'info' | 'warning' | 'success'; title: string; text: string; action: { label: string; href: string } | null };
  history: GoalRow[];
  /** What is still to move this month (Add money's suggested amount). */
  stillThisMonth: number;
}

/** Saved: what was there when the goal was made plus every move tagged to it. */
export function goalSaved(goal: { alreadySaved?: number }, moves: GoalMove[]): number {
  return r2((goal.alreadySaved ?? 0) + moves.reduce((s, m) => s + m.amount, 0));
}

function sourceRow(s: GoalSource, i: number, ctx: GoalContext): GoalRow {
  const goalWallet = ctx.walletName(ctx.goal.walletId);
  if (s.type === 'income') {
    const line = ctx.incomeLines.find((l) => l.id === s.incomeLineId);
    const from = line?.walletId ? ctx.walletName(line.walletId) : (line?.name ?? 'an income');
    const day = line?.expectedOn ? ` on the ${nth(line.expectedOn.getDate())}` : '';
    if ((s.mode ?? 'fixed') === 'left_over') return { key: `s${i}`, name: `What is left of ${line?.name ?? 'an income'}`, detail: `Moved to ${goalWallet} at the end of the month`, amount: null, caption: 'Left over' };
    return { key: `s${i}`, name: ctx.goal.sources.filter((x) => x.type === 'income').length > 1 ? `From ${line?.name ?? 'income'}` : 'Monthly saving', detail: `From ${from}${day}, moved to ${goalWallet}`, amount: s.amount ?? 0, href: line ? `/budget/income/${line.id}` : undefined };
  }
  if (s.type === 'loan') return { key: `s${i}`, name: `From ${s.debtId ? ctx.debtName(s.debtId) : 'a loan'}`, detail: 'Part of a loan, linked in Debts', amount: s.amount ?? 0, href: s.debtId ? `/debts/${s.debtId}` : undefined };
  return { key: `s${i}`, name: 'One-off', detail: `Added once to ${goalWallet}`, amount: s.amount ?? 0 };
}

export function goalDetail(ctx: GoalContext): GoalDetail {
  const { goal, fmt, today } = ctx;
  const saved = goalSaved(goal, ctx.moves);
  const plan = goalPlan(goal, saved, today, ctx.currency);
  const by = monthYear(goal.targetDate);
  const wallet = ctx.walletName(goal.walletId);
  const thisMonth = monthKey(today);
  const movedThisMonth = r2(ctx.moves.filter((m) => !m.debtId && monthKey(m.date) === thisMonth).reduce((s, m) => s + m.amount, 0));
  const stillThisMonth = r2(Math.max(0, plan.planned - movedThisMonth));

  const planRows: GoalRow[] = goal.sources.map((s, i) => sourceRow(s, i, ctx));
  if (plan.planned > 0) planRows.push({ key: 'month', name: 'This month', detail: `${fmt(movedThisMonth)} moved, ${fmt(stillThisMonth)} still to move`, amount: movedThisMonth, href: '/budget/transfers' });
  planRows.push({ key: 'wallet', name: 'Wallet', detail: `${wallet}, savings wallet`, amount: null, href: `/wallets/${goal.walletId}` });

  let callout: GoalDetail['callout'];
  if (plan.status === 'reached') callout = { tone: 'success', title: 'Goal reached', text: `${fmt(saved)} saved of ${fmt(goal.target)}.`, action: null };
  else if (plan.status === 'on_track') callout = { tone: 'info', title: `On track for ${by}`, text: `Keep ${fmt(plan.planned)} a month and you reach ${fmt(goal.target)}${plan.spare > 0.004 ? ` with ${fmt(plan.spare)} to spare` : ''}.`, action: null };
  else if (plan.status === 'behind') callout = { tone: 'warning', title: `Behind by ${fmt(plan.behindBy)} a month`, text: `It needs ${fmt(plan.neededMonthly)} a month to reach ${fmt(goal.target)} by ${by}. ${fmt(plan.planned)} is planned.`, action: { label: 'Plan more', href: `/budget/savings/${goal.id}/edit` } };
  else callout = { tone: 'warning', title: 'Nothing planned yet', text: `It needs ${fmt(plan.neededMonthly)} a month to reach ${fmt(goal.target)} by ${by}.`, action: { label: 'Plan it', href: `/budget/savings/${goal.id}/edit` } };

  // History: newest first. A monthly move is read against the plan.
  const monthly = plan.planned;
  const fixedIncome = goal.sources.some((s) => s.type === 'income' && (s.mode ?? 'fixed') === 'fixed');
  const history: GoalRow[] = [...ctx.moves]
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .map((m) => {
      if (m.debtId) return { key: m.id, name: `Part of ${ctx.debtName(m.debtId)}`, detail: `${short(m.date)}, linked to the loan in Debts`, amount: m.amount, caption: 'from a loan', captionTone: 'link', ring: { share: 1, tone: 'primary' }, href: `/debts/${m.debtId}` };
      const from = m.fromWalletId ? `from ${ctx.walletName(m.fromWalletId)}` : 'added';
      const base = { key: m.id, name: fixedIncome ? 'Monthly saving' : 'Added', detail: `${short(m.date)}, ${from}`, amount: m.amount };
      if (!(monthly > 0)) return { ...base, ring: { share: 1, tone: 'primary' } };
      if (m.amount >= monthly - 0.004) return { ...base, caption: 'in full', captionTone: 'good', ring: { share: 1, tone: 'primary' } };
      const gap = r2(monthly - m.amount);
      return monthKey(m.date) === thisMonth
        ? { ...base, caption: `${fmt(gap)} to come`, captionTone: 'muted', ring: { share: ringShare(m.amount, monthly), tone: 'primary' } }
        : { ...base, caption: `${fmt(gap)} short`, captionTone: 'warning', ring: { share: ringShare(m.amount, monthly), tone: 'warning' } };
    });
  if ((goal.alreadySaved ?? 0) > 0) history.push({ key: 'start', name: 'Already saved', detail: 'When the goal was made', amount: goal.alreadySaved!, ring: { share: 1, tone: 'primary' } });

  return {
    title: goal.name,
    plan,
    hero: {
      label: `Saved in ${wallet}`,
      figure: saved,
      line: `of ${fmt(goal.target)} by ${by}`,
      percent: plan.percent,
      stats: [
        { label: 'Left', value: fmt(plan.left) },
        { label: 'Months left', value: String(plan.months) },
        { label: 'Needed a month', value: fmt(plan.neededMonthly) },
      ],
    },
    planRows,
    callout,
    history,
    stillThisMonth,
  };
}

/** B14: where the money can come from, cheapest first marked. */
export interface AddMoneyOption {
  key: string;
  walletId: string | null;
  debtId: string | null;
  name: string;
  detail: string;
  fee: number | null;
  cheapest: boolean;
}

export function addMoneyOptions(input: {
  amount: number;
  goalWalletId: string;
  wallets: (FeeWallet & { id: string; name: string; type: string; balance: number })[];
  fmt: (n: number) => string;
  walletName: (id: string) => string;
}): AddMoneyOption[] {
  const to = input.wallets.find((w) => w.id === input.goalWalletId);
  const goalWallet = input.walletName(input.goalWalletId);
  const opts: AddMoneyOption[] = input.wallets
    .filter((w) => w.id !== input.goalWalletId && w.type !== 'Savings Account' && w.balance > 0.004)
    .map((w) => {
      const chosen = input.amount > 0 ? waysToMove(w, to, input.amount, 'cheapest').chosen : null;
      return { key: w.id, walletId: w.id, debtId: null, name: w.name, detail: `Has ${input.fmt(w.balance)}. Moved to ${goalWallet}`, fee: chosen?.known ? chosen.fee : null, cheapest: false };
    })
    .sort((a, b) => (a.fee ?? Infinity) - (b.fee ?? Infinity) || a.name.localeCompare(b.name));
  const known = opts.filter((o) => o.fee !== null);
  if (known.length > 1 || (known.length === 1 && opts.length > 1)) known[0].cheapest = true;
  opts.push({ key: 'loan', walletId: null, debtId: null, name: 'Part of a loan', detail: 'Pick a loan from Debts, no charge', fee: 0, cheapest: false });
  return opts;
}

/** B14's line under the amount. */
export function addMoneyHint(amount: number, stillThisMonth: number, monthly: number, fmt: (n: number) => string): string | null {
  if (!(amount > 0)) return null;
  if (monthly > 0 && Math.abs(amount - stillThisMonth) <= 0.004 && stillThisMonth > 0) return `Finishes this month's ${fmt(monthly)}`;
  if (monthly > 0 && amount < stillThisMonth) return `${fmt(r2(stillThisMonth - amount))} of this month's ${fmt(monthly)} still to move after this`;
  if (monthly > 0 && amount > stillThisMonth) return `${fmt(r2(amount - stillThisMonth))} more than this month's plan`;
  return null;
}

/** B8's line under the sources: what the plan reaches. */
export function newGoalLine(input: { target: number; targetDate: Date | null; sources: GoalSource[]; lineName: (id: string) => string; today: Date; currency: string; alreadySaved: number; fmt: (n: number) => string }): { tone: 'success' | 'warning'; text: string } | null {
  if (!(input.target > 0) || !input.targetDate) return null;
  const plan = goalPlan({ target: input.target, targetDate: input.targetDate, sources: input.sources }, input.alreadySaved, input.today, input.currency);
  const by = monthYear(input.targetDate);
  const fixed = input.sources.filter((s) => (s.mode ?? 'fixed') === 'fixed' && (s.amount ?? 0) > 0);
  const leftOver = input.sources.filter((s) => s.mode === 'left_over');
  const names = (xs: GoalSource[]) => andList(xs.map((s) => (s.type === 'income' && s.incomeLineId ? input.lineName(s.incomeLineId) : s.type === 'loan' ? 'The loan' : 'The one-off')));
  if (plan.status === 'reached') return { tone: 'success', text: `${input.fmt(input.alreadySaved)} is already saved: the goal is reached.` };
  if (plan.status === 'on_track') return { tone: 'success', text: `${names(fixed)}${fixed.length === 1 ? ' alone' : ''} ${fixed.length === 1 ? 'reaches' : 'reach'} ${input.fmt(input.target)} by ${by}.${leftOver.length ? ` ${names(leftOver)} ${leftOver.length === 1 ? 'gets' : 'get'} you there sooner.` : ''}` };
  if (plan.status === 'behind') return { tone: 'warning', text: `It needs ${input.fmt(plan.neededMonthly)} a month to reach ${input.fmt(input.target)} by ${by}. ${input.fmt(plan.planned)} is planned${leftOver.length ? `, plus what is left of ${names(leftOver)}` : ''}.` };
  return { tone: 'warning', text: `It needs ${input.fmt(plan.neededMonthly)} a month to reach ${input.fmt(input.target)} by ${by}.${leftOver.length ? ` What is left of ${names(leftOver)} may cover it.` : ''}` };
}
