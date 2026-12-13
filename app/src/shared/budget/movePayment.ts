// Moving a planned payment to another day (money planning brief, revision
// 4, 5.4: B9 calendar drag, B10 ask, B5 Change date). No new override
// field: Just this one is that month's `monthOverrides[yyyy-MM]` (with
// `dueDate`), This and later ones is the series' due day from that month
// on (`changesFrom[yyyy-MM].dueDay`). Dropping into another month moves
// that occurrence to the other month's budget: the month is skipped
// (`excludedMonths`) and a one-off copy is made in the other month; if
// that month has the item's own payment too, both stay. Pure.

export type MoveScope = 'month' | 'future';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthWord = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
const short = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
const nth = (day: number) => `${day}${day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th'}`;

export interface PaymentToMove {
  name: string;
  /** The month the occurrence belongs to. */
  month: string;
  due: Date;
  recurring: boolean;
  /** This month's planned amount, in the item's currency. */
  amount: number;
}

export type MovePlan =
  | { kind: 'item'; dueDate: Date }
  | { kind: 'month'; month: string; override: { amount: number; dueDate: Date } }
  | { kind: 'future'; month: string; changesFrom: Record<string, unknown> & { dueDay: number }; clearOverride: string }
  | { kind: 'other_month'; skip: string; copyTo: string; dueDate: Date; amount: number; twoPayments: boolean };

/**
 * What a drop (or B5's Change date) writes. `existingChange` is the
 * item's `changesFrom[month]`, kept and given the new day.
 */
export function movePlan(p: PaymentToMove, to: Date, scope: MoveScope, existingChange: Record<string, unknown> = {}): MovePlan {
  const target = monthKey(to);
  if (target !== p.month) return { kind: 'other_month', skip: p.month, copyTo: target, dueDate: to, amount: p.amount, twoPayments: p.recurring };
  if (!p.recurring) return { kind: 'item', dueDate: to };
  if (scope === 'month') return { kind: 'month', month: p.month, override: { amount: p.amount, dueDate: to } };
  return { kind: 'future', month: p.month, changesFrom: { ...existingChange, dueDay: to.getDate() }, clearOverride: p.month };
}

/** B10's words. */
export function moveSheet(p: PaymentToMove, to: Date) {
  const target = monthKey(to);
  const other = target !== p.month;
  const when = `${DAYS[to.getDay()]} ${short(to)}`;
  return {
    title: `Move ${p.name} to ${short(to)}?`,
    lead: p.recurring ? `${p.name} repeats every month on the ${nth(p.due.getDate())}.` : `${p.name} is due ${short(p.due)}.`,
    /** Only a repeating payment in the same month has a choice. */
    choices: p.recurring && !other,
    one: { title: 'Just this one', text: `Only ${monthWord(p.month)} moves to ${when}.` },
    later: { title: 'This and later ones', text: `From ${monthWord(p.month)} on, it is due on the ${nth(to.getDate())}.` },
    note: other
      ? `It moves from ${monthWord(p.month)}'s budget to ${monthWord(target)}'s.${p.recurring ? ` ${monthWord(target)} will then have two ${p.name} payments.` : ''}`
      : `It stays in ${monthWord(p.month)}'s budget. Dragging into another month moves it to that month's budget, and Dreda says so here first.`,
  };
}
