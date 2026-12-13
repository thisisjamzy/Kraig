// One month's move between two wallets (money planning brief, revision 4,
// 5.2 and 5.3): B2 Move money, B15 Record the move, B3 Paid another way.
// Pure; the sample month proves the figures (test/moveDetail).

import { andList, type PageContext } from './budgetPages';
import { moveKind, ratesOf, waysToMove, type FeeWallet, type MoveWay, type WayToMove } from './walletFees';
import type { PairMove } from './plans/plannedTransfers';
import type { FeeRates, MoveKind, MoveResolutionHow, RateBand } from '@/src/shared/firestore/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface MoveWallets {
  wallet: (id: string) => (FeeWallet & { id: string }) | null | undefined;
  /** Spendable balance today, or null when not known. */
  balance: (id: string) => number | null;
  walletType: (id: string) => string | null;
}

export interface WayRow {
  way: MoveWay;
  title: string;
  detail: string;
  fee: number | null;
  cheapest: boolean;
}

export interface MoveDetail {
  move: PairMove;
  title: string;
  hero: { label: string; figure: number; line: string; pills: string[] };
  ways: WayRow[];
  /** The way picked by default: the pair's chosen way, else the first. */
  chosen: MoveWay | null;
  from: { name: string; detail: string; amount: number };
  after: { name: string; detail: string; amount: number | null };
  /** "SGC to UBA, 366,000 for Monthly bills" (B3's lead). */
  lead: string;
  done: boolean;
}

const isMobile = (t: string | null) => /mobile/i.test(t ?? '');
const providerShort = (name: string, type: string | null) => (isMobile(type) ? name.split(' ')[0] : name);

/** The baskets (or items) a pair's move pays for, as words. */
function forWhat(ctx: PageContext, m: PairMove): string {
  const baskets = [...new Set(m.shares.map((s) => ctx.input.items.find((i) => i.id === s.itemId)?.basketName).filter((x): x is string => Boolean(x)))];
  if (m.savingsOnly) return 'goals';
  return baskets.length ? andList(baskets) : andList(m.shares.map((s) => s.name));
}

export function wayTitle(way: MoveWay, fromName: string, toName: string, fromType: string | null): string {
  if (way === 'cash') return isMobile(fromType) ? 'Cash out, then deposit' : 'Withdraw, then deposit';
  return `${fromName} to ${toName} directly`;
}

function wayDetail(w: WayToMove, fromName: string, toName: string, fromType: string | null, fmt: (n: number) => string): string {
  const when = w.days > 1 ? `over ${w.days} days` : 'same day';
  const ops = w.operations > (w.way === 'cash' ? 2 : 1) ? `, ${w.operations} operations` : '';
  if (!w.known) return w.way === 'direct' ? 'No fee known yet. Enter it once.' : `No fee known yet for ${fromName} or ${toName}.`;
  if (w.way === 'cash') return `${isMobile(fromType) ? `${providerShort(fromName, fromType)} agent` : fromName}, then a ${toName} branch, ${when}${ops}`;
  return `${w.fee > 0 ? `Charge ${fmt(w.fee)}` : 'No charge'}, ${when}${ops}`;
}

export function moveDetail(ctx: PageContext, key: string, wallets: MoveWallets): MoveDetail | null {
  const m = ctx.month.transfers.moves.find((x) => x.key === key);
  if (!m) return null;
  const { fmt } = ctx;
  const fromName = ctx.walletName(m.fromWalletId);
  const toName = ctx.walletName(m.toWalletId);
  const fromType = wallets.walletType(m.fromWalletId);
  const done = m.toGo <= 0.004;
  const amount = done ? m.total : m.toGo;
  const by = m.needBy ? ` by ${short(m.needBy)}` : '';
  const what = forWhat(ctx, m);
  const payments = m.shares.filter((s) => !s.savings);
  const items = payments.length === 1 ? `${payments[0].name} (${ctx.input.items.find((i) => i.id === payments[0].itemId)?.basketName ?? payments[0].lineName})` : what;
  const pills: string[] = [];
  if (done) pills.push('All moved');
  else if (m.moved > 0.004) pills.push(`${fmt(m.moved)} moved`);
  else pills.push(m.waiting ? 'Waits for money' : 'Not moved yet');
  if (m.resolved > 0.004) pills.push(`${fmt(m.resolved)} paid another way`);
  if (!done && m.chosen?.known) pills.push(`Forecast charge ${fmt(m.chosen.fee)}`);
  if (!done && m.chosen && m.chosen.days > 1) pills.push(`Over ${m.chosen.days} days`);

  const cheapestKnown = m.ways.filter((w) => w.known);
  const ways: WayRow[] = m.ways.map((w) => ({
    way: w.way,
    title: wayTitle(w.way, fromName, toName, fromType),
    detail: wayDetail(w, fromName, toName, fromType, fmt),
    fee: w.known ? w.fee : null,
    cheapest: cheapestKnown.length > 0 && m.ways.length > 1 && w === cheapestKnown[0],
  }));

  const has = wallets.balance(m.fromWalletId);
  const toHas = wallets.balance(m.toWalletId);
  const covered = payments.length === 1 ? `${payments[0].name} is covered` : payments.length ? `${andList(payments.map((p) => p.name))} are covered` : 'the goals are covered';
  return {
    move: m,
    title: 'Move money',
    hero: {
      label: done ? `Moved to ${toName}` : `Move to ${toName}${by}`,
      figure: amount,
      line: m.savingsOnly ? `So ${toName} gets this month's saving for ${what}.` : `So ${items} can be paid from ${toName} on time.`,
      pills,
    },
    ways: done ? [] : ways,
    chosen: m.chosen?.way ?? m.ways[0]?.way ?? null,
    from: { name: 'From', detail: has === null ? fromName : `${fromName} has ${fmt(has)}`, amount },
    after: done
      ? { name: 'After the move', detail: `${covered.charAt(0).toUpperCase()}${covered.slice(1)}`, amount: toHas }
      : { name: 'After the move', detail: toHas === null ? `${toName} gets ${fmt(amount)}, ${covered}` : `${toName} will have ${fmt(r2(toHas + amount))}, ${covered}`, amount: toHas === null ? null : r2(toHas + amount) },
    lead: `${fromName} to ${toName}, ${fmt(m.total)} for ${what}.`,
    done,
  };
}

// ------------------------------------------------------------ B15 record

/** The forecast charge for `amount` by `way`, or null when not known. */
export function forecastCharge(from: FeeWallet | null | undefined, to: FeeWallet | null | undefined, amount: number, way: MoveWay): number | null {
  if (!(amount > 0)) return 0;
  const w = waysToMove(from, to, amount, way).ways.find((x) => x.way === way);
  return w?.known ? w.fee : null;
}

export function chargeHint(forecast: number | null, fmt: (n: number) => string): string {
  return forecast === null ? 'No forecast yet. Enter it once and Dreda will remember it.' : `Forecast was ${fmt(forecast)}. Dreda learns from what you enter.`;
}

/**
 * A5: what a direct move's charge teaches the wallet's rates. Null when it
 * matches the forecast, or the way went through cash (two charges in one).
 */
export function learnedRates(from: FeeWallet | null | undefined, to: FeeWallet | null | undefined, amount: number, charge: number, way: MoveWay): { kind: MoveKind; rates: FeeRates } | null {
  if (way !== 'direct' || !(amount > 0) || charge < 0) return null;
  const forecast = forecastCharge(from, to, amount, 'direct');
  if (forecast !== null && Math.abs(forecast - charge) < 0.5) return null;
  const kind = moveKind(from, to, 'move');
  const owner = kind === 'deposit' ? to : from;
  const base: FeeRates = ratesOf(owner) ?? { provider: 'other', source: 'user' };
  const bands: RateBand[] = base[kind] ? [...base[kind]!] : [];
  const i = bands.findIndex((b) => amount >= b.min && (b.max === null || amount < b.max));
  const band: RateBand = i >= 0 ? { min: bands[i].min, max: bands[i].max, fixed: charge } : { min: 0, max: null, fixed: charge };
  if (i >= 0) bands[i] = band;
  else bands.push(band);
  return { kind, rates: { ...base, source: 'user', [kind]: bands } };
}

const KIND_WORDS: Record<MoveKind, string> = {
  withdrawal: 'withdrawals',
  deposit: 'deposits',
  sameProvider: 'transfers',
  otherProvider: 'transfers to other providers',
  toBank: 'transfers to banks',
  toMobile: 'transfers to mobile money',
  payment: 'payments',
};

export function learnQuestion(charge: number, walletName: string, kind: MoveKind, fmt: (n: number) => string): string {
  return `Use ${fmt(charge)} for ${walletName} ${KIND_WORDS[kind]} of this size from now on?`;
}

// ------------------------------------------------------------ B3 paid another way

export interface ResolutionChoice {
  how: MoveResolutionHow;
  title: string;
  detail: string;
}

export function resolutionChoices(ctx: PageContext, m: PairMove, picked: string[]): ResolutionChoice[] {
  const fromName = ctx.walletName(m.fromWalletId);
  const names = m.shares.filter((s) => picked.includes(s.itemId)).map((s) => s.name);
  const subject = names.length ? andList(names) : 'The payment';
  const was = names.length > 1 ? 'were' : 'was';
  return [
    { how: 'from_wallet', title: `Paid straight from ${fromName}`, detail: `${subject} ${was} paid by card from ${fromName}, where the money already was.` },
    { how: 'cash', title: 'Paid with cash', detail: 'The money was taken out and paid by hand.' },
    { how: 'other_wallet', title: 'Moved from another wallet', detail: 'Choose the wallet the money really came from.' },
    { how: 'not_needed', title: 'Not needed this month', detail: 'The payments it was for did not happen.' },
  ];
}

/** The amount B3 starts with: the picked items' shares, else what is left to move. */
export function resolutionAmount(m: PairMove, picked: string[]): number {
  const shares = m.shares.filter((s) => picked.includes(s.itemId));
  return shares.length ? r2(shares.reduce((s, x) => s + x.amount, 0)) : m.toGo;
}
