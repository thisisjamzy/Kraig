// Whose money paid for what (brief "income links", 7 Dec 2026, Part 6).
// One calculation, per income line for a month: what was expected and
// received, its planned uses with what was spent on each from it, the
// unplanned spending and transfers that drew on it, what is left, and the
// deviations in words. Pure; tested in test/incomeLinks.test.ts.
//
// This sits on top of the planned or unplanned split (spendSplit) and
// Accountability, which stay as they are: an over_plan or no_budget spend
// keeps its classification and here also has a line.
//
// Attribution of a spend to a line:
//   - its own fundingLineId when the field is set (null: "Not from a
//     planned income");
//   - when the field was never written (recorded before income tracking)
//     and it pays a linked item: the item's link for the month, filling
//     each share in turn;
//   - otherwise none. Nothing is raised for those.
// No deviation is raised for a line with nothing linked to it this month,
// so a month before the feature (nothing linked yet) raises none.

import { isDebtKey } from '@/src/shared/budget/funding';

export interface LedgerLine {
  lineId: string;
  name: string;
  expected: number;
  expectedDate: Date | null;
  expectedWallet: string | null;
}

export interface LedgerItem {
  itemId: string;
  bucketId: string;
  name: string;
  /** This month's plan, display currency. */
  planned: number;
  /** Its links this month (funding.ts's fundingFor, amounts filled). */
  funding: { lineId: string; amount: number }[];
  due: Date | null;
  /** The wallet it is paid from. */
  walletId?: string | null;
}

export interface LedgerTransaction {
  id: string;
  date: Date;
  /** Display currency, positive. */
  amount: number;
  kind: 'income' | 'spend' | 'transfer_out';
  accountId: string;
  toAccountId?: string | null;
  /** Income: the line it was received against. Spend: the item it paid. */
  itemId?: string | null;
  /** Absent (undefined): recorded before income tracking. null: not from a planned income. */
  fundingLineId?: string | null;
  fundingSource?: 'item' | 'suggested' | 'user' | null;
  description?: string;
}

export interface LedgerWallet {
  id: string;
  name: string;
}

export type DeviationKind =
  | 'income_amount'
  | 'income_date'
  | 'income_wallet'
  | 'income_missing'
  | 'other_income'
  | 'linked_amount'
  | 'unplanned_spend'
  | 'unplanned_transfer'
  | 'left_over'
  | 'short';

export interface Deviation {
  kind: DeviationKind;
  lineId: string;
  text: string;
  itemIds: string[];
  transactionIds: string[];
  amount: number;
  /** For newest first. */
  at: Date;
}

export interface LedgerEntry {
  lineId: string;
  name: string;
  expected: number;
  received: number;
  receivedAt: Date | null;
  receivedWallet: string | null;
  plannedUses: { itemId: string; name: string; planned: number; spent: number }[];
  unplannedUses: { transactionId: string; amount: number; source: 'item' | 'suggested' | 'user' | null; description: string }[];
  /** Unplanned transfers counted against it. */
  movedOut: number;
  /** Received less everything spent from it. */
  left: number;
  deviations: Deviation[];
  /** Something is linked to it this month (deviations only then). */
  tracked: boolean;
}

export interface IncomeLedger {
  lines: LedgerEntry[];
  /** Per wallet: spending marked "Not from a planned income", and older spending with no link. */
  notFromIncome: { walletId: string; amount: number; beforeTracking: number; transactionIds: string[] }[];
  /** Every deviation, newest first. */
  deviations: Deviation[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const dayMs = 86_400_000;
const shortDay = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function incomeLedger(
  month: string,
  lines: LedgerLine[],
  items: LedgerItem[],
  transactions: LedgerTransaction[],
  wallets: LedgerWallet[],
  opts: { today?: Date; fmt?: (n: number) => string } = {}
): IncomeLedger {
  const today = opts.today ?? new Date();
  const fmt = opts.fmt ?? ((n: number) => Math.round(n).toLocaleString('en-US'));
  const walletName = (id: string | null | undefined) => wallets.find((w) => w.id === id)?.name ?? 'another wallet';
  const [y, m] = month.split('-').map(Number);
  const monthOver = startOf(today) > new Date(y, m, 0);
  const inMonth = transactions.filter((t) => t.date.getFullYear() === y && t.date.getMonth() + 1 === m);
  // A loan's share of an item is not income (money planning brief 3.3): the ledger skips it.
  const itemById = new Map(items.map((i) => [i.itemId, { ...i, funding: i.funding.filter((f) => !isDebtKey(f.lineId)) }]));
  const lineIds = new Set(lines.map((l) => l.lineId));

  const entries = new Map<string, LedgerEntry>();
  for (const l of lines) {
    const uses = items
      .flatMap((i) => i.funding.filter((f) => f.lineId === l.lineId).map((f) => ({ itemId: i.itemId, name: i.name, planned: r2(f.amount), spent: 0 })));
    entries.set(l.lineId, {
      lineId: l.lineId,
      name: l.name,
      expected: r2(l.expected),
      received: 0,
      receivedAt: null,
      receivedWallet: null,
      plannedUses: uses,
      unplannedUses: [],
      movedOut: 0,
      left: 0,
      deviations: [],
      tracked: uses.length > 0,
    });
  }

  // Income received against each line, and into which wallet (the biggest receipt's).
  const biggest = new Map<string, number>();
  for (const t of inMonth) {
    if (t.kind !== 'income' || !t.itemId) continue;
    const e = entries.get(t.itemId);
    if (!e) continue;
    e.received = r2(e.received + t.amount);
    if (!e.receivedAt || t.date > e.receivedAt) e.receivedAt = t.date;
    if (t.amount > (biggest.get(e.lineId) ?? 0)) {
      biggest.set(e.lineId, t.amount);
      e.receivedWallet = t.accountId;
    }
  }

  const notFrom = new Map<string, { walletId: string; amount: number; beforeTracking: number; transactionIds: string[] }>();
  const otherIncomeTx: { t: LedgerTransaction; line: string; planned: string[] }[] = [];
  // Relocations: a transfer from a line's wallet to the wallet of an item it pays is not spending.
  const relocation = (t: LedgerTransaction, line: string) => {
    const e = entries.get(line);
    const l = lines.find((x) => x.lineId === line);
    if (!e || !l) return false;
    const from = e.receivedWallet ?? l.expectedWallet;
    return Boolean(from && t.accountId === from && t.toAccountId && items.some((i) => i.walletId === t.toAccountId && i.funding.some((f) => f.lineId === line)));
  };

  for (const t of [...inMonth].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    if (t.kind === 'income') continue;
    const item = t.itemId ? itemById.get(t.itemId) : undefined;
    const explicit = t.fundingLineId !== undefined;
    if (t.kind === 'transfer_out' && !item) {
      if (!explicit || !t.fundingLineId || !lineIds.has(t.fundingLineId)) continue;
      if (relocation(t, t.fundingLineId)) continue;
      const e = entries.get(t.fundingLineId)!;
      e.movedOut = r2(e.movedOut + t.amount);
      e.deviations.push({
        kind: 'unplanned_transfer',
        lineId: e.lineId,
        text: `${fmt(t.amount)} moved from ${walletName(t.accountId)} to ${walletName(t.toAccountId)}, not in any income's plan.`,
        itemIds: [],
        transactionIds: [t.id],
        amount: t.amount,
        at: t.date,
      });
      continue;
    }
    if (explicit && !t.fundingLineId) {
      addNotFrom(notFrom, t, false);
      continue;
    }
    if (!explicit) {
      // Before income tracking: a linked item's payment follows the item's link.
      if (item && item.funding.length) {
        let rest = t.amount;
        item.funding.forEach((f, index) => {
          const use = entries.get(f.lineId)?.plannedUses.find((u) => u.itemId === item.itemId);
          if (!use || rest <= 0.004) return;
          const room = index === item.funding.length - 1 ? rest : Math.max(0, use.planned - use.spent);
          const take = Math.min(rest, room);
          use.spent = r2(use.spent + take);
          rest = r2(rest - take);
        });
        if (rest > 0.004) {
          const use = entries.get(item.funding[0].lineId)?.plannedUses.find((u) => u.itemId === item.itemId);
          if (use) use.spent = r2(use.spent + rest);
        }
      } else addNotFrom(notFrom, t, true);
      continue;
    }
    const line = t.fundingLineId!;
    const e = entries.get(line);
    if (!e) {
      addNotFrom(notFrom, t, false);
      continue;
    }
    const use = item ? e.plannedUses.find((u) => u.itemId === item.itemId) : undefined;
    if (use) {
      use.spent = r2(use.spent + t.amount);
      continue;
    }
    if (item && item.funding.length) otherIncomeTx.push({ t, line, planned: item.funding.map((f) => f.lineId) });
    e.unplannedUses.push({ transactionId: t.id, amount: r2(t.amount), source: t.fundingSource ?? null, description: t.description || item?.name || 'Unplanned spending' });
  }

  // An item paid from another income is not short of its planned one:
  // what it got elsewhere covers its planned uses, in turn.
  const elsewhere = new Map<string, number>();
  for (const { t } of otherIncomeTx) elsewhere.set(t.itemId!, (elsewhere.get(t.itemId!) ?? 0) + t.amount);
  const coveredElsewhere = new Map<string, number>(); // `${lineId}/${itemId}` -> amount
  for (const [itemId, amount] of elsewhere) {
    let rest = amount;
    for (const f of itemById.get(itemId)?.funding ?? []) {
      const use = entries.get(f.lineId)?.plannedUses.find((u) => u.itemId === itemId);
      if (!use || rest <= 0.004) continue;
      const take = Math.min(rest, Math.max(0, use.planned - use.spent));
      coveredElsewhere.set(`${f.lineId}/${itemId}`, take);
      rest -= take;
    }
  }

  for (const e of entries.values()) {
    const owed = (u: LedgerEntry['plannedUses'][number]) => Math.max(0, u.planned - u.spent - (coveredElsewhere.get(`${e.lineId}/${u.itemId}`) ?? 0));
    const spentPlanned = e.plannedUses.reduce((s, u) => s + u.spent, 0);
    const unplanned = e.unplannedUses.reduce((s, u) => s + u.amount, 0);
    e.left = r2(e.received - spentPlanned - unplanned - e.movedOut);
    const l = lines.find((x) => x.lineId === e.lineId)!;
    if (!e.tracked && !e.unplannedUses.length && !e.movedOut) {
      e.deviations = [];
      continue;
    }
    const at = e.receivedAt ?? l.expectedDate ?? today;
    // The income itself.
    if (e.received > 0.004) {
      const diff = r2(e.received - e.expected);
      if (Math.abs(diff) > 0.5 && e.expected > 0)
        e.deviations.push({ kind: 'income_amount', lineId: e.lineId, text: `${e.name} came in at ${fmt(e.received)}, ${fmt(Math.abs(diff))} ${diff < 0 ? 'less' : 'more'} than planned.`, itemIds: [], transactionIds: [], amount: Math.abs(diff), at });
      if (l.expectedDate && e.receivedAt) {
        const days = Math.round((startOf(e.receivedAt).getTime() - startOf(l.expectedDate).getTime()) / dayMs);
        if (days !== 0)
          e.deviations.push({ kind: 'income_date', lineId: e.lineId, text: `${e.name} came in ${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} ${days > 0 ? 'late' : 'early'}.`, itemIds: [], transactionIds: [], amount: 0, at });
      }
      if (l.expectedWallet && e.receivedWallet && l.expectedWallet !== e.receivedWallet)
        e.deviations.push({ kind: 'income_wallet', lineId: e.lineId, text: `${e.name} came into ${walletName(e.receivedWallet)}, not ${walletName(l.expectedWallet)} as planned.`, itemIds: [], transactionIds: [], amount: 0, at });
    } else if (l.expectedDate && startOf(l.expectedDate) < startOf(today) && e.expected > 0) {
      e.deviations.push({ kind: 'income_missing', lineId: e.lineId, text: `${e.name} expected ${shortDay(l.expectedDate)} has not come in.`, itemIds: e.plannedUses.map((u) => u.itemId), transactionIds: [], amount: e.expected, at: l.expectedDate });
    }
    // Planned uses over (or, once the month is over, under) their linked amount.
    for (const u of e.plannedUses) {
      const diff = r2(u.spent - u.planned);
      if (diff > 0.5 || (monthOver && u.spent > 0.004 && diff < -0.5))
        e.deviations.push({ kind: 'linked_amount', lineId: e.lineId, text: `${u.name} took ${fmt(u.spent)} of ${e.name}, ${fmt(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than planned.`, itemIds: [u.itemId], transactionIds: [], amount: Math.abs(diff), at });
    }
    // Where the money for planned uses went: what is still unspent on each, in order.
    const diverted = r2(unplanned + e.movedOut + e.plannedUses.reduce((s, u) => s + Math.max(0, u.spent - u.planned), 0));
    const pending = e.plannedUses.filter((u) => owed(u) > 0.004);
    let pot = Math.max(0, e.received - spentPlanned - unplanned - e.movedOut);
    const short: { use: (typeof pending)[number]; gap: number }[] = [];
    for (const u of pending) {
      const need = r2(owed(u));
      const take = Math.min(need, pot);
      pot = r2(pot - take);
      if (need - take > 0.5) short.push({ use: u, gap: r2(need - take) });
    }
    // Unplanned spending, naming what it took the money from.
    const firstShort = short[short.length - 1]?.use.name;
    for (const u of e.unplannedUses) {
      if (otherIncomeTx.some((o) => o.t.id === u.transactionId)) continue; // Said as "paid from another income".
      const free = (e.received > 0.004 ? e.received : e.expected) - e.plannedUses.reduce((s, p) => s + p.planned, 0);
      const forWhat = free + 0.004 >= u.amount || !firstShort ? `${e.name}'s money` : `${e.name}'s money for ${firstShort}`;
      e.deviations.push({ kind: 'unplanned_spend', lineId: e.lineId, text: `${fmt(u.amount)} on ${lower(u.description)} took ${forWhat}.`, itemIds: firstShort ? short.map((s) => s.use.itemId) : [], transactionIds: [u.transactionId], amount: u.amount, at: inMonth.find((t) => t.id === u.transactionId)?.date ?? at });
    }
    // Short because of the above, only when money went elsewhere (and only by what went elsewhere).
    if (diverted > 0.5 && e.received > 0.004) {
      let blame = diverted;
      for (const s of [...short].reverse()) {
        if (blame <= 0.5) break;
        const amount = r2(Math.min(s.gap, blame));
        blame = r2(blame - amount);
        e.deviations.push({ kind: 'short', lineId: e.lineId, text: `${s.use.name} is short by ${fmt(amount)} because ${e.name}'s money went elsewhere.`, itemIds: [s.use.itemId], transactionIds: e.unplannedUses.map((u) => u.transactionId), amount, at: today });
      }
    }
    // Left over at the month's end.
    const unspent = r2(e.plannedUses.reduce((s, u) => s + owed(u), 0));
    if (monthOver && e.received > 0.004 && unspent > 0.5 && e.left > 0.5) {
      const amount = Math.min(unspent, e.left);
      e.deviations.push({ kind: 'left_over', lineId: e.lineId, text: `${e.name} has ${fmt(amount)} that was planned but not spent.`, itemIds: e.plannedUses.filter((u) => owed(u) > 0.5).map((u) => u.itemId), transactionIds: [], amount, at: new Date(y, m, 0) });
    }
  }

  // Paid from another income than the item's link.
  for (const { t, line, planned } of otherIncomeTx) {
    const e = entries.get(line)!;
    const item = itemById.get(t.itemId!)!;
    const names = planned.map((id) => lines.find((l) => l.lineId === id)?.name ?? 'its planned income');
    e.deviations.push({ kind: 'other_income', lineId: line, text: `${item.name} was paid from ${lowerFirst(e.name)}, not ${names.join(' or ')}.`, itemIds: [item.itemId], transactionIds: [t.id], amount: t.amount, at: t.date });
  }

  const out = [...entries.values()].map((e) => ({ ...e, deviations: e.deviations.sort((a, b) => b.at.getTime() - a.at.getTime()) }));
  return {
    lines: out,
    notFromIncome: [...notFrom.values()].map((n) => ({ ...n, amount: r2(n.amount), beforeTracking: r2(n.beforeTracking) })),
    deviations: out.flatMap((e) => e.deviations).sort((a, b) => b.at.getTime() - a.at.getTime()),
  };
}

function addNotFrom(map: Map<string, { walletId: string; amount: number; beforeTracking: number; transactionIds: string[] }>, t: LedgerTransaction, before: boolean) {
  if (t.kind !== 'spend') return;
  const n = map.get(t.accountId) ?? { walletId: t.accountId, amount: 0, beforeTracking: 0, transactionIds: [] };
  if (before) n.beforeTracking += t.amount;
  else n.amount += t.amount;
  n.transactionIds.push(t.id);
  map.set(t.accountId, n);
}

/** "the loan" for a line named "Loan from SGC" reads oddly; keep names as they are but lower a leading article. */
function lowerFirst(name: string) {
  return /^(The|A|An) /.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
}

function lower(text: string) {
  return text ? text[0].toLowerCase() + text.slice(1) : text;
}

/** Insights' "Income used as planned": shares of what came in. */
export function ledgerShares(e: Pick<LedgerEntry, 'received' | 'plannedUses' | 'unplannedUses' | 'movedOut' | 'left'>): { planned: number; unplanned: number; movedOut: number; left: number; percent: { planned: number; unplanned: number; movedOut: number; left: number } } {
  const planned = r2(e.plannedUses.reduce((s, u) => s + u.spent, 0));
  const unplanned = r2(e.unplannedUses.reduce((s, u) => s + u.amount, 0));
  const left = r2(Math.max(0, e.left));
  const base = e.received > 0 ? e.received : 0;
  const pct = (n: number) => (base > 0 ? Math.round((n / base) * 100) : 0);
  return { planned, unplanned, movedOut: e.movedOut, left, percent: { planned: pct(planned), unplanned: pct(unplanned), movedOut: pct(e.movedOut), left: pct(left) } };
}
