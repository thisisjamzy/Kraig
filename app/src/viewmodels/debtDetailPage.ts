// The phone debt page (D03, D03b to D03f, D03O): what each part says in
// each state. Pure; tested in test/debtDetailPage.test.ts. The logic hook
// (src/logic/debtDetail) works out the standing today and the schedule
// with interest and passes them in.
//
// Split amounts in the schedule are rounded to the nearest 100 (owner,
// 9 Dec 2026): "68,600 loan, 6,400 interest".

import type { DebtRingState } from '@/src/widgets/Debts/DebtRing';
import { percentOf, ukDate } from './debtsPage';

export type DetailState = 'active' | 'overdue' | 'noPlan' | 'paidOff' | 'settled';

export interface DetailInput {
  name: string;
  lender: string;
  direction: 'owe' | 'owed';
  status: 'active' | 'forgiven' | 'cancelled';
  principal: number;
  startDate: Date;
  /** "12% a year" and "Compound", or null for none. */
  interest: { rate: string; method: string; startDate: Date } | null;
  standing: { left: number; interestAccrued: number; interestPaid: number; principalRepaid: number; totalRepaid: number };
  /** Has a repeating plan or dated repayments still to come. */
  hasPlan: boolean;
  /** The schedule from today (the first may be overdue), with splits. */
  events: { key: string; date: Date; amount: number; toInterest: number; toPrincipal: number; everything: boolean; scheduledId: string | null }[];
  paidOffOn: Date | null;
  paidOffAt: Date | null;
  settled: { kind: 'forgiven' | 'cancelled'; amount: number; date: Date } | null;
  /** Newest first, with where the money came from or went. */
  repayments: { id: string; date: Date; amount: number; wallet: string | null; transactionId: string | null }[];
  walletName: string | null;
  priority: 'low' | 'medium' | 'high';
  notes: string;
  reference: string | null;
  /** Part of the loan moved into savings goals (money planning 4.3), per goal. */
  toGoals?: { goalId: string; name: string; amount: number }[];
}

export interface Tile {
  label: string;
  value: string;
  /** Mono for amounts. */
  amount?: boolean;
  sub: string;
  /** The amber "Was due 28 Nov". */
  late?: boolean;
  /** Where a tap goes. */
  to: 'interest' | 'schedule' | 'plan' | null;
}

export interface DetailPage {
  state: DetailState;
  owed: boolean;
  callout: { text: string; amount: number; date: Date } | null;
  hero: { share: number; ring: DebtRingState; percent: string; centre: string; headline: string; headlineAmount: number | null; headlineUnit: string; sub: string };
  /** The two buttons under the hero (one for a settled debt). */
  actions: { primary: { label: string; action: 'repay' | 'repayments' } | null; secondary: { label: string; action: 'plan' | 'archive' | 'reopen' } };
  tiles: Tile[] | null;
  where: { title: string; lines: { label: string; amount: number; tone: 'loan' | 'interest' }[] } | null;
  /** Where the loan's money went: moved into goals (4.3). */
  toGoals: { title: string; lines: { goalId: string; name: string; label: string; amount: number }[] } | null;
  noPlan: boolean;
  comingUp: { key: string; date: string; line: string | null; late: boolean; amount: number; scheduledId: string | null }[];
  recent: { id: string; date: string; line: string; amount: number; transactionId: string | null }[];
  details: { label: string; value: string; change?: 'wallet'; mono?: boolean; block?: boolean }[];
}

const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const short = (d: Date) => ukDate(d, { day: 'numeric', month: 'short' });
const long = (d: Date) => ukDate(d, { day: 'numeric', month: 'short', year: 'numeric' });
const monthYear = (d: Date) => ukDate(d, { month: 'short', year: 'numeric' });

/** The nearest 100, for the schedule's splits (owner, 9 Dec 2026). */
export const toHundred = (n: number) => Math.round(n / 100) * 100;

const PRIORITY: Record<DetailInput['priority'], string> = { high: 'High', medium: 'Medium', low: 'Low' };

export function debtDetailPage(input: DetailInput, today: Date, format: (n: number) => string): DetailPage {
  const owed = input.direction === 'owed';
  const s = input.standing;
  const settled = input.status === 'forgiven' || input.status === 'cancelled';
  const paidOff = !settled && s.left <= 0.005;
  const next = input.events.find((e) => e.amount > 0.005) ?? null;
  const late = Boolean(next && dayOf(next.date) < dayOf(today));
  const state: DetailState = settled ? 'settled' : paidOff ? 'paidOff' : late ? 'overdue' : input.hasPlan && next ? 'active' : 'noPlan';
  const share = input.principal > 0 ? Math.min(1, s.principalRepaid / input.principal) : 0;
  const hasInterest = Boolean(input.interest) || s.interestAccrued > 0.005;

  // The hero.
  let hero: DetailPage['hero'];
  if (paidOff) {
    const paidOn = input.paidOffAt ?? input.repayments[0]?.date ?? null;
    const parts = [`${paidOn ? `on ${long(paidOn)}. ` : ''}${format(s.totalRepaid)} ${owed ? 'received' : 'paid'}`];
    if (s.interestPaid > 0.005) parts.push(`${format(s.interestPaid)} of it interest`);
    hero = { share: 1, ring: 'paidOff', percent: '100%', centre: owed ? 'received' : 'paid off', headline: owed ? 'All back' : 'Paid off', headlineAmount: null, headlineUnit: '', sub: `${parts.join(', ')}.` };
  } else if (settled && input.settled) {
    const who = input.settled.kind === 'forgiven' ? 'You forgave' : `${input.lender || 'The lender'} wrote off`;
    hero = {
      share,
      ring: input.settled.kind === 'forgiven' ? 'forgiven' : 'settled',
      percent: `${percentOf(share, 1)}%`,
      centre: owed ? 'received before it ended' : 'paid before it ended',
      headline: input.settled.kind === 'forgiven' ? 'Forgiven' : 'Cancelled',
      headlineAmount: null,
      headlineUnit: '',
      sub: `${who} ${format(input.settled.amount)} on ${short(input.settled.date)}. No wallet money moved.`,
    };
  } else {
    const base = owed ? `of ${format(input.principal)} you lent` : `of ${format(input.principal)} borrowed`;
    const interest = s.interestAccrued > 0.005 ? ` + ${format(s.interestAccrued)} interest so far` : owed && !input.interest ? ', no interest' : '';
    hero = {
      share,
      ring: 'active',
      percent: `${percentOf(share, s.left)}%`,
      centre: owed ? 'received' : 'of the loan paid',
      headline: '',
      headlineAmount: s.left,
      headlineUnit: owed ? 'to come' : 'left',
      sub: `${base}${interest}`,
    };
  }

  const actions: DetailPage['actions'] = settled
    ? { primary: null, secondary: { label: 'Reopen', action: 'reopen' } }
    : paidOff
      ? { primary: { label: 'See all repayments', action: 'repayments' }, secondary: { label: 'Archive', action: 'archive' } }
      : { primary: { label: owed ? 'Record money received' : 'Record a repayment', action: 'repay' }, secondary: { label: 'Plan', action: 'plan' } };

  // The three tiles, for an open debt.
  let tiles: Tile[] | null = null;
  if (!settled && !paidOff) {
    const interestTile: Tile = input.interest
      ? { label: 'Interest', value: input.interest.rate, sub: input.interest.method, to: 'interest' }
      : { label: 'Interest', value: 'None', sub: 'Not set', to: 'interest' };
    if (owed) {
      tiles = [
        interestTile,
        next
          ? { label: 'Due back', value: format(next.amount), amount: true, sub: late ? `Was due ${short(next.date)}` : short(next.date), late, to: 'schedule' }
          : { label: 'Due back', value: 'None', sub: 'No date set', to: 'plan' },
        { label: 'Lent on', value: short(input.startDate), sub: String(input.startDate.getFullYear()), to: null },
      ];
    } else {
      tiles = [
        interestTile,
        next
          ? { label: 'Next payment', value: format(next.amount), amount: true, sub: late ? `Was due ${short(next.date)}` : short(next.date), late, to: 'schedule' }
          : { label: 'Next payment', value: 'None', sub: 'Not planned', to: 'plan' },
        input.paidOffOn
          ? { label: 'Paid off by', value: monthYear(input.paidOffOn), sub: 'at this plan', to: 'plan' }
          : { label: 'Paid off by', value: 'No plan', sub: next ? 'Never at this plan' : 'Set one to see', to: 'plan' },
      ];
    }
  }

  // Where the money went.
  const count = input.repayments.length;
  let where: DetailPage['where'] = null;
  if (count > 0) {
    const words = `${format(s.totalRepaid)} in ${count} ${count === 1 ? 'payment' : 'payments'}`;
    if (owed) {
      const lines: { label: string; amount: number; tone: 'loan' | 'interest' }[] = [{ label: 'Back to you', amount: s.principalRepaid, tone: 'loan' }];
      if (hasInterest) lines.push({ label: 'Interest', amount: s.interestPaid, tone: 'interest' });
      where = { title: `Received ${words}`, lines };
    } else {
      const lines: { label: string; amount: number; tone: 'loan' | 'interest' }[] = [{ label: 'Off the loan', amount: s.principalRepaid, tone: 'loan' }];
      if (hasInterest) lines.push({ label: 'Interest', amount: s.interestPaid, tone: 'interest' });
      where = { title: `Repaid ${words}`, lines };
    }
  }

  const goalLines = (input.toGoals ?? []).filter((g) => g.amount > 0.005);
  const goalTotal = goalLines.reduce((sum, g) => sum + g.amount, 0);
  const toGoals: DetailPage['toGoals'] = goalLines.length
    ? { title: `${format(Math.round(goalTotal * 100) / 100)} moved to ${goalLines.length === 1 ? 'a goal' : `${goalLines.length} goals`}`, lines: goalLines.map((g) => ({ goalId: g.goalId, name: g.name, label: `To ${g.name}`, amount: g.amount })) }
    : null;

  // Coming up: the next 3, the overdue one first.
  const comingUp =
    settled || paidOff
      ? []
      : input.events
          .filter((e) => e.amount > 0.005)
          .slice(0, 3)
          .map((e) => {
            const isLate = dayOf(e.date) < dayOf(today);
            let line: string | null = null;
            if (isLate) line = 'Overdue';
            else if (e.toInterest > 0.005) line = `${format(toHundred(e.toPrincipal))} loan, ${format(toHundred(e.toInterest))} interest`;
            else if (e.everything) line = 'Everything left';
            return { key: e.key, date: short(e.date), line, late: isLate, amount: e.amount, scheduledId: e.scheduledId };
          });

  const recent = input.repayments.slice(0, 3).map((r) => ({
    id: r.id,
    date: short(r.date),
    line: r.wallet ? `${owed ? 'Into' : 'From'} ${r.wallet}` : 'Not from a wallet',
    amount: r.amount,
    transactionId: r.transactionId,
  }));

  const details: DetailPage['details'] = [];
  if (input.lender) details.push({ label: owed ? 'Who' : 'Lender', value: input.lender });
  details.push({ label: owed ? 'Lent from' : 'Landed in', value: input.walletName ?? 'Record only', change: 'wallet' });
  details.push({ label: owed ? 'Lent on' : 'Taken on', value: long(input.startDate) });
  if (input.interest) details.push({ label: 'Interest starts', value: long(input.interest.startDate) });
  details.push({ label: 'Priority', value: PRIORITY[input.priority] });
  if (input.notes.trim()) details.push({ label: 'Notes', value: input.notes.trim(), block: true });
  if (input.reference) details.push({ label: 'Reference', value: input.reference, mono: true });

  return {
    state,
    owed,
    callout: state === 'overdue' && next ? { text: `${format(next.amount)} was due on ${short(next.date)}.`, amount: next.amount, date: next.date } : null,
    hero,
    actions,
    tiles,
    where,
    toGoals,
    noPlan: state === 'noPlan',
    comingUp,
    recent,
    details,
  };
}
