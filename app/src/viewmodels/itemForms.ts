// B16 New item and B17 New basket (money planning brief, revision 4, 5.4):
// the lines under Paid for by and Funded by, and the dates they save. Pure.

const nth = (day: number) => `${day}${day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th'}`;

export interface FundingChoice {
  lineId: string;
  name: string;
  /** The wallet it lands in. */
  walletId: string | null;
  /** Expected this month less what is already planned on it. */
  free: number;
  loan: boolean;
}

/** B16: "Shop sales lands in MTN MoMo, so Dreda adds 30,000 to Money to move each month." */
export function paidForLine(source: FundingChoice | null, paidFrom: string | null, amount: number, repeats: boolean, walletName: (id: string) => string, fmt: (n: number) => string): string | null {
  if (!source) return 'Not linked yet. Pick the income that pays for it, so Dreda can tell when it is ready.';
  if (!source.walletId || !paidFrom) return null;
  if (source.walletId === paidFrom) return `${source.name} lands in ${walletName(paidFrom)}, so nothing needs moving.`;
  const amt = amount > 0 ? `${fmt(amount)} ` : '';
  return `${source.name} lands in ${walletName(source.walletId)}, so Dreda adds ${amt}to Money to move${repeats ? ' each month' : ''}.`;
}

/** B17's line under one source: "From the 80,000 not planned. Lands in SGC, so Dreda adds a move to UBA." */
export function fundedByLine(source: FundingChoice, keptIn: string | null, walletName: (id: string) => string, fmt: (n: number) => string): string {
  const free = source.free > 0.5 ? `From the ${fmt(source.free)} not planned.` : source.free < -0.5 ? `Already ${fmt(-source.free)} over-planned.` : 'Fully planned already.';
  const head = source.loan ? `Part of a loan. ${free}` : free;
  if (!source.walletId) return `${head} It has no wallet yet.`;
  if (keptIn && source.walletId !== keptIn) return `${head} Lands in ${walletName(source.walletId)}, so Dreda adds a move to ${walletName(keptIn)}.`;
  return `${head} Lands in ${walletName(source.walletId)}.`;
}

/** B17: an allowance paid out weekly. */
export function weeklyLine(amount: number, fmt: (n: number) => string): string | null {
  return amount > 0 ? `Paid out as ${fmt(Math.round(amount / 4))} a week` : null;
}

/** The date a monthly payment on `day` is first due from `today` (this month if still to come). */
export function firstDue(day: number, today: Date): Date {
  const last = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
  const y = today.getFullYear();
  const m = today.getMonth();
  const here = new Date(y, m, Math.min(day, last(y, m)));
  if (here >= new Date(y, m, today.getDate())) return here;
  return new Date(y, m + 1, Math.min(day, last(y, m + 1)));
}

export function whenText(repeats: boolean, day: number, date: Date | null): string {
  if (repeats) return `Every month on the ${nth(day)}`;
  return date ? `Once, on ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Pick a date';
}
