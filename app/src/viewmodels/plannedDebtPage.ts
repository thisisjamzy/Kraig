// A planned debt on a phone (docs/screens/debts/phone D09 to D12; brief
// "Debts rebuild", Phase 6): the hero and tiles, "When it comes in, it
// pays for" (one split bar by basket, each basket with its items, Not
// assigned yet), the planned repayments, and the words of the outcomes
// (It came in, Partly, It did not happen). Pure; tested in
// test/plannedDebtPage.test.ts.

import type { InterestTerms } from './debtInterest';
import { interestWords } from './debtInterest';
import { ukDate } from './debtsPage';

type Format = (n: number) => string;
export type Confidence = 'confirmed' | 'likely' | 'uncertain';

/** The basket colours, in order (label tokens: --label-<tone>-fg). */
export const BASKET_TONES = ['purple', 'teal', 'blue', 'amber', 'rose', 'lime', 'orange', 'green'] as const;
export type BasketTone = (typeof BASKET_TONES)[number];

const DAY = 86_400_000;
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const dayMonth = (d: Date) => ukDate(d, { day: 'numeric', month: 'short' });
const monthName = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long' });
// "First order" reads "first order" after the basket; a one-word name
// ("January") keeps its capital.
const lowerFirst = (s: string) => (s && s.includes(' ') ? s[0].toLowerCase() + s.slice(1) : s);

/** "A", "A and B", "A, B and C". */
export function andList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Hero and tiles (D09)

const SURE_SUB: Record<Confidence, string> = { confirmed: 'In every forecast', likely: 'In forecasts', uncertain: 'Optimistic only' };
const SURE_WORD: Record<Confidence, string> = { confirmed: 'Confirmed', likely: 'Likely', uncertain: 'Uncertain' };

export interface PlannedHero {
  /** In the dashed ring: "10 Jan". */
  day: string;
  /** "expected", or "was expected" once it did not happen. */
  dayWord: string;
  amount: string;
  /** "From Société Générale, into SGC current account". */
  from: string;
  tiles: { label: string; value: string; sub: string }[];
}

/** "in 33 days", "tomorrow", "today", "3 days ago". */
export function daysWords(to: Date, today: Date): string {
  const n = Math.round((dayOf(to) - dayOf(today)) / DAY);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

export function plannedHero(
  input: { expectedDate: Date | null; amount: number; lender: string; wallet: string | null; confidence: Confidence; terms: InterestTerms | null; planned: boolean; today: Date },
  format: Format
): PlannedHero {
  const w = interestWords(input.terms);
  const from = [input.lender ? `From ${input.lender}` : '', input.wallet ? `into ${input.wallet}` : ''].filter(Boolean).join(', ');
  return {
    day: input.expectedDate ? dayMonth(input.expectedDate) : 'No date',
    dayWord: input.planned ? 'expected' : 'was expected',
    amount: `${format(input.amount)} planned`,
    from: from ? from[0].toUpperCase() + from.slice(1) : '',
    tiles: [
      input.terms ? { label: 'Interest', value: w.rate, sub: w.method } : { label: 'Interest', value: 'None', sub: 'No interest' },
      {
        label: 'Expected',
        value: input.expectedDate ? dayMonth(input.expectedDate) : 'No date',
        sub: input.expectedDate ? daysWords(input.expectedDate, input.today) : '',
      },
      { label: 'How sure', value: SURE_WORD[input.confidence], sub: input.planned ? SURE_SUB[input.confidence] : 'Not in forecasts' },
    ],
  };
}

// ---------------------------------------------------------------------------
// "When it comes in, it pays for" (D09)

export interface FundedItem {
  bucketId: string;
  bucketName: string;
  itemId: string;
  name: string;
  amount: number;
  due: Date | null;
}

export interface PaysFor {
  /** "450,000 of 500,000 assigned". */
  line: string;
  /** "90%". */
  percent: string;
  assigned: number;
  /** One per basket, in the order shown; share of the expected amount. */
  segments: { bucketId: string; share: number; tone: BasketTone }[];
  groups: { bucketId: string; name: string; tone: BasketTone; total: number; items: { key: string; label: string; amount: number }[] }[];
  /** What is not tied to an item yet (0 when all of it is). */
  notAssigned: number;
}

export function paysForView(items: FundedItem[], expected: number, format: Format): PaysFor {
  const groups: PaysFor['groups'] = [];
  const byBucket = new Map<string, PaysFor['groups'][number]>();
  for (const i of items) {
    let g = byBucket.get(i.bucketId);
    if (!g) {
      g = { bucketId: i.bucketId, name: i.bucketName, tone: BASKET_TONES[groups.length % BASKET_TONES.length], total: 0, items: [] };
      byBucket.set(i.bucketId, g);
      groups.push(g);
    }
    g.total += i.amount;
    g.items.push({ key: `${i.bucketId}/${i.itemId}`, label: i.due ? `${i.name}, due ${dayMonth(i.due)}` : i.name, amount: i.amount });
  }
  const assigned = groups.reduce((s, g) => s + g.total, 0);
  const base = Math.max(expected, assigned, 1);
  return {
    line: `${format(assigned)} of ${format(expected)} assigned`,
    percent: expected > 0 ? `${Math.round((assigned / expected) * 100)}%` : '',
    assigned,
    segments: groups.map((g) => ({ bucketId: g.bucketId, share: g.total / base, tone: g.tone })),
    groups,
    notAssigned: Math.max(0, expected - assigned),
  };
}

// ---------------------------------------------------------------------------
// Planned repayments (D09): the first two, then a run of equal ones folded.

export interface PlannedRow {
  key: string;
  date: string;
  sub: string;
  amount: number;
}

function intervalWord(a: Date, b: Date): string {
  const days = Math.round((dayOf(b) - dayOf(a)) / DAY);
  if (days >= 6 && days <= 8) return 'Weekly';
  if (days >= 13 && days <= 15) return 'Every 2 weeks';
  if (days >= 27 && days <= 32) return 'Monthly';
  if (days >= 360 && days <= 370) return 'Yearly';
  return 'Then';
}

export function plannedRepaymentRows(list: { date: Date; amount: number }[], format: Format): PlannedRow[] {
  const sorted = [...list].sort((a, b) => a.date.getTime() - b.date.getTime());
  const rows: PlannedRow[] = [];
  sorted.slice(0, 2).forEach((r, i) => {
    rows.push({ key: `p${i}`, date: dayMonth(r.date), sub: i === 0 ? 'First repayment' : intervalWord(sorted[0].date, r.date), amount: r.amount });
  });
  const rest = sorted.slice(2);
  if (rest.length >= 2 && rest.every((r) => Math.abs(r.amount - rest[0].amount) < 0.005)) {
    rows.push({
      key: 'rest',
      date: `${dayMonth(rest[0].date)} to ${dayMonth(rest[rest.length - 1].date)}`,
      sub: `${rest.length} more of ${format(rest[0].amount)}`,
      amount: rest.reduce((s, r) => s + r.amount, 0),
    });
  } else {
    rest.forEach((r, i) => rows.push({ key: `p${i + 2}`, date: dayMonth(r.date), sub: intervalWord(sorted[i + 1].date, r.date), amount: r.amount }));
  }
  return rows;
}

// ---------------------------------------------------------------------------
// The outcomes (D10, D11, D12)

/** D10: "This records 500,000 as Debt financing income into SGC current account. Shop stock and Rent become ready to pay." */
export function cameInLine(input: { amount: number; wallet: string | null; baskets: string[] }, format: Format): string {
  const into = input.wallet ? ` into ${input.wallet}` : ', not into a wallet';
  const ready = input.baskets.length ? ` ${andList(input.baskets)} ${input.baskets.length === 1 ? 'becomes' : 'become'} ready to pay.` : '';
  return `This records ${format(input.amount)} as Debt financing income${into}.${ready}`;
}

/** "Shop stock, first order" from the basket and the item. */
export const coverLabel = (i: Pick<FundedItem, 'bucketName' | 'name'>) => `${i.bucketName}, ${lowerFirst(i.name)}`;

export interface CoverView {
  title: string;
  sub: string;
  covered: number;
  /** What is left over for the choice: the unticked items. */
  rest: number;
  restItems: FundedItem[];
  question: string;
}

/** D11-2: "What does 300,000 cover?"; ticked in priority order. */
export function coverView(items: FundedItem[], ticked: Set<string>, received: number, format: Format): CoverView {
  const covered = items.filter((i) => ticked.has(i.itemId)).reduce((s, i) => s + i.amount, 0);
  const restItems = items.filter((i) => !ticked.has(i.itemId));
  const rest = restItems.reduce((s, i) => s + i.amount, 0);
  return {
    title: `What does ${format(received)} cover?`,
    sub: `In priority order. Covered ${format(Math.min(covered, received))} of ${format(received)}.`,
    covered,
    rest,
    restItems,
    question: `What happens to the rest (${format(rest)})?`,
  };
}

export type RestChoice = 'postpone' | 'move' | 'retire';

/** The three choices for what is not covered (D11-2, D12-2). */
export function restChoices(restItems: FundedItem[], month: Date, otherLine: string | null, many: boolean): { value: RestChoice; title: string; sub: string }[] {
  const next = monthName(new Date(month.getFullYear(), month.getMonth() + 1, 1));
  const one = restItems.length === 1;
  return [
    {
      value: 'postpone',
      title: many ? 'Move to next month' : 'Move to next month',
      sub: one ? `${coverLabel(restItems[0])} moves to ${next}` : `They move to ${next}`,
    },
    {
      value: 'move',
      title: 'Pay from another income line',
      sub: otherLine ? (many ? `${otherLine} covers them instead` : `Choose ${otherLine} or another line`) : 'Choose another income line',
    },
    {
      value: 'retire',
      title: many ? 'Drop for this month' : 'Drop it for this month',
      sub: one ? 'It stays in the basket for other months' : 'They stay in their baskets for other months',
    },
  ];
}

const COUNT_WORDS = ['', 'one', 'both', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** D12-2: "Same for all three" ("Same for both", "Same for all 12"). */
export function sameForAll(n: number): string {
  if (n === 2) return 'Same for both';
  return n <= 10 ? `Same for all ${COUNT_WORDS[n]}` : `Same for all ${n}`;
}

/** The first day of the month after `d` as "yyyy-MM". */
export function nextMonthKey(d: Date): string {
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
}
