// Budget on a wide screen (money planning brief, revision 4, section 2,
// W1): Expenses, Income and Savings as compact white cards that are the tabs, the
// selected area's lists on the left, and Needs you on the right with every
// callout from them. Transfers are one banner that opens their own page
// (owner, 20 Dec 2026). Pure.

import { areaPage, basketRows, coveredRows, incomeFigures, planCard, reportCard, seeAllHref, type BudgetArea, type PageCallout, type PageCard, type PageContext, type PageRow } from './budgetPages';
import { ringShare } from './budgetCard';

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
  ];
  const page = areaPage(area, ctx, walletType, true, offers);
  const first = area === 'expenses' ? page.list.rows.slice(0, 3) : page.list.rows;
  const lists: WebList[] = [{ title: page.list.title, count: area === 'expenses' ? String(first.length) : page.list.count, link: page.list.link, rows: first }];
  if (area === 'expenses') {
    const covered = coveredRows(ctx);
    lists.push({ title: 'Covered this month', count: String(covered.length), link: covered.length > 5 ? { label: 'See all', href: seeAllHref('expenses', 'covered') } : null, rows: covered.slice(0, 5) });
    const baskets = basketRows(ctx);
    lists.push({ title: 'Baskets', count: String(baskets.length), link: { label: 'New basket', href: '/budget/basket/new' }, rows: baskets });
  }
  const offer = areaPage('savings', ctx, walletType, false, offers).callout;
  const needsYou = [...incomeCallouts(ctx), ...goalCallouts(ctx), offer].filter((c): c is PageCallout => Boolean(c));
  return { summary: [planCard(ctx), reportCard(ctx)], cards, lists, needsYou };
}
