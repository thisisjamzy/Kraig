// The Budget pages on phone (money planning brief, revision 4, section 2:
// N1 Overview, N3 to N6 the area pages) as plain data: each page's Budget
// card, its list and its callout, worked out from the money month
// (moneyMonth.ts). Pure, so the sample month can prove every string the
// frames show (test/budgetPages.test.ts). Screens only lay it out.

import { ringShare, splitParts, wholePercent, type SplitPart } from './budgetCard';
import { DEBT_PLANS_BASKET, REPAYMENTS_BASKET, type BorrowedLoan, type MoneyMonth, type MoneyMonthInput, type MonthItem } from './moneyMonth';
import type { PairMove } from './plans/plannedTransfers';
import type { IncomeLineKind } from '@/src/shared/firestore/types';

export type BudgetArea = 'expenses' | 'income' | 'savings' | 'transfers';

export interface PageCard {
  label: string;
  pill: string;
  figure: number;
  line: string;
  parts: SplitPart[];
  stats: { label: string; value: number }[];
}

export type RowTone = 'muted' | 'good' | 'warning' | 'link';

export interface PageRow {
  key: string;
  name: string;
  detail: string;
  detailTone?: 'warning';
  amount: number;
  caption: string;
  captionTone: RowTone;
  ring: { share: number; tone: 'primary' | 'good' | 'warning'; dashed?: boolean };
  href?: string;
}

export interface PageCallout {
  tone: 'warning' | 'success' | 'info';
  title: string;
  text: string;
  action: { label: string; href: string };
}

export interface PageList {
  /** What ?all= holds to show this list alone, in full. */
  key: string;
  title: string;
  count: string;
  link: { label: string; href: string } | null;
  rows: PageRow[];
  total: number;
}

export interface BudgetPageView {
  title: string;
  card: PageCard;
  /** Overview: what really came in and where it went (reportCard). */
  report?: PageCard;
  list: Omit<PageList, 'key'>;
  /** Expenses: what is covered, and the baskets, under Due next. */
  more?: PageList[];
  callout: PageCallout | null;
  /** Savings: the wallets the goals live in. */
  wallets?: { id: string; name: string; detail: string; amount: number }[];
}

export interface PageContext {
  input: MoneyMonthInput;
  month: MoneyMonth;
  fmt: (n: number) => string;
  walletName: (id: string) => string;
  /** Money the month's balance checks could not explain (useMonthUnaccounted). */
  unaccounted?: number;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
const short = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
const monthYear = (d: Date) => `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** "A", "A and B", "A, B and C". */
export function andList(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? '';
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** The full list of an area page (the overflow rule's "See all N"). */
export const seeAllHref = (area: BudgetArea, list = '1') => `/budget/${area}?all=${list}`;

const KIND_LABEL: Record<IncomeLineKind, string> = {
  salary: 'Salary',
  business: 'Business',
  freelance: 'Freelance',
  investment_return: 'Investment return',
  other: 'Other',
} as Record<IncomeLineKind, string>;

// ---------------------------------------------------------------- moves

/** How to make a move, in words ("cash out MTN MoMo at an agent, deposit at UBA"). */
export function wayText(move: PairMove, walletName: (id: string) => string, walletType: (id: string) => string | null): string {
  const from = walletName(move.fromWalletId);
  const to = walletName(move.toWalletId);
  if (move.chosen?.way === 'cash') {
    const mobile = /mobile/i.test(walletType(move.fromWalletId) ?? '');
    return mobile ? `cash out ${from} at an agent, deposit at ${to}` : `withdraw from ${from}, deposit at ${to}`;
  }
  return `send from ${from} to ${to}`;
}

/** The move's page (B2), for its month. */
export function moveHref(move: Pick<PairMove, 'key' | 'month'>): string {
  return `/budget/transfers/${encodeURIComponent(move.key)}?month=${move.month}`;
}

/** The next move to make: money has arrived, something is left, soonest first. */
export function nextMove(moves: PairMove[]): PairMove | null {
  return moves.find((m) => m.toGo > 0.004 && !m.waiting) ?? null;
}

function moveCallout(ctx: PageContext, walletType: (id: string) => string | null): PageCallout | null {
  const m = nextMove(ctx.month.transfers.moves);
  if (!m) return null;
  const by = m.needBy ? ` by ${short(m.needBy)}` : '';
  const how = m.chosen ? `${m.chosen.way === (m.ways[0]?.way ?? m.chosen.way) ? 'Cheapest' : 'Your way'}: ${wayText(m, ctx.walletName, walletType)}` : `Send from ${ctx.walletName(m.fromWalletId)}`;
  const charge = m.chosen?.known ? `, charge ${ctx.fmt(m.chosen.fee)}.` : '. Charge not known yet.';
  return { tone: 'warning', title: `Move ${ctx.fmt(m.toGo)} to ${ctx.walletName(m.toWalletId)}${by}`, text: `${how}${charge}`, action: { label: 'Move', href: moveHref(m) } };
}

/** What each funding source has received this month: income lines and loans (3.3). */
export function receivedByLine(input: MoneyMonthInput, month: MoneyMonth): Map<string, number> {
  const out = new Map(month.income.perLine.map((l) => [l.id, l.received]));
  for (const l of input.loans ?? []) out.set(l.key, l.received);
  return out;
}

/**
 * Per item: what is still to move for it and what waits for income not
 * yet received. Moves made (and paid another way) cover a pair's shares
 * soonest due first, as movesForMonth's needBy does.
 */
export function itemMoveState(input: MoneyMonthInput, month: MoneyMonth): Map<string, { toMove: number; waits: number }> {
  const received = receivedByLine(input, month);
  const out = new Map<string, { toMove: number; waits: number }>();
  for (const m of month.transfers.moves) {
    const resolvedIds = new Set(input.resolutions.filter((r) => r.month === m.month && `${r.fromWalletId}>${r.toWalletId}` === m.key).flatMap((r) => r.itemIds ?? []));
    let cover = m.moved + (resolvedIds.size ? 0 : m.resolved);
    const shares = m.shares.filter((s) => !resolvedIds.has(s.itemId)).sort((a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity));
    for (const s of shares) {
      const covered = Math.min(cover, s.amount);
      cover = r2(cover - covered);
      const left = r2(s.amount - covered);
      if (left <= 0.004) continue;
      const st = out.get(s.itemId) ?? { toMove: 0, waits: 0 };
      if ((received.get(s.lineId) ?? 0) > 0.004) st.toMove = r2(st.toMove + left);
      else st.waits = r2(st.waits + left);
      out.set(s.itemId, st);
    }
  }
  return out;
}

/**
 * Money still to move between wallets, as one quiet line (owner, 20 Dec
 * 2026): Budget never lists the moves itself, the Transfers page does.
 */
export function movesBanner(ctx: PageContext): { title: string; detail: string; href: string } | null {
  const { transfers } = ctx.month;
  const open = transfers.moves.filter((m) => m.toGo > 0.004);
  if (!open.length) return null;
  const by = open.map((m) => m.needBy).filter((d): d is Date => Boolean(d)).sort((a, b) => a.getTime() - b.getTime())[0];
  return { title: open.length === 1 ? '1 transfer to make' : `${open.length} transfers to make`, detail: `${ctx.fmt(transfers.toGo)} in all${by ? `, first by ${short(by)}` : ''}`, href: '/budget/transfers' };
}

/** Where an expense row opens: its basket item, or its debt. */
export const itemHref = (i: MonthItem) => (i.debtId ? `/debts/${i.debtId}` : `/budget/item/${i.basketId}/${i.id}`);

/** Every repayment in one group, whether its line is in the managed basket or on the debt. */
export const basketGroup = (basketId: string) => (basketId === DEBT_PLANS_BASKET ? REPAYMENTS_BASKET : basketId);

// ---------------------------------------------------------------- overview

/** "985,000 income and 200,000 borrowed", or just the income. */
function sources(income: number, borrowed: number, fmt: (n: number) => string): string {
  return borrowed > 0.004 ? `${fmt(income)} income and ${fmt(borrowed)} borrowed` : `${fmt(income)} income`;
}

/**
 * The month as it happened (owner, 20 Dec 2026): everything that came in,
 * and how much was spent, moved to savings, not accounted for, and left.
 */
export function reportCard(ctx: PageContext): PageCard {
  const { fmt } = ctx;
  const s = ctx.month.soFar;
  const unaccounted = r2(ctx.unaccounted ?? 0);
  const out = r2(s.spent + s.saved + unaccounted);
  const left = r2(s.cameIn + s.fromSavings - out);
  const saved = s.fromSavings > 0.004 ? ` ${fmt(s.fromSavings)} was taken from savings.` : '';
  return {
    label: `Came in for ${monthName(ctx.input.month)}`,
    pill: `${wholePercent(out, s.cameIn + s.fromSavings)}% used`,
    figure: s.cameIn,
    line: `${sources(s.income, s.borrowed, fmt)}. ${left < -0.004 ? `${fmt(-left)} more went out than came in.` : `${fmt(left)} is left.`}${saved}`,
    parts: splitParts(
      [
        { key: 'spent', name: 'Spent', amount: s.spent },
        { key: 'saved', name: 'Savings', amount: s.saved },
        { key: 'unaccounted', name: 'Unaccounted', amount: unaccounted },
      ],
      { key: 'left', name: 'Left', amount: left }
    ),
    stats: [
      { label: 'Spent', value: s.spent },
      { label: 'To savings', value: s.saved },
      { label: 'Unaccounted', value: unaccounted },
    ],
  };
}

/** The plan for the month: what is coming in, borrowed money included, against what it has to pay for. */
export function planCard(ctx: PageContext): PageCard {
  const { month: mm, fmt } = ctx;
  const { comingIn, income, spending, saving, left } = mm.plan;
  const short = left < -0.004;
  const parts = splitParts(
    [
      { key: 'spending', name: 'Spending', amount: spending },
      { key: 'savings', name: 'Savings', amount: saving },
    ],
    { key: 'left', name: 'Not planned', amount: left }
  ).map((p) => (p.key === 'left' ? { ...p, tone: 3 as const } : p));
  return {
    label: short ? `Short in ${monthName(ctx.input.month)}` : `Not planned yet in ${monthName(ctx.input.month)}`,
    pill: `${wholePercent(r2(spending + saving), comingIn)}% planned`,
    figure: Math.abs(left),
    line: `${sources(income, mm.borrowed.total, fmt)} coming in. ${fmt(r2(spending + saving))} ${short ? 'is needed.' : 'already has a job.'}`,
    parts,
    stats: [
      { label: 'Paid so far', value: mm.expenses.paid },
      { label: 'Next 7 days', value: mm.expenses.next7Days },
      { label: 'Still to pay', value: stillToPay(ctx.input) },
    ],
  };
}

/** Income's figures with borrowed money beside them, for every page that shows the area's total. */
export function incomeFigures(mm: MoneyMonth): { total: number; received: number; toCome: number } {
  const total = mm.plan.comingIn;
  const received = r2(mm.soFar.income + mm.borrowed.arrived + mm.borrowed.earlier);
  return { total, received, toCome: r2(Math.max(0, total - received)) };
}

export function overviewPage(ctx: PageContext): BudgetPageView {
  const { month: mm, fmt } = ctx;
  const inc = incomeFigures(mm);
  const goalNames = mm.savings.goals.map((g) => g.name);
  const rows: PageRow[] = [
    { key: 'expenses', name: 'Expenses', detail: `${fmt(mm.expenses.paid)} paid, ${fmt(mm.expenses.toGo)} to go`, amount: mm.expenses.planned, caption: `${mm.expenses.percent}% paid`, captionTone: 'muted', ring: { share: ringShare(mm.expenses.paid, mm.expenses.planned), tone: 'primary' }, href: '/budget/expenses' },
    { key: 'income', name: 'Income', detail: mm.borrowed.total > 0.004 ? `${fmt(mm.borrowed.total)} of it borrowed` : `${fmt(inc.received)} received, ${fmt(inc.toCome)} to come`, amount: inc.total, caption: `${wholePercent(inc.received, inc.total)}% received`, captionTone: 'muted', ring: { share: ringShare(inc.received, inc.total), tone: 'primary' }, href: '/budget/income' },
    { key: 'savings', name: 'Savings', detail: goalNames.length ? andList(goalNames) : 'No goals yet', amount: mm.savings.saved, caption: `of ${fmt(mm.savings.target)}`, captionTone: 'muted', ring: { share: ringShare(mm.savings.saved, mm.savings.target), tone: 'primary' }, href: '/budget/savings' },
  ];
  return {
    title: 'Budget',
    card: planCard(ctx),
    report: reportCard(ctx),
    list: { title: 'Breakdown', count: String(rows.length), link: null, rows, total: rows.length },
    callout: incomeCallout(ctx),
  };
}

// ---------------------------------------------------------------- expenses

function isPayment(i: MonthItem): boolean {
  return !i.allowance && Boolean(i.due) && i.planned - i.paid > 0.004;
}

/** What is left of each item, so one that went over never hides another still to pay. */
const stillToPay = (input: MoneyMonthInput) => r2(input.items.reduce((s, i) => s + Math.max(0, i.planned - i.paid), 0));

/** What is already covered: only money really paid counts (owner, 20 Dec 2026), newest first. */
export function coveredRows(ctx: PageContext): PageRow[] {
  const { input, fmt } = ctx;
  const at = (i: MonthItem) => i.paidOn?.getTime() ?? 0;
  return input.items
    .filter((i) => i.paid > 0.004)
    .sort((a, b) => at(b) - at(a))
    .map((i) => {
      const full = i.paid >= i.planned - 0.004;
      const from = i.paidFromWalletId ?? i.walletId;
      const detail = [i.allowance ? 'Spent so far' : `${full ? 'Paid' : 'Part paid'}${i.paidOn ? ` ${short(i.paidOn)}` : ''}`, from ? ctx.walletName(from) : ''].filter(Boolean).join(', ');
      return { key: i.id, name: i.name, detail, amount: i.paid, caption: full ? (i.allowance ? 'spent' : 'paid') : `of ${fmt(i.planned)}`, captionTone: full ? ('good' as const) : ('muted' as const), ring: { share: ringShare(i.paid, i.planned), tone: 'good' as const }, href: itemHref(i) };
    });
}

/** Each basket's row: its wallet and what funds it, or an allowance's weekly amount. */
export function basketRows(ctx: PageContext): PageRow[] {
  const { input, fmt } = ctx;
  const lineName = new Map([...input.incomeLines.map((l) => [l.id, l.name] as const), ...(input.loans ?? []).map((l) => [l.key, l.name] as const)]);
  const byBasket = new Map<string, typeof input.items>();
  for (const i of input.items) byBasket.set(basketGroup(i.basketId), [...(byBasket.get(basketGroup(i.basketId)) ?? []), i]);
  return [...byBasket.entries()].map(([id, items]) => {
    const planned = r2(items.reduce((s, i) => s + i.planned, 0));
    const paid = r2(items.reduce((s, i) => s + Math.min(i.paid, i.planned), 0));
    const wallets = [...new Set(items.map((i) => i.walletId).filter((x): x is string => Boolean(x)))];
    const wallet = wallets.length === 1 ? ctx.walletName(wallets[0]) : wallets.length ? 'Several wallets' : 'No wallet';
    const allowance = items.every((i) => i.allowance);
    const funders = [...new Set(items.flatMap((i) => i.funding.map((f) => f.lineId)))].map((x) => lineName.get(x) ?? 'an income');
    // The basket's main funder: the line paying the most of it.
    const weight = new Map<string, number>();
    for (const i of items) for (const f of i.funding) weight.set(f.lineId, (weight.get(f.lineId) ?? 0) + f.amount);
    const main = [...weight.entries()].sort((a, b) => b[1] - a[1])[0];
    const detail = allowance
      ? `Allowance, ${wallet}, ${fmt(Math.round(planned / 4))} a week`
      : `${wallet}, ${main ? `funded by ${lineName.get(main[0]) ?? 'an income'}` : funders.length ? `funded by ${andList(funders)}` : 'not funded yet'}`;
    return { key: id, name: items[0].basketName, detail, amount: paid, caption: `of ${fmt(planned)} ${allowance ? 'spent' : 'paid'}`, captionTone: 'muted' as const, ring: { share: ringShare(paid, planned), tone: 'primary' as const }, href: id === REPAYMENTS_BASKET ? '/debts' : `/budget/basket/${encodeURIComponent(id)}` };
  });
}

export function expensesPage(ctx: PageContext, all = false): BudgetPageView {
  const { month: mm, fmt, input } = ctx;
  const moveState = itemMoveState(input, mm);
  // Money not in yet: an item's shares from lines that have received nothing this month.
  const received = receivedByLine(input, mm);
  const notIn = (i: MonthItem) => r2(i.funding.filter((f) => (received.get(f.lineId) ?? 0) <= 0.004).reduce((s, f) => s + f.amount, 0));
  const due = input.items.filter(isPayment).sort((a, b) => a.due!.getTime() - b.due!.getTime());
  const rows: PageRow[] = due.map((i) => {
    const left = r2(i.planned - i.paid);
    const st = { toMove: moveState.get(i.id)?.toMove ?? 0, waits: Math.min(notIn(i), left) };
    const wallet = i.walletId ? ctx.walletName(i.walletId) : 'No wallet';
    const head = `${wallet}, due ${short(i.due!)}`;
    // A move still to make is the Transfers page's business, not this list's.
    if (st.toMove > 0) return { key: i.id, name: i.name, detail: `${head}, ${i.basketName}`, amount: left, caption: 'to pay', captionTone: 'muted', ring: { share: ringShare(Math.max(0, left - st.toMove - st.waits), left), tone: 'good' }, href: itemHref(i) };
    if (st.waits > 0)
      return { key: i.id, name: i.name, detail: `${head}, ${i.basketName}`, amount: left, caption: 'waits for money', captionTone: 'muted', ring: { share: ringShare(left - st.waits, left), tone: 'good' }, href: itemHref(i) };
    return { key: i.id, name: i.name, detail: `${head}, ${i.basketName}`, amount: left, caption: 'ready', captionTone: 'muted', ring: { share: 1, tone: 'good' }, href: itemHref(i) };
  });
  const left = stillToPay(input);
  const covered = coveredRows(ctx);
  const baskets = basketRows(ctx);
  const top = (xs: PageRow[]) => (all ? xs : xs.slice(0, 3));
  return {
    title: 'Expenses',
    card: {
      label: `Spending planned for ${monthName(input.month)}`,
      pill: `${mm.expenses.percent}% paid`,
      figure: mm.expenses.planned,
      line: `${fmt(mm.expenses.paid)} already covered`,
      parts: splitParts([{ key: 'paid', name: 'Paid', amount: mm.expenses.paid }], { key: 'to-pay', name: 'Still to pay', amount: left }),
      stats: [
        { label: 'Next 7 days', value: mm.expenses.next7Days },
        { label: 'Overdue', value: mm.expenses.overdue },
      ],
    },
    list: { title: 'Due next', count: String(Math.min(rows.length, all ? rows.length : 3)), link: { label: 'Calendar', href: '/payments' }, rows: all ? rows : rows.slice(0, 3), total: rows.length },
    more: [
      { key: 'covered', title: 'Covered this month', count: String(covered.length), link: null, rows: top(covered), total: covered.length },
      { key: 'baskets', title: 'Baskets', count: String(baskets.length), link: null, rows: top(baskets), total: baskets.length },
    ],
    callout: null,
  };
}

// ---------------------------------------------------------------- income

function incomeCallout(ctx: PageContext): PageCallout | null {
  const { month: mm, fmt } = ctx;
  // Nothing is free to plan while the month as a whole is short.
  if (mm.income.notPlanned <= 0.004 || mm.plan.left <= 0.004) return null;
  const open = mm.income.perLine
    .map((l) => ({ name: shortLineName(l.name), left: r2(l.expected - l.planned) }))
    .filter((l) => l.left > 0.004)
    .sort((a, b) => b.left - a.left);
  return {
    tone: 'success',
    title: `${fmt(mm.income.notPlanned)} coming in has no job yet`,
    text: `${andList(open.map((l) => `${l.name} ${fmt(l.left)}`))}.`,
    action: { label: 'Plan it', href: '/baskets' },
  };
}

/** "Treasury bond coupon" reads as "Bond coupon" in a sentence: the last two words of a long name. */
function shortLineName(name: string): string {
  const words = name.split(/\s+/);
  if (words.length <= 2) return name;
  const tail = words.slice(-2).join(' ');
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

function loanRow(ctx: PageContext, l: BorrowedLoan): PageRow {
  const into = l.walletId ? `Into ${ctx.walletName(l.walletId)}` : '';
  const on = l.on ? short(l.on) : '';
  const detail = l.state === 'arrived' ? [into, on].filter(Boolean).join(', ') : l.state === 'expected' ? [into, `expected ${on}`].filter(Boolean).join(', ') : 'Came earlier, pays for this month';
  return {
    key: l.key,
    name: l.name,
    detail,
    amount: l.amount,
    caption: 'borrowed',
    captionTone: 'muted',
    ring: l.state === 'expected' ? { share: 0, tone: 'primary', dashed: true } : { share: 1, tone: 'primary' },
    href: l.debtId ? `/debts/${l.debtId}` : '/debts',
  };
}

export function incomePage(ctx: PageContext, all = false): BudgetPageView {
  const { month: mm, fmt, input } = ctx;
  const lineById = new Map(input.incomeLines.map((l) => [l.id, l]));
  const lastIn = (id: string) => {
    let at: Date | null = null;
    for (const t of input.income) if (t.lineId === id && (t.forMonth || `${t.date.getFullYear()}-${String(t.date.getMonth() + 1).padStart(2, '0')}`) === input.month && (!at || t.date > at)) at = t.date;
    return at;
  };
  const rows: PageRow[] = mm.income.perLine.map((p) => {
    const l = lineById.get(p.id)!;
    const kind = KIND_LABEL[l.kind] ?? 'Income';
    const into = l.walletId ? `into ${ctx.walletName(l.walletId)}` : 'no wallet';
    const done = p.expected > 0 && p.received >= p.expected - 0.004;
    const came = lastIn(p.id);
    const when = l.mode === 'trickle' && l.trickleAmount ? `${fmt(l.trickleAmount)} a ${l.trickleEvery ?? 'day'}` : done && came ? `came ${short(came)}` : l.expectedOn ? `due ${short(l.expectedOn)}` : (l.cadence ?? 'monthly').toLowerCase();
    // A trickle names its wallet without "into" so the line fits (N4: "Business, MoMo, 10,000 a day").
    const detail = l.mode === 'trickle' && l.walletId ? `${kind}, ${ctx.walletName(l.walletId)}, ${when}` : `${kind}, ${into}, ${when}`;
    const href = `/budget/income/${p.id}`;
    if (done) return { key: p.id, name: p.name, detail, amount: p.received, caption: 'received', captionTone: 'good', ring: { share: 1, tone: 'good' }, href };
    if (p.received > 0) return { key: p.id, name: p.name, detail, amount: p.received, caption: `of ${fmt(p.expected)} so far`, captionTone: 'muted', ring: { share: ringShare(p.received, p.expected), tone: 'good' }, href };
    return { key: p.id, name: p.name, detail, amount: p.expected, caption: 'expected', captionTone: 'muted', ring: { share: 0, tone: 'good', dashed: true }, href };
  });
  if (mm.otherIncome > 0.004) rows.push({ key: 'other-income', name: 'Other income', detail: 'Not linked to an income line', amount: mm.otherIncome, caption: 'received', captionTone: 'good', ring: { share: 1, tone: 'good' }, href: '/transactions' });
  // Loans come first: the page shows four rows before See all, and money
  // that has to be paid back should never be the part that is hidden.
  rows.unshift(...mm.borrowed.perLoan.map((l) => loanRow(ctx, l)));
  const inc = incomeFigures(mm);
  const returns = r2(mm.income.perLine.filter((p) => lineById.get(p.id)?.kind === 'investment_return').reduce((s, p) => s + p.expected, 0));
  return {
    title: 'Income',
    card: {
      label: `Coming in this ${monthName(input.month)}`,
      pill: `${wholePercent(inc.received, inc.total)}% received`,
      figure: inc.total,
      line: mm.borrowed.total > 0.004 ? `${sources(mm.plan.income, mm.borrowed.total, fmt)}. ${fmt(inc.received)} received.` : `${fmt(inc.received)} received, ${fmt(inc.toCome)} still to come`,
      parts: splitParts([
        ...mm.income.perLine.map((p) => ({ key: p.id, name: shortLineName(p.name), amount: Math.max(p.expected, p.received) })),
        { key: 'other-income', name: 'Other income', amount: mm.otherIncome },
        { key: 'borrowed', name: 'Borrowed', amount: mm.borrowed.total },
      ]),
      stats: [
        { label: 'Planned', value: mm.income.planned },
        { label: 'Not planned', value: mm.income.notPlanned },
        { label: 'Returns', value: returns },
      ],
    },
    list: { title: mm.borrowed.total > 0.004 || mm.otherIncome > 0.004 ? 'Money coming in' : 'Income lines', count: String(rows.length), link: { label: 'Add income', href: '/budget/income/new' }, rows: all ? rows : rows.slice(0, 4), total: rows.length },
    callout: incomeCallout(ctx),
  };
}

// ---------------------------------------------------------------- savings

/** Savings baskets that could become goals (4.1): the Savings page asks once. */
export function offerCallout(names: string[]): PageCallout | null {
  if (!names.length) return null;
  return {
    tone: 'info',
    title: `Turn ${andList(names)} into ${names.length === 1 ? 'a goal' : 'goals'}?`,
    text: `${names.length === 1 ? 'It has' : 'They have'} a target and a date. Nothing changes until you say so.`,
    action: { label: 'Review', href: '/budget/savings/offer' },
  };
}

export function savingsPage(ctx: PageContext, all = false, offers: string[] = []): BudgetPageView {
  const { month: mm, fmt, input } = ctx;
  const goals = mm.savings.goals;
  const goalById = new Map(input.goals.map((g) => [g.id, g]));
  const rows: PageRow[] = goals.map((g) => {
    const date = monthYear(goalById.get(g.id)!.targetDate);
    const href = `/budget/savings/${g.id}`;
    const base = { key: g.id, name: g.name, amount: g.saved, caption: `of ${fmt(goalById.get(g.id)!.target)}`, captionTone: 'muted' as const, href };
    if (g.status === 'reached') return { ...base, detail: `Reached, by ${date}`, ring: { share: 1, tone: 'good' as const } };
    if (g.status === 'nothing_planned') return { ...base, detail: `By ${date}, nothing planned yet`, detailTone: 'warning' as const, ring: { share: ringShare(g.saved, goalById.get(g.id)!.target), tone: 'warning' as const } };
    if (g.status === 'behind') return { ...base, detail: `By ${date}, behind by ${fmt(g.behindBy)} a month`, detailTone: 'warning' as const, ring: { share: ringShare(g.saved, goalById.get(g.id)!.target), tone: 'warning' as const } };
    return { ...base, detail: `By ${date}, on track`, ring: { share: ringShare(g.saved, goalById.get(g.id)!.target), tone: 'primary' as const } };
  });
  const movedThisMonth = r2(
    input.contributions
      .filter((c) => !c.debtId && `${c.date.getFullYear()}-${String(c.date.getMonth() + 1).padStart(2, '0')}` === input.month)
      .reduce((s, c) => s + c.amount, 0)
  );
  const walletIds = [...new Set(input.goals.map((g) => g.walletId))];
  const wallets = walletIds.map((id) => {
    const inIt = goals.filter((g) => goalById.get(g.id)?.walletId === id);
    const saved = r2(inIt.reduce((s, g) => s + g.saved, 0));
    return { id, name: ctx.walletName(id), detail: `Savings wallet, ${inIt.length === 1 ? '1 goal' : `${inIt.length} goals`}`, amount: saved };
  });
  return {
    title: 'Savings',
    card: {
      label: 'Saved towards goals',
      pill: `${mm.savings.percent}% saved`,
      figure: mm.savings.saved,
      line: `of ${fmt(mm.savings.target)} across ${goals.length === 1 ? '1 goal' : `${goals.length} goals`}`,
      parts: splitParts(
        goals.map((g) => ({ key: g.id, name: g.name, amount: g.saved })),
        { key: 'left', name: 'Still to save', amount: r2(Math.max(0, mm.savings.target - mm.savings.saved)) }
      ),
      stats: [
        { label: 'This month', value: mm.savings.plannedThisMonth },
        { label: 'Moved', value: movedThisMonth },
        { label: 'From loans', value: mm.savings.fromLoans },
      ],
    },
    list: { title: 'Goals', count: String(rows.length), link: { label: 'New goal', href: '/budget/savings/new' }, rows: all ? rows : rows.slice(0, 3), total: rows.length },
    callout: offerCallout(offers),
    wallets,
  };
}

// ---------------------------------------------------------------- transfers

export function transfersPage(ctx: PageContext, walletType: (id: string) => string | null = () => null, all = false): BudgetPageView {
  const { month: mm, fmt } = ctx;
  const pairName = (m: PairMove) => `${ctx.walletName(m.fromWalletId)} to ${ctx.walletName(m.toWalletId)}`;
  const moves = mm.transfers.moves.filter((m) => m.total > 0.004);
  const rows: PageRow[] = moves.map((m) => {
    const charge = m.chosen?.known ? `, charge ${fmt(m.chosen.fee)}` : '';
    const forWhat = m.savingsOnly ? 'goals' : m.shares.filter((s) => !s.savings).length === 1 ? m.shares.find((s) => !s.savings)!.name : null;
    const by = m.needBy ? `${m.moved > 0 ? 'Rest by' : 'By'} ${short(m.needBy)}` : m.toGo > 0 ? (m.waiting ? 'Waits for money' : 'To move') : 'All moved';
    const detail = [by, forWhat].filter(Boolean).join(', ') + (m.toGo > 0 ? charge : '');
    const href = moveHref(m);
    if (m.toGo <= 0.004) return { key: m.key, name: pairName(m), detail, amount: m.total, caption: 'moved', captionTone: 'good', ring: { share: 1, tone: 'good' }, href };
    if (m.moved <= 0.004) return { key: m.key, name: pairName(m), detail, amount: m.total, caption: m.waiting ? 'waits for money' : 'not moved', captionTone: m.waiting ? 'muted' : 'warning', ring: { share: 0, tone: 'warning', dashed: true }, href };
    if (m.savingsOnly) return { key: m.key, name: pairName(m), detail, amount: m.total, caption: `${fmt(m.moved)} moved`, captionTone: 'muted', ring: { share: ringShare(m.moved, m.total), tone: 'good' }, href };
    return { key: m.key, name: pairName(m), detail, amount: m.total, caption: `${fmt(m.toGo)} to go`, captionTone: 'good', ring: { share: ringShare(m.moved, m.total), tone: 'good' }, href };
  });
  const done = moves.filter((m) => m.toGo <= 0.004).length;
  return {
    title: 'Transfers',
    card: {
      label: `Money to move in ${monthName(ctx.input.month)}`,
      pill: `${mm.transfers.percent}% moved`,
      figure: mm.transfers.total,
      line: `${fmt(mm.transfers.moved)} moved, ${fmt(mm.transfers.toGo)} to go`,
      parts: splitParts(moves.map((m) => ({ key: m.key, name: pairName(m), amount: m.total }))),
      stats: [
        { label: 'Charges due', value: mm.transfers.chargesDue },
        { label: 'Charges paid', value: mm.transfers.chargesPaid },
        { label: 'Paid other way', value: mm.transfers.paidOtherWay },
      ],
    },
    list: { title: 'Moves', count: `${done} of ${moves.length} done`, link: { label: 'Record', href: '/add-transaction?type=transfer' }, rows: all ? rows : rows.slice(0, 3), total: rows.length },
    callout: moveCallout(ctx, walletType),
  };
}

/** One area page by name. */
export function areaPage(area: BudgetArea, ctx: PageContext, walletType: (id: string) => string | null, all = false, offers: string[] = []): BudgetPageView {
  if (area === 'expenses') return expensesPage(ctx, all);
  if (area === 'income') return incomePage(ctx, all);
  if (area === 'savings') return savingsPage(ctx, all, offers);
  return transfersPage(ctx, walletType, all);
}

/** Each area's total for the menu sheet's Budget pages (1.2). */
export function areaTotals(mm: MoneyMonth): Record<BudgetArea, number> {
  return { expenses: mm.expenses.planned, income: mm.plan.comingIn, savings: mm.savings.saved, transfers: mm.transfers.total };
}
