// Budget on a wide screen (money planning brief, revision 4, section 2,
// W1): the four areas as compact white cards that are the tabs, the
// selected area's lists on the left, and Needs you on the right with every
// callout from the four areas and the transfer charges line. Pure.

import { andList, areaPage, basketGroup, incomeFigures, planCard, reportCard, type BudgetArea, type PageCallout, type PageCard, type PageContext, type PageRow } from './budgetPages';
import { ringShare } from './budgetCard';
import { REPAYMENTS_BASKET } from './moneyMonth';

const r2 = (n: number) => Math.round(n * 100) / 100;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

export interface WebCard {
  area: BudgetArea;
  label: string;
  figure: number;
  line: string;
  share: number;
}

export interface WebList {
  title: string;
  count: string;
  link: { label: string; href: string } | null;
  rows: PageRow[];
}

export interface WebBudget {
  /** The month at a glance: the plan, and what really happened. */
  summary: PageCard[];
  cards: WebCard[];
  lists: WebList[];
  needsYou: PageCallout[];
  charges: { due: number; paid: number } | null;
}

/** Each basket's row: its wallet and what funds it, or an allowance's weekly amount. */
function basketRows(ctx: PageContext): PageRow[] {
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

/** Goals that need a plan (nothing planned, or behind): Needs you. */
function goalCallouts(ctx: PageContext): PageCallout[] {
  const { fmt } = ctx;
  return ctx.month.savings.goals.flatMap((g): PageCallout[] => {
    const goal = ctx.input.goals.find((x) => x.id === g.id);
    if (!goal) return [];
    const by = monthYear(goal.targetDate);
    if (g.status === 'nothing_planned') return [{ tone: 'info', title: `${g.name} has nothing planned`, text: `It needs ${fmt(g.neededMonthly)} a month to reach ${fmt(goal.target)} by ${by}.`, action: { label: 'Plan it', href: `/budget/savings/${g.id}/edit` } }];
    if (g.status === 'behind') return [{ tone: 'warning', title: `${g.name} is behind by ${fmt(g.behindBy)} a month`, text: `It needs ${fmt(g.neededMonthly)} a month to reach ${fmt(goal.target)} by ${by}.`, action: { label: 'Plan more', href: `/budget/savings/${g.id}/edit` } }];
    return [];
  });
}

/** One callout per income line with money not planned ("80,000 of Salary not planned"). */
function incomeCallouts(ctx: PageContext): PageCallout[] {
  const { fmt } = ctx;
  if (ctx.month.plan.left <= 0.004) return [];
  return ctx.month.income.perLine
    .map((l) => ({ l, left: r2(l.expected - l.planned) }))
    .filter((x) => x.left > 0.004)
    .sort((a, b) => b.left - a.left)
    .slice(0, 1)
    .map(({ l, left }) => ({ tone: 'success' as const, title: `${fmt(left)} of ${l.name} not planned`, text: 'Give it to a basket or a goal.', action: { label: 'Plan it', href: `/budget/income/${l.id}` } }));
}

export function webBudget(ctx: PageContext, area: BudgetArea, walletType: (id: string) => string | null, offers: string[] = []): WebBudget {
  const { month: mm, fmt } = ctx;
  const goals = mm.savings.goals.length;
  const inc = incomeFigures(mm);
  const cards: WebCard[] = [
    { area: 'expenses', label: 'Expenses', figure: mm.expenses.planned, line: `${fmt(mm.expenses.paid)} paid, ${fmt(mm.expenses.toGo)} to go`, share: ringShare(mm.expenses.paid, mm.expenses.planned) },
    { area: 'income', label: 'Income', figure: inc.total, line: mm.borrowed.total > 0.004 ? `${fmt(inc.received)} received, ${fmt(mm.borrowed.total)} borrowed` : `${fmt(inc.received)} received, ${fmt(inc.toCome)} to come`, share: ringShare(inc.received, inc.total) },
    { area: 'savings', label: 'Savings', figure: mm.savings.saved, line: `of ${fmt(mm.savings.target)} across ${goals === 1 ? '1 goal' : `${goals} goals`}`, share: ringShare(mm.savings.saved, mm.savings.target) },
    { area: 'transfers', label: 'Transfers', figure: mm.transfers.total, line: `${fmt(mm.transfers.moved)} moved, charges due ${fmt(mm.transfers.chargesDue)}`, share: ringShare(mm.transfers.moved, mm.transfers.total) },
  ];
  const page = areaPage(area, ctx, walletType, true, offers);
  const first = area === 'expenses' ? page.list.rows.slice(0, 3) : page.list.rows;
  const lists: WebList[] = [{ title: page.list.title, count: area === 'expenses' ? String(first.length) : page.list.count, link: page.list.link, rows: first }];
  if (area === 'expenses') {
    const baskets = basketRows(ctx);
    lists.push({ title: 'Baskets', count: String(baskets.length), link: { label: 'New basket', href: '/budget/basket/new' }, rows: baskets });
  }
  const move = areaPage('transfers', ctx, walletType, false).callout;
  const offer = areaPage('savings', ctx, walletType, false, offers).callout;
  const needsYou = [move, ...incomeCallouts(ctx), ...goalCallouts(ctx), offer].filter((c): c is PageCallout => Boolean(c));
  const charges = mm.transfers.chargesDue > 0.004 || mm.transfers.chargesPaid > 0.004 ? { due: mm.transfers.chargesDue, paid: mm.transfers.chargesPaid } : null;
  return { summary: [planCard(ctx), reportCard(ctx)], cards, lists, needsYou, charges };
}
