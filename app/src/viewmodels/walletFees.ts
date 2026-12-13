// Transfer and withdrawal fees per wallet (owner, 23 Nov 2026). The user
// keeps a wallet's schedule of fee bands; the app applies it. Pure: no
// Firestore, no React, so the bands can be tested at their edges.

import type { FeeBand, FeeKind, FeeProvider, FeeRates, FeeSchedule, MoveKind, RateBand } from '@/src/shared/firestore/types';
import { cameroonRates } from '@/src/shared/fees/cameroonRates';

/** Who pays fees when a schedule does not say: transfers and withdrawals. */
export const DEFAULT_FEE_APPLIES_TO: FeeKind[] = ['transfer', 'withdrawal'];

/** The band an amount falls in: inclusive of `min`, exclusive of `max`. */
export function bandFor(bands: FeeBand[], amount: number): FeeBand | null {
  for (const b of bands) {
    if (amount >= b.min && (b.max === null || amount < b.max)) return b;
  }
  return null;
}

/** The fee a wallet charges for moving `amount` out as `kind`, or 0 when it
 *  has no schedule, the schedule does not cover that kind, or no band holds
 *  the amount. A percent fee is rounded to the nearest whole unit. */
export function feeFor(wallet: { feeSchedule?: FeeSchedule | null } | null | undefined, amount: number, kind: FeeKind): number;
/** Appendix A2: what moving `amount` from one wallet to another costs, split by limits. */
export function feeFor(from: FeeWallet | null | undefined, to: FeeWallet | null | undefined, amount: number, type?: 'move' | 'payment'): MoveFee;
export function feeFor(a: FeeWallet | null | undefined, b: unknown, c: unknown, d?: unknown): number | MoveFee {
  if (typeof b === 'number') return scheduleFee(a, b, c as FeeKind);
  return directFee(a, b as FeeWallet | null | undefined, c as number, (d as 'move' | 'payment' | undefined) ?? 'move');
}

function scheduleFee(wallet: { feeSchedule?: FeeSchedule | null } | null | undefined, amount: number, kind: FeeKind): number {
  const schedule = wallet?.feeSchedule;
  if (!schedule || !(amount > 0)) return 0;
  const applies = schedule.appliesTo?.length ? schedule.appliesTo : DEFAULT_FEE_APPLIES_TO;
  if (!applies.includes(kind)) return 0;
  const band = bandFor(schedule.bands ?? [], amount);
  if (!band) return 0;
  const fee = band.kind === 'percent' ? (amount * band.fee) / 100 : band.fee;
  return Math.max(0, Math.round(fee));
}

/** Whether a wallet's schedule would set a fee for this kind of move. */
export function hasFeesFor(wallet: { feeSchedule?: FeeSchedule | null } | null | undefined, kind: FeeKind): boolean {
  const schedule = wallet?.feeSchedule;
  if (!schedule || !schedule.bands?.length) return false;
  const applies = schedule.appliesTo?.length ? schedule.appliesTo : DEFAULT_FEE_APPLIES_TO;
  return applies.includes(kind);
}

/** The first problem with a set of bands, in words, or null when they are
 *  sorted, start at 0, leave no gap, do not overlap, only the last is "and
 *  above", and no fee is negative. */
export function validateBands(bands: FeeBand[]): string | null {
  if (bands.length === 0) return 'Add at least one band.';
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    const row = `Row ${i + 1}`;
    if (!Number.isFinite(b.min) || b.min < 0) return `${row}: "From" must be 0 or more.`;
    if (b.max !== null && !(b.max > b.min)) return `${row}: "To" must be more than "From".`;
    if (!Number.isFinite(b.fee) || b.fee < 0) return `${row}: the fee can't be negative.`;
    if (b.kind === 'percent' && b.fee > 100) return `${row}: a percentage fee can't be more than 100%.`;
    if (i === 0 && b.min !== 0) return 'The first band must start at 0.';
    if (i > 0) {
      const prev = bands[i - 1];
      if (prev.max === null) return `Row ${i}: only the last band can be "and above".`;
      if (b.min < prev.max) return `Rows ${i} and ${i + 1} overlap.`;
      if (b.min > prev.max) return `There is a gap between rows ${i} and ${i + 1}.`;
    }
  }
  return null;
}

/** Bands as typed in the form (text fields) to numbers; blank "To" is "and above". */
export function parseBands(rows: { min: string; max: string; fee: string; kind: 'fixed' | 'percent' }[]): FeeBand[] {
  const num = (v: string) => Number(v.replace(/[^0-9.]/g, ''));
  return rows.map((r) => ({
    min: r.min.trim() === '' ? NaN : num(r.min),
    max: r.max.trim() === '' ? null : num(r.max),
    fee: r.fee.trim() === '' ? NaN : num(r.fee),
    kind: r.kind,
  }));
}

// ---------------------------------------------------------------------------
// Rates by kind of move (money planning brief, Appendix A, 10 Dec 2026).
// Extends the schedule above: a wallet's `feeRates` when it has them, else
// its old `feeSchedule` read as withdrawal and same-provider rates. Cash
// wallets are free.
// ---------------------------------------------------------------------------

export interface FeeWallet {
  id?: string;
  type?: string;
  feeSchedule?: FeeSchedule | null;
  feeRates?: FeeRates | null;
}

export interface MoveFee {
  fee: number;
  /** Operations it takes, above a per-operation limit. */
  operations: number;
  /** Days it takes, above a per-day limit. */
  days: number;
  /** False when a rate is missing ("Fee not known"). */
  known: boolean;
}

export type MoveWay = 'direct' | 'cash';

export interface WayToMove extends MoveFee {
  way: MoveWay;
}

const MOBILE = new Set<FeeProvider>(['mtn_momo', 'orange_money']);

/** A legacy band ({ fee, kind }) or a rate band, as percent and fixed. */
function asRate(band: FeeBand | RateBand): RateBand {
  if ('kind' in band && 'fee' in band) return band.kind === 'percent' ? { min: band.min, max: band.max, percent: band.fee } : { min: band.min, max: band.max, fixed: band.fee };
  return band as RateBand;
}

/** The wallet's rates: its own, else its old schedule, else free for cash, else none. */
export function ratesOf(wallet: FeeWallet | null | undefined): FeeRates | null {
  if (!wallet) return null;
  if (wallet.feeRates) return wallet.feeRates;
  if (wallet.type === 'Cash') return cameroonRates('cash');
  const schedule = wallet.feeSchedule;
  if (schedule?.bands?.length) {
    const applies = schedule.appliesTo?.length ? schedule.appliesTo : DEFAULT_FEE_APPLIES_TO;
    const bands = schedule.bands.map(asRate);
    return {
      provider: 'other',
      source: 'user',
      ...(applies.includes('withdrawal') ? { withdrawal: bands } : {}),
      ...(applies.includes('transfer') ? { sameProvider: bands } : {}),
      ...(applies.includes('payment') ? { payment: bands } : {}),
    };
  }
  return null;
}

function providerOf(wallet: FeeWallet | null | undefined): FeeProvider {
  return ratesOf(wallet)?.provider ?? (wallet?.type === 'Cash' ? 'cash' : 'other');
}

/** Appendix A2: which rate list a move uses. Two banks are the same provider only when bankName matches. */
export function moveKind(from: FeeWallet | null | undefined, to: FeeWallet | null | undefined, type: 'move' | 'payment' = 'move'): MoveKind {
  if (type === 'payment') return 'payment';
  const a = providerOf(from);
  const b = providerOf(to);
  if (b === 'cash') return 'withdrawal';
  if (a === 'cash') return 'deposit';
  if (a === 'bank' && b === 'bank') {
    const an = ratesOf(from)?.bankName?.trim().toLowerCase();
    const bn = ratesOf(to)?.bankName?.trim().toLowerCase();
    return an && bn && an === bn ? 'sameProvider' : 'otherProvider';
  }
  if (a === b && a !== 'other') return 'sameProvider';
  if (MOBILE.has(a) && b === 'bank') return 'toBank';
  if (a === 'bank' && MOBILE.has(b)) return 'toMobile';
  return 'otherProvider';
}

/** The charge on one operation, rounded to the franc; null when no list or no band covers it. */
export function bandCharge(bands: RateBand[] | undefined | null, amount: number): number | null {
  if (!bands) return null;
  if (bands.length === 0) return 0;
  const band = bands.find((b) => amount >= b.min && (b.max === null || amount < b.max));
  if (!band) return null;
  return Math.max(0, Math.round((amount * (band.percent ?? 0)) / 100 + (band.fixed ?? 0)));
}

/**
 * One kind of move charged by one wallet: split into the fewest equal
 * operations within the per-operation limit (and the per-day one), each
 * charged; spread over the fewest days that keep each day within its limit.
 */
export function chargeFor(rates: FeeRates | null, kind: MoveKind, amount: number): MoveFee {
  if (!(amount > 0)) return { fee: 0, operations: 0, days: 0, known: true };
  const limits = rates?.limits ?? null;
  const isWithdrawal = kind === 'withdrawal';
  const isTransfer = kind === 'sameProvider' || kind === 'otherProvider' || kind === 'toBank' || kind === 'toMobile';
  const perOp = (isWithdrawal ? limits?.withdrawalPerOp : isTransfer ? limits?.transferPerOp : undefined) ?? Infinity;
  const perDay = (isWithdrawal ? limits?.withdrawalPerDay : isTransfer ? limits?.transferPerDay : undefined) ?? Infinity;
  const cap = Math.min(perOp, perDay);
  const operations = Number.isFinite(cap) ? Math.max(1, Math.ceil(amount / cap)) : 1;
  const each = amount / operations;
  const charge = bandCharge(rates?.[kind], each);
  const perDayOps = Number.isFinite(perDay) ? Math.max(1, Math.floor(perDay / each)) : operations;
  const days = Math.ceil(operations / perDayOps);
  return charge === null ? { fee: 0, operations, days, known: false } : { fee: charge * operations, operations, days, known: true };
}

function directFee(from: FeeWallet | null | undefined, to: FeeWallet | null | undefined, amount: number, type: 'move' | 'payment'): MoveFee {
  const kind = moveKind(from, to, type);
  // A deposit from cash is charged by the wallet it goes into.
  return chargeFor(ratesOf(kind === 'deposit' ? to : from), kind, amount);
}

/**
 * Appendix A4: Direct and Through cash with their total charges, the
 * cheapest known first; a way whose fee is not known comes last and is never
 * chosen over a known one; ties go to Direct. `prefer` is the pair's setting.
 */
export function waysToMove(from: FeeWallet | null | undefined, to: FeeWallet | null | undefined, amount: number, prefer: 'cheapest' | MoveWay = 'cheapest'): { ways: WayToMove[]; chosen: WayToMove | null } {
  const direct: WayToMove = { way: 'direct', ...directFee(from, to, amount, 'move') };
  const ways: WayToMove[] = [direct];
  const cashEnd = providerOf(from) === 'cash' || providerOf(to) === 'cash';
  if (!cashEnd) {
    const out = chargeFor(ratesOf(from), 'withdrawal', amount);
    const inn = chargeFor(ratesOf(to), 'deposit', amount);
    ways.push({ way: 'cash', fee: out.fee + inn.fee, operations: out.operations + inn.operations, days: Math.max(out.days, inn.days), known: out.known && inn.known });
  }
  ways.sort((a, b) => Number(b.known) - Number(a.known) || (a.known && b.known ? a.fee - b.fee : 0) || (a.way === 'direct' ? -1 : 1));
  const preferred = prefer === 'cheapest' ? null : ways.find((w) => w.way === prefer) ?? null;
  const chosen = preferred ?? (ways[0]?.known ? ways[0] : null);
  return { ways, chosen };
}
