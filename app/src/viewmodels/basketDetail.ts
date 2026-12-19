// A basket and one of its items (money planning brief, revision 4, 5.4):
// B4 Basket (Items and Activity) and B5 Item. Pure; the sample month
// proves the figures (test/basketDetail).

import { andList, itemMoveState, moveHref, receivedByLine, type PageContext, type PageRow } from './budgetPages';
import { ringShare, wholePercent } from './budgetCard';
import type { MonthItem } from './moneyMonth';
import { basketMonthNote, type BasketMonthNote } from './basketMonthNote';
import type { BasketMonthSummary } from './basketMonthSummary';
import type { FlowType } from '@/src/shared/budget/flow';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const r2 = (n: number) => Math.round(n * 100) / 100;
const nth = (day: number) => `${day}${day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th'}`;

export type ItemState = 'paid' | 'ready' | 'needs_move' | 'waits';

/** Each item's state this month: paid, ready, needs a move, or waits for money. */
export function itemStates(ctx: PageContext): Map<string, { state: ItemState; toMove: number; waits: number; left: number; paidAnotherWay: string | null }> {
  const { input, month } = ctx;
  const moves = itemMoveState(input, month);
  const received = receivedByLine(input, month);
  const resolvedFrom = new Map<string, string>();
  for (const r of input.resolutions) for (const id of r.itemIds ?? []) if (r.how === 'from_wallet') resolvedFrom.set(id, r.fromWalletId);
  const out = new Map<string, { state: ItemState; toMove: number; waits: number; left: number; paidAnotherWay: string | null }>();
  for (const i of input.items) {
    const left = r2(Math.max(0, i.planned - i.paid));
    const notIn = r2(i.funding.filter((f) => (received.get(f.lineId) ?? 0) <= 0.004).reduce((s, f) => s + f.amount, 0));
    const waits = Math.min(notIn, left);
    const toMove = Math.min(moves.get(i.id)?.toMove ?? 0, left);
    const state: ItemState = left <= 0.004 ? 'paid' : waits > 0.004 ? 'waits' : toMove > 0.004 ? 'needs_move' : 'ready';
    out.set(i.id, { state, toMove, waits, left, paidAnotherWay: resolvedFrom.get(i.id) ?? null });
  }
  return out;
}

function itemRow(ctx: PageContext, i: MonthItem, st: ReturnType<typeof itemStates> extends Map<string, infer V> ? V : never): PageRow {
  const { fmt } = ctx;
  const href = `/budget/item/${encodeURIComponent(i.basketId)}/${encodeURIComponent(i.id)}`;
  if (st.state === 'paid') {
    const on = i.paidOn ?? i.due;
    const via = st.paidAnotherWay && st.paidAnotherWay !== i.walletId ? ` from ${ctx.walletName(st.paidAnotherWay)} by card` : '';
    return { key: i.id, name: i.name, detail: `Paid${on ? ` ${short(on)}` : ''}${via}`, amount: i.planned, caption: 'paid', captionTone: 'good', ring: { share: 1, tone: 'good' }, href };
  }
  const due = i.allowance ? `${fmt(i.paid)} of ${fmt(i.planned)} spent` : i.due ? `Due ${short(i.due)}` : 'No date';
  if (st.state === 'needs_move') return { key: i.id, name: i.name, detail: `${due}, needs a move`, amount: i.planned, caption: 'not ready', captionTone: 'warning', ring: { share: 0, tone: 'warning', dashed: true }, href };
  if (st.state === 'waits') return { key: i.id, name: i.name, detail: `${due}, waits for money`, amount: i.planned, caption: 'not ready', captionTone: 'muted', ring: { share: 0, tone: 'primary', dashed: true }, href };
  return { key: i.id, name: i.name, detail: due, amount: i.planned, caption: 'ready', captionTone: 'muted', ring: { share: i.paid > 0 ? ringShare(i.paid, i.planned) : 0, tone: 'primary', dashed: i.paid <= 0 }, href };
}

export interface BasketDetail {
  id: string;
  title: string;
  hero: { label: string; figure: number; line: string; percent: number; stats: { label: string; value: string }[] };
  items: PageRow[];
  activity: PageRow[];
  walletId: string | null;
}

export function basketDetail(ctx: PageContext, basketId: string, balance: (walletId: string) => number | null): BasketDetail | null {
  const { input, fmt } = ctx;
  const items = input.items.filter((i) => i.basketId === basketId);
  if (!items.length) return null;
  const states = itemStates(ctx);
  const planned = r2(items.reduce((s, i) => s + i.planned, 0));
  const paid = r2(items.reduce((s, i) => s + Math.min(i.paid, i.planned), 0));
  const walletIds = [...new Set(items.map((i) => i.walletId).filter((x): x is string => Boolean(x)))];
  const wallet = walletIds.length === 1 ? walletIds[0] : null;
  const lineName = new Map([...input.incomeLines.map((l) => [l.id, l.name] as const), ...(input.loans ?? []).map((l) => [l.key, l.name] as const)]);
  const funders = [...new Set(items.flatMap((i) => i.funding.map((f) => f.lineId)))].map((id) => lineName.get(id) ?? 'an income');
  const needsMoving = r2(items.reduce((s, i) => s + (states.get(i.id)?.toMove ?? 0), 0));
  const has = wallet ? balance(wallet) : null;
  const stats = [{ label: 'Still to pay', value: fmt(r2(planned - paid)) }];
  if (wallet && has !== null) stats.push({ label: `In ${ctx.walletName(wallet)} now`, value: fmt(has) });
  stats.push({ label: 'Needs moving', value: fmt(needsMoving) });
  const ordered = [...items].sort((a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity));
  const activity = items
    .filter((i) => i.paid > 0.004)
    .sort((a, b) => ((b.paidOn ?? b.due)?.getTime() ?? 0) - ((a.paidOn ?? a.due)?.getTime() ?? 0))
    .map((i) => {
      const on = i.paidOn ?? i.due;
      const from = i.paidFromWalletId ?? states.get(i.id)?.paidAnotherWay ?? i.walletId;
      return { key: i.id, name: i.name, detail: `${on ? short(on) : 'This month'}${from ? `, from ${ctx.walletName(from)}` : ''}`, amount: i.paid, caption: i.paid >= i.planned - 0.004 ? 'in full' : `of ${fmt(i.planned)}`, captionTone: i.paid >= i.planned - 0.004 ? ('good' as const) : ('muted' as const), ring: { share: ringShare(i.paid, i.planned), tone: 'good' as const } };
    });
  return {
    id: basketId,
    title: items[0].basketName,
    walletId: wallet,
    hero: {
      label: wallet ? `Paid from ${ctx.walletName(wallet)} this month` : 'Paid this month',
      figure: paid,
      line: `of ${fmt(planned)}.${funders.length ? ` Funded by ${andList(funders)}.` : ' Nothing funds it yet.'}`,
      percent: wholePercent(paid, planned),
      stats,
    },
    items: ordered.map((i) => itemRow(ctx, i, states.get(i.id)!)),
    activity,
  };
}

export interface ItemRowView {
  key: string;
  name: string;
  detail: string;
  amount: string | null;
  href?: string;
}

export interface ItemDetail {
  title: string;
  hero: { label: string; figure: number; line: string; pills: string[] };
  money: ItemRowView[];
  facts: ItemRowView[];
  due: Date | null;
  recurring: boolean;
  basketId: string;
  itemId: string;
  left: number;
  paid: boolean;
}

export function itemDetail(ctx: PageContext, basketId: string, itemId: string, balance: (walletId: string) => number | null, lastMonth: { amount: number; date: Date; walletId: string | null } | null = null): ItemDetail | null {
  const { input, fmt } = ctx;
  const i = input.items.find((x) => x.id === itemId && x.basketId === basketId);
  if (!i) return null;
  const states = itemStates(ctx);
  const st = states.get(i.id)!;
  const wallet = i.walletId ? ctx.walletName(i.walletId) : null;
  const pills: string[] = [];
  if (st.state === 'paid') pills.push('Paid');
  else if (i.paid > 0.004) pills.push(`${fmt(i.paid)} paid`);
  else pills.push('Not paid');
  if (st.state === 'needs_move' || st.state === 'waits') pills.push(wallet ? `Money not in ${wallet} yet` : 'Money not in yet');
  if (st.state === 'ready') pills.push('Ready to pay');

  const lines = new Map(input.incomeLines.map((l) => [l.id, l]));
  const loans = new Map((input.loans ?? []).map((l) => [l.key, l]));
  const money: ItemRowView[] = i.funding.map((f) => {
    const loan = loans.get(f.lineId);
    if (loan) return { key: `f-${f.lineId}`, name: 'Funded by', detail: `${loan.name}, a loan${loan.walletId ? ` landing in ${ctx.walletName(loan.walletId)}` : ''}`, amount: fmt(f.amount), href: `/debts/${f.lineId.slice(5)}` };
    const line = lines.get(f.lineId);
    const into = line?.walletId ? `, comes into ${ctx.walletName(line.walletId)}` : '';
    return { key: `f-${f.lineId}`, name: 'Funded by', detail: `${line?.name ?? 'An income'}${into}`, amount: fmt(f.amount), href: line ? `/budget/income/${line.id}` : undefined };
  });
  if (!i.funding.length) money.push({ key: 'f-none', name: 'Funded by', detail: 'Nothing yet. Pick the income that pays for it.', amount: null, href: `/budget/item/${encodeURIComponent(basketId)}/${encodeURIComponent(itemId)}/edit` });
  const pairs = ctx.month.transfers.moves.filter((m) => m.toGo > 0.004 && m.shares.some((s) => s.itemId === i.id));
  for (const m of pairs) {
    const share = Math.min(r2(m.shares.filter((s) => s.itemId === i.id).reduce((s, x) => s + x.amount, 0)), st.toMove + st.waits || Infinity);
    const charge = m.chosen?.known ? `, charge ${fmt(m.chosen.fee)}` : '';
    money.push({ key: `m-${m.key}`, name: 'Money to move', detail: `${ctx.walletName(m.fromWalletId)} to ${ctx.walletName(m.toWalletId)}${charge}`, amount: fmt(share), href: moveHref(m) });
  }
  if (i.walletId && st.state !== 'paid') {
    const has = balance(i.walletId);
    if (has !== null) {
      const kept = input.items.filter((x) => x.id !== i.id && x.walletId === i.walletId && states.get(x.id)?.state === 'ready').map((x) => x.name);
      money.push({ key: 'wallet', name: `${wallet} today`, detail: `Has ${fmt(has)}${kept.length ? `, kept for ${andList(kept)}` : ''}`, amount: fmt(has) });
    }
  }

  const basketItems = input.items.filter((x) => x.basketId === basketId);
  const bPlanned = r2(basketItems.reduce((s, x) => s + x.planned, 0));
  const bPaid = r2(basketItems.reduce((s, x) => s + Math.min(x.paid, x.planned), 0));
  const facts: ItemRowView[] = [];
  if (!i.allowance && i.due) facts.push({ key: 'date', name: 'Date', detail: st.state === 'paid' ? `Paid ${short(i.paidOn ?? i.due)}` : 'Drag it on the calendar to change', amount: short(i.due) });
  facts.push({ key: 'basket', name: 'Basket', detail: `${i.basketName}, ${fmt(bPaid)} of ${fmt(bPlanned)} paid`, amount: null, href: `/budget/basket/${encodeURIComponent(basketId)}` });
  if (lastMonth) facts.push({ key: 'last', name: 'Last month', detail: `Paid ${short(lastMonth.date)}${lastMonth.walletId ? ` from ${ctx.walletName(lastMonth.walletId)}` : ''}`, amount: fmt(lastMonth.amount) });

  const repeats = i.repeatsDay ? ` Repeats every month on the ${nth(i.repeatsDay)}.` : '';
  return {
    title: i.name,
    hero: {
      label: i.allowance ? `Over the month, from ${wallet ?? 'no wallet'}` : `${i.due ? `Due ${short(i.due)}` : 'No date'}${wallet ? `, from ${wallet}` : ''}`,
      figure: i.planned,
      line: `${i.basketName} basket.${repeats}`,
      pills,
    },
    money,
    facts,
    due: i.due,
    recurring: Boolean(i.repeatsDay),
    basketId,
    itemId,
    left: st.left,
    paid: st.state === 'paid',
  };
}

// ---- The basket itself, whatever the month (brief 19 Dec 2026, Task 2) ----

export interface BasketFact {
  label: string;
  value: string;
}

/** An item with no line in the month in view: its usual plan, muted. */
export interface OffMonthRow {
  key: string;
  name: string;
  detail: string;
  amount: number;
  href: string;
}

/** One item on a basket's page, active in the month or not (brief 19 Dec 2026, basket edit). */
export interface OverviewItemRow {
  key: string;
  itemId: string;
  name: string;
  detail: string;
  /** Active: recorded this month (income: expected). Not active: its last plan, muted. */
  amount: number;
  /** Active: "of 60,000" (income: "expected"). */
  caption: string | null;
  /** Actual over planned, for the ring; null when not active. */
  share: number | null;
  active: boolean;
  retired: boolean;
  href: string;
}

export interface BasketOverview {
  id: string;
  title: string;
  type: FlowType;
  note: BasketMonthNote;
  facts: BasketFact[];
  /** Every item, active ones first (basketMonthSummary). */
  items: OverviewItemRow[];
  /** Every item not active in the month (not started, retired, another month's). */
  otherItems: OffMonthRow[];
}

const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Not planned for December", "Not expected in December" (income) or "Retired". */
export function notPlannedText(type: FlowType, month: string, retired: boolean): string {
  if (retired) return 'Retired';
  const name = MONTH_LONG[Number(month.slice(5, 7)) - 1] ?? month;
  return type === 'Income' ? `Not expected in ${name}` : `Not planned for ${name}`;
}

/**
 * The parts of a basket's page that never depend on the month having a
 * plan: its name, kind, Fixed or Variable, funding source (not for income
 * baskets) and notes, the month summary note, and every item. Every figure
 * comes from basketMonthSummary. A basket page is never blank.
 */
export function basketOverview(input: {
  basket: { id: string; name: string; type?: FlowType | null; kind?: 'Fixed' | 'Variable' | null; notes?: string | null; description?: string | null };
  month: string;
  summary: BasketMonthSummary;
  fundingName: string | null;
  /** Expense items: the line's own words this month ("Due 12 Dec, needs a move"). */
  detailText?: Map<string, string>;
  fmt: (amount: number) => string;
}): BasketOverview {
  const { basket, month, summary, fmt } = input;
  const type = (basket.type ?? 'Expense') as FlowType;
  const facts: BasketFact[] = [
    { label: 'Kind', value: `${type === 'Transfer' ? 'Transfer' : type} basket` },
    { label: 'Fixed or Variable', value: basket.kind ?? 'Variable' },
  ];
  // Income baskets are never funded by an income line (Task 4.4).
  if (type !== 'Income') facts.push({ label: 'Funded by', value: input.fundingName ?? 'Not set' });
  const notes = (basket.notes || basket.description || '').trim();
  if (notes) facts.push({ label: 'Notes', value: notes });
  const href = (itemId: string) => `/budget/item/${encodeURIComponent(basket.id)}/${encodeURIComponent(itemId)}`;
  const items: OverviewItemRow[] = summary.items.map((i) => {
    const base = { key: i.itemId, itemId: i.itemId, name: i.name, active: i.active, retired: i.retired, href: href(i.itemId) };
    if (!i.active) return { ...base, detail: notPlannedText(type, month, i.retired), amount: i.lastPlan, caption: null, share: null };
    const share = i.planned > 0 ? i.actual / i.planned : i.actual > 0 ? 1 : 0;
    if (type === 'Income') return { ...base, detail: `Received ${fmt(i.actual)} of ${fmt(i.planned)}`, amount: i.planned, caption: 'expected', share };
    return { ...base, detail: input.detailText?.get(i.itemId) ?? '', amount: i.actual, caption: `of ${fmt(i.planned)}`, share };
  });
  return {
    id: basket.id,
    title: basket.name,
    type,
    note: basketMonthNote({ basketId: basket.id, month, type, planned: summary.planned, actual: summary.actual, plannedCount: summary.count, offPlan: { amount: summary.unplanned, count: summary.unplannedCount }, fmt }),
    facts,
    items,
    otherItems: items.filter((i) => !i.active).map((i) => ({ key: i.key, name: i.name, detail: i.detail, amount: i.amount, href: i.href })),
  };
}

/**
 * What an archived basket's pages allow (19 Dec 2026, income basket picker
 * follow-up):
 *   live           everything.
 *   archived       an archived Expense (or other) basket: Unarchive only;
 *                  no Edit, Duplicate, Delete, Add item or item actions.
 *   incomeHistory  an archived Income basket, a shell since the 10 Dec
 *                  migration: read-only history. No Unarchive, and nothing
 *                  that writes to an income line; each item opens its line.
 */
export type BasketMode = 'live' | 'archived' | 'incomeHistory';

export function basketMode(basket: { archived?: boolean | null; type?: string | null } | null | undefined): BasketMode {
  if (!basket?.archived) return 'live';
  return basket.type === 'Income' ? 'incomeHistory' : 'archived';
}

/** The note at the top of an archived Income basket. */
export const INCOME_HISTORY_NOTE = 'Income now lives on income lines.';

/** An archived Income basket's item opens its income line (same id). */
export const incomeLineHref = (itemId: string) => `/budget/income/${encodeURIComponent(itemId)}`;
