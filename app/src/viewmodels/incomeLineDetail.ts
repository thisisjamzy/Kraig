// One income line's page (money planning brief, revision 4, 3.2): B11 a
// lump sum (Salary), B12 an investment return (Bond coupon), B13 a trickle
// (Shop sales). Pure: worked out from the money month and the line's own
// receipts, so the sample month proves the figures (test/incomeLineDetail).

import { andList, itemHref, type PageContext } from './budgetPages';
import { incomeProgress, returnsFor, type IncomeLineView } from './incomeLines';
import { ringShare } from './budgetCard';
import { DEBT_PLANS_BASKET } from './moneyMonth';
import type { IncomeLineKind } from '@/src/shared/firestore/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const long = (d: Date) => `${short(d)} ${d.getFullYear()}`;
const r2 = (n: number) => Math.round(n * 100) / 100;
const ORDINAL = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];

export const INCOME_KIND_LABEL: Record<IncomeLineKind, string> = {
  salary: 'Salary',
  investment_return: 'Investment return',
  business: 'Business',
  freelance: 'Freelance',
  other: 'Other',
};

export interface Receipt {
  id: string;
  amount: number;
  date: Date;
  walletId: string | null;
}

export interface LinkedExpense {
  id: string;
  name: string;
  amount: number;
  date: Date;
  walletId: string | null;
}

/** Spending linked to the line from the transaction itself (fundingLineId). */
export interface LineSpend {
  id: string;
  name: string;
  amount: number;
  date: Date;
  walletId: string | null;
  /** The basket item it paid, if any. */
  itemId: string | null;
}

export interface PayForRow {
  key: string;
  name: string;
  detail: string;
  amount: number;
  /** Share of what the line brings this month, for its bar. */
  share: number;
  tone: 'primary' | 'info' | 'warning';
  href?: string;
}

export interface IncomeLineDetail {
  line: IncomeLineView;
  title: string;
  hero: { label: string; figure: number; line: string; pills: string[] };
  /** B13: day of month, received against planned, ahead or behind. */
  pace: { day: string; figures: string; share: number; text: string; ahead: boolean } | null;
  /** B12: the expense it comes back from, and what has come back. */
  investment: {
    expense: { name: string; detail: string; amount: number; href: string } | null;
    returned: { figures: string; share: number; text: string };
    history: { key: string; name: string; detail: string; amount: number }[];
  } | null;
  payFor: PayForRow[];
  payForTitle: string;
  next: { name: string; detail: string; amount: number } | null;
  lastDays: { key: string; name: string; detail: string; amount: number }[];
  /** Every payment this month that says it was paid from this income, newest first. */
  spent: { key: string; name: string; detail: string; amount: number; href: string }[];
  notPlanned: number;
  actions: { secondary: { label: string; href: string }; primary: { label: string; href: string } };
}

/** Add transaction as income on this line, prefilled (Mark received, Add sale). */
export function receiveHref(line: IncomeLineView, month: string, amount: number | null): string {
  const q = new URLSearchParams({ type: 'income', incomeLine: line.id, forMonth: month, note: line.name });
  if (line.walletId) q.set('from', line.walletId);
  if (amount && amount > 0) q.set('amount', String(amount));
  return `/add-transaction?${q.toString()}`;
}

function cadenceText(line: IncomeLineView): string {
  const c = (line.cadence ?? 'Monthly').toLowerCase();
  if (c === 'once') return 'Comes once.';
  const day = line.expectedOn?.getDate();
  const nth = day ? `${day}${day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th'}` : null;
  if (c === 'monthly') return nth ? `Comes every month on the ${nth}.` : 'Comes every month.';
  if (c === 'weekly') return 'Comes every week.';
  if (c === 'quarterly') return 'Comes every three months.';
  if (c === 'yearly') return 'Comes once a year.';
  return `Comes ${c}.`;
}

export function incomeLineDetail(ctx: PageContext, lineId: string, receipts: Receipt[], expense: LinkedExpense | null, spends: LineSpend[] = []): IncomeLineDetail | null {
  const { input, month: mm, fmt, walletName } = ctx;
  const line = input.incomeLines.find((l) => l.id === lineId);
  if (!line) return null;
  const month = input.month;
  const wallet = line.walletId ? walletName(line.walletId) : 'no wallet';
  const kind = INCOME_KIND_LABEL[line.kind] ?? 'Other';
  const progress = incomeProgress(line, month, input.income, input.today);
  const per = mm.income.perLine.find((p) => p.id === lineId);
  const expected = per?.expected ?? progress.expected;
  const received = per?.received ?? progress.received;
  const planned = per?.planned ?? 0;
  // Paid from it on the transaction (owner, 21 Dec 2026). One paying an
  // item this line already plans for is inside that plan; the rest is
  // spending without a plan and uses up what was not planned.
  const monthOfDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const planned_ = new Set(input.items.filter((i) => i.funding.some((f) => f.lineId === lineId && f.amount > 0)).map((i) => i.id));
  const monthSpends = spends.filter((s) => monthOfDate(s.date) === input.month).sort((a, b) => b.date.getTime() - a.date.getTime());
  const unplannedSpent = r2(monthSpends.filter((s) => !s.itemId || !planned_.has(s.itemId)).reduce((sum, s) => sum + s.amount, 0));
  const notPlanned = r2(Math.max(0, expected - planned - unplannedSpent));
  const done = expected > 0 && received >= expected - 0.004;
  const monthReceipts = input.income.filter((t) => t.lineId === lineId && (t.forMonth || `${t.date.getFullYear()}-${String(t.date.getMonth() + 1).padStart(2, '0')}`) === month);
  const lastIn = monthReceipts.reduce<Date | null>((at, t) => (!at || t.date > at ? t.date : at), null);
  const trickle = line.mode === 'trickle';

  // What it pays for: items paid straight from its wallet together, the rest by basket, goals, then what is left.
  const shares = input.items.flatMap((i) => i.funding.filter((f) => f.lineId === lineId && f.amount > 0).map((f) => ({ item: i, amount: f.amount })));
  const straight = shares.filter((s) => s.item.walletId === line.walletId);
  const moved = shares.filter((s) => s.item.walletId !== line.walletId);
  const denom = Math.max(expected, 1);
  // Repayments read from a debt have no basket page: they open Debts.
  const basketHref = (id: string) => (id === DEBT_PLANS_BASKET ? '/debts' : `/baskets/${id}`);
  const payFor: PayForRow[] = [];
  if (straight.length) {
    const baskets = [...new Set(straight.map((s) => s.item.basketName))];
    const amount = r2(straight.reduce((s, x) => s + x.amount, 0));
    payFor.push({ key: 'straight', name: andList(baskets), detail: `Paid straight from ${wallet}`, amount, share: ringShare(amount, denom), tone: 'primary', href: baskets.length === 1 ? basketHref(straight[0].item.basketId) : undefined });
  }
  const byBasket = new Map<string, typeof moved>();
  for (const s of moved) byBasket.set(s.item.basketId, [...(byBasket.get(s.item.basketId) ?? []), s]);
  for (const [basketId, list] of byBasket) {
    const amount = r2(list.reduce((s, x) => s + x.amount, 0));
    const to = list[0].item.walletId ? walletName(list[0].item.walletId) : 'another wallet';
    const first = list.map((x) => x.item.due).filter((d): d is Date => Boolean(d)).sort((a, b) => a.getTime() - b.getTime())[0];
    if (list.length === 1) payFor.push({ key: basketId, name: list[0].item.name, detail: `${list[0].item.basketName}, moved to ${to}${first ? ` by ${short(first)}` : ''}`, amount, share: ringShare(amount, denom), tone: 'primary', href: itemHref(list[0].item) });
    else payFor.push({ key: basketId, name: list[0].item.basketName, detail: `Basket, moved ${wallet} to ${to}`, amount, share: ringShare(amount, denom), tone: 'primary', href: basketHref(basketId) });
  }
  const goalShares = input.goals.flatMap((g) => g.sources.filter((s) => s.type === 'income' && s.incomeLineId === lineId && (s.mode ?? 'fixed') === 'fixed' && (s.amount ?? 0) > 0).map((s) => ({ goal: g, amount: s.amount! })));
  if (goalShares.length) {
    const amount = r2(goalShares.reduce((s, x) => s + x.amount, 0));
    const walletIds = [...new Set(goalShares.map((x) => x.goal.walletId))];
    const detail = walletIds.length === 1 && walletIds[0] !== line.walletId ? `Moved ${wallet} to ${walletName(walletIds[0])}` : andList(goalShares.map((x) => x.goal.name));
    payFor.push({ key: 'goals', name: goalShares.length === 1 ? goalShares[0].goal.name : 'Savings goals', detail, amount, share: ringShare(amount, denom), tone: 'info', href: '/budget/savings' });
  }
  if (unplannedSpent > 0.004) {
    const n = monthSpends.filter((s) => !s.itemId || !planned_.has(s.itemId)).length;
    payFor.push({ key: 'unplanned', name: 'Spent without a plan', detail: n === 1 ? '1 payment, listed below' : `${n} payments, listed below`, amount: unplannedSpent, share: ringShare(unplannedSpent, denom), tone: 'primary' });
  }
  if (notPlanned > 0.004) {
    const uses = shares.length + goalShares.length;
    payFor.push({ key: 'left', name: 'Not planned yet', detail: trickle ? `Left after its ${uses === 1 ? 'one use' : `${['no', 'one', 'two', 'three', 'four', 'five'][uses] ?? uses} uses`}` : `Still sitting in ${wallet} with no job`, amount: notPlanned, share: ringShare(notPlanned, denom), tone: 'warning' });
  }

  // B13: the pace card and the last few days.
  let pace: IncomeLineDetail['pace'] = null;
  const lastDays: IncomeLineDetail['lastDays'] = [];
  if (trickle && progress.plannedByToday !== null) {
    const [y, m] = month.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    const nowMonth = `${input.today.getFullYear()}-${String(input.today.getMonth() + 1).padStart(2, '0')}`;
    const day = nowMonth === month ? input.today.getDate() : nowMonth > month ? days : 0;
    const ahead = (progress.aheadBy ?? 0) >= 0;
    pace = {
      day: `Day ${day} of ${days}`,
      figures: `${fmt(received)} of ${fmt(expected)}`,
      share: ringShare(received, expected),
      text: `Planned by today: ${fmt(progress.plannedByToday)}. ${ahead ? `You are ${fmt(progress.aheadBy ?? 0)} ahead.` : `You are ${fmt(-(progress.aheadBy ?? 0))} behind.`}`,
      ahead,
    };
    const byDay = new Map<string, { date: Date; amount: number; count: number }>();
    for (const t of monthReceipts) {
      const k = short(t.date);
      const d = byDay.get(k) ?? { date: t.date, amount: 0, count: 0 };
      d.amount = r2(d.amount + t.amount);
      d.count += 1;
      byDay.set(k, d);
    }
    for (const [k, d] of [...byDay.entries()].sort((a, b) => b[1].date.getTime() - a[1].date.getTime()).slice(0, 3)) lastDays.push({ key: k, name: k, detail: d.count === 1 ? '1 sale' : `${d.count} sales`, amount: d.amount });
  }

  // B12: the investment it comes back from.
  let investment: IncomeLineDetail['investment'] = null;
  if (line.kind === 'investment_return') {
    const all = [...receipts].sort((a, b) => a.date.getTime() - b.date.getTime());
    const ret = returnsFor(expense?.amount ?? 0, all.map((r) => r.amount));
    const after = done ? ret.returned : r2(ret.returned + expected);
    const afterPct = expense && expense.amount > 0 ? Math.round((after / expense.amount) * 100) : 0;
    investment = {
      expense: expense ? { name: expense.name, detail: `Bought ${long(expense.date)}${expense.walletId ? ` from ${walletName(expense.walletId)}` : ''}, recorded as an expense`, amount: expense.amount, href: `/transactions/${expense.id}` } : null,
      returned: {
        figures: expense ? `${fmt(ret.returned)} of ${fmt(expense.amount)}` : fmt(ret.returned),
        share: ringShare(ret.returned, expense?.amount ?? 0),
        text: `${ret.count === 1 ? '1 return' : `${ret.count} returns`} received.${expense && !done ? ` After this one: ${fmt(after)} back, ${afterPct}% of what you put in.` : ''}`,
      },
      history: all.map((r, i) => ({ key: r.id, name: `${ORDINAL[i] ?? `Return ${i + 1}`} return`, detail: `Received ${long(r.date)}${r.walletId ? ` into ${walletName(r.walletId)}` : ''}`, amount: r.amount })),
    };
  }

  // The next time it comes (a repeating monthly lump sum): its day, in the
  // first month after the last receipt (else after today). Salary of 28 Nov
  // counts for December, so the next one is 28 Dec.
  let next: IncomeLineDetail['next'] = null;
  if (!trickle && (line.cadence ?? 'Monthly').toLowerCase() === 'monthly' && line.expectedOn) {
    const base = lastIn ?? input.today;
    const on = (y: number, m: number) => new Date(y, m, Math.min(line.expectedOn!.getDate(), new Date(y, m + 1, 0).getDate()));
    let nextDate = on(base.getFullYear(), base.getMonth());
    if (nextDate <= base) nextDate = on(base.getFullYear(), base.getMonth() + 1);
    next = { name: `Next ${line.name.toLowerCase()}`, detail: `${short(nextDate)} into ${wallet}, same plan unless you change it`, amount: line.amount };
  }

  const heroLabel = trickle ? `Coming in bit by bit into ${wallet}` : done && lastIn ? `Received ${short(lastIn)} into ${wallet}` : line.expectedOn ? `Expected ${short(line.expectedOn)} into ${wallet}` : `Expected into ${wallet}`;
  const pills = trickle
    ? [`${fmt(line.trickleAmount ?? 0)} a ${line.trickleEvery ?? 'day'} planned`, pace?.ahead ? 'Ahead of plan' : 'Behind plan']
    : line.kind === 'investment_return'
      ? [done ? 'Received' : 'Expected', expense ? 'Linked to an investment' : 'No investment linked']
      : [done ? 'Received' : 'Expected', notPlanned > 0.004 ? `${fmt(notPlanned)} not planned` : 'All planned'];

  const editHref = `/budget/income/${lineId}/edit`;
  const actions = trickle
    ? { secondary: { label: 'Add sale', href: receiveHref(line, month, null) }, primary: { label: 'Edit plan', href: editHref } }
    : !done
      ? { secondary: { label: 'Edit', href: editHref }, primary: { label: 'Mark received', href: receiveHref(line, month, r2(expected - received)) } }
      : notPlanned > 0.004
        ? { secondary: { label: 'Edit', href: editHref }, primary: { label: `Plan ${fmt(notPlanned)}`, href: '/baskets' } }
        : { secondary: { label: 'Edit', href: editHref }, primary: { label: 'Add income', href: receiveHref(line, month, null) } };

  return {
    line,
    title: line.name,
    hero: {
      label: heroLabel,
      figure: trickle || done ? received : expected,
      line: trickle ? `of ${fmt(expected)} planned this month. Kind: ${kind}.` : `Kind: ${kind}. ${cadenceText(line)}`,
      pills,
    },
    pace,
    investment,
    payFor,
    payForTitle: trickle ? 'It pays for' : 'What it pays for',
    next: line.kind === 'investment_return' ? null : next,
    lastDays,
    spent: monthSpends.map((s) => ({ key: s.id, name: s.name, detail: `${short(s.date)}${s.walletId ? ` from ${walletName(s.walletId)}` : ''}${s.itemId && planned_.has(s.itemId) ? ', as planned' : ''}`, amount: s.amount, href: `/transactions/${s.id}` })),
    notPlanned,
    actions,
  };
}

/** B6: "Expected return: 120,000 on 400,000 (30%)". Null until both are known. */
export function expectedReturn(amount: number, invested: number, fmt: (n: number) => string): string | null {
  if (!(amount > 0) || !(invested > 0)) return null;
  const back = r2(amount - invested);
  const pct = Math.round((back / invested) * 100);
  return back >= 0 ? `Expected return: ${fmt(back)} on ${fmt(invested)} (${pct}%)` : `Expected loss: ${fmt(-back)} on ${fmt(invested)} (${pct}%)`;
}

/** B6's checks, in the order the form shows them. Empty when it can be saved. */
export function incomeFormErrors(f: { name: string; amount: number; walletId: string; mode: 'lump_sum' | 'trickle'; trickleAmount: number | null; once: boolean; expectedOn: Date | null }): string[] {
  const out: string[] = [];
  if (!f.name.trim()) out.push('Give it a name.');
  if (!(f.amount > 0)) out.push('Enter the amount you expect.');
  if (f.mode === 'trickle' && !((f.trickleAmount ?? 0) > 0)) out.push('Enter how much comes in each time.');
  if (f.once && !f.expectedOn) out.push('Pick the day you expect it.');
  if (!f.walletId) out.push('Pick the wallet it lands in.');
  return out;
}
