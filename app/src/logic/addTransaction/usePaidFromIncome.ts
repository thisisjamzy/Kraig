'use client';

// "Paid from income" on Add and Edit transaction (brief "income links", 7
// Dec 2026, 4.2): prefilled, always changeable.
//   - A planned payment (an item chosen, within its plan for the month of
//     the date): the item's link (funding.ts's fundingFor); a split item's
//     line with the most of its linked amount still unspent. 'item'.
//   - Unplanned spending (no item, or over the item's plan): suggestFunding,
//     with a "Suggested" tag and what it takes from. 'suggested'.
//   - Changing it: 'user'. "Not from a planned income" is always offered.
//   - Edit (owner, 21 Dec 2026): the money is already spent, so any income
//     can be chosen; one that cannot cover it says so but never blocks Save.

import { useMemo, useState } from 'react';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import { useIncomeLedger } from '@/src/shared/hooks/useIncomeLedger';
import { lineForPayment, suggestFunding, takesFromText, type SuggestLine } from '@/src/viewmodels/plans/suggestFunding';
import { formatAmountValue } from '@/src/widgets/Database/format';
import type { FundingSource } from '@/src/shared/firestore/types';
import type { IncomeChoice } from '@/src/widgets/Funding/IncomePicker';

export const NOT_FROM_INCOME = '__none';

export function usePaidFromIncome(input: {
  /** Off for income (it keeps its own link to its line). */
  enabled: boolean;
  month: string;
  date: Date;
  accountId: string | null;
  itemId: string | null;
  amount: number;
  /** Edit: what the transaction has now (undefined: before income tracking). */
  initial?: { lineId: string | null; source: FundingSource | null } | null;
  /** Edit: leave this transaction out of what is already spent. */
  transactionId?: string | null;
}) {
  const f = useFundingLines(input.month);
  const { ledger } = useIncomeLedger(input.enabled ? input.month : null);
  const [userPick, setUserPick] = useState<string | null>(() => (input.initial && input.initial.source === 'user' ? (input.initial.lineId ?? NOT_FROM_INCOME) : null));
  const fmt = (n: number) => formatAmountValue(n);

  const dateKey = input.date.getTime();
  // What each line still has unplanned this month: expected, less what is
  // planned from it, less unplanned spending and transfers already on it
  // (this transaction left out).
  const unplannedLeft = (lineId: string) => {
    const row = f.view.rows.find((r) => r.lineId === lineId);
    if (!row) return 0;
    const l = ledger.lines.find((x) => x.lineId === lineId);
    const taken = l ? l.unplannedUses.filter((u) => u.transactionId !== input.transactionId).reduce((sum, u) => sum + u.amount, 0) + l.movedOut : 0;
    return Math.max(0, row.expected - row.assigned - taken);
  };
  // A planned payment can also use what its item still has planned on that line.
  const itemShareLeft = (lineId: string) => {
    const entry = input.itemId ? f.data.budget.items.find((i) => i.itemId === input.itemId) : undefined;
    const share = entry?.funding.find((x) => x.lineId === lineId)?.amount ?? 0;
    const spent = ledger.lines.find((x) => x.lineId === lineId)?.plannedUses.find((u) => u.itemId === input.itemId)?.spent ?? 0;
    return Math.max(0, share - spent);
  };
  const auto = useMemo((): { lineId: string | null; source: FundingSource; note: string | null } | null => {
    if (!input.enabled) return null;
    const entry = input.itemId ? f.data.budget.items.find((i) => i.itemId === input.itemId) : undefined;
    const ledgerLine = (id: string) => ledger.lines.find((l) => l.lineId === id);
    const spentOnItem = (lineId: string) => ledgerLine(lineId)?.plannedUses.find((u) => u.itemId === input.itemId)?.spent ?? 0;
    const left = entry ? entry.available - entry.actual : 0;
    // A planned payment: the item's link, while within its plan.
    if (entry && entry.funding.length && input.amount <= left + 0.5) {
      const spent = new Map(entry.funding.map((s) => [s.lineId, spentOnItem(s.lineId)]));
      const lineId = lineForPayment(entry.funding, spent);
      return lineId ? { lineId, source: 'item', note: `From ${f.nameOf(lineId)}'s plan for ${entry.name}.` } : null;
    }
    // Unplanned: what came into this wallet.
    const lines: SuggestLine[] = f.data.budget.items
      .filter((i) => i.type === 'Income')
      .map((i) => ({
        lineId: i.itemId,
        name: i.name,
        planned: f.view.rows.find((r) => r.lineId === i.itemId)?.assigned ?? 0,
        receipts: i.transactionIds
          .filter((id) => id !== input.transactionId)
          .map((id) => f.data.transactionsById.get(id))
          .filter((t): t is NonNullable<typeof t> => Boolean(t))
          .map((t) => ({ walletId: t.accountId, amount: t.amount, date: t.date.toDate() })),
      }));
    const spent = new Map(ledger.lines.map((l) => [l.lineId, l.unplannedUses.filter((u) => u.transactionId !== input.transactionId).reduce((s, u) => s + u.amount, 0) + l.movedOut]));
    const s = suggestFunding(input.accountId, input.date, lines, spent);
    // Never suggest an income that has less left unplanned than this spend.
    if (!s || unplannedLeft(s.lineId) + 0.5 < input.amount) return { lineId: null, source: 'suggested', note: null };
    const l = ledgerLine(s.lineId);
    const free = l ? Math.max(0, l.received - l.plannedUses.reduce((sum, u) => sum + u.planned, 0) - (spent.get(s.lineId) ?? 0)) : 0;
    const uses = (l?.plannedUses ?? []).map((u) => ({ name: u.name, unspent: Math.max(0, u.planned - u.spent) }));
    return { lineId: s.lineId, source: 'suggested', note: input.amount > 0 ? takesFromText(input.amount, f.nameOf(s.lineId) ?? 'This income', free, uses, fmt) : null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input.enabled, input.itemId, input.amount, input.accountId, dateKey, input.transactionId, f.data.budget, f.view, ledger]);

  // An edit of a transaction recorded with a link keeps it until something is changed.
  const keepInitial = input.initial && input.initial.source && input.initial.source !== 'user' && userPick === null ? input.initial : null;
  const chosen = userPick ?? (keepInitial ? (keepInitial.lineId ?? NOT_FROM_INCOME) : (auto?.lineId ?? ''));
  const source: FundingSource | null = userPick !== null ? 'user' : keepInitial ? keepInitial.source : (auto?.source ?? null);

  // The picker: each income active this month by name with what it can
  // still cover; one that cannot cover this amount is shown but not choosable.
  const editing = Boolean(input.transactionId);
  const choices: IncomeChoice[] = [
    ...f.activeLines
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((l) => {
        const left = unplannedLeft(l.lineId) + itemShareLeft(l.lineId);
        return { value: l.lineId, name: l.name, left, disabledWhy: !editing && input.amount > left + 0.5 ? (left > 0.5 ? `Only ${fmt(left)} left unplanned` : 'Nothing left unplanned') : null };
      }),
    { value: NOT_FROM_INCOME, name: 'Not from a planned income' },
  ];
  // A link the transaction already had when the edit opened is left as it is.
  const chosenTooBig = !keepInitial && Boolean(chosen && chosen !== NOT_FROM_INCOME && choices.find((c) => c.value === chosen)?.disabledWhy);
  // Edit: a chosen income that cannot cover it, said, not blocked.
  const chosenLeft = chosen && chosen !== NOT_FROM_INCOME ? choices.find((c) => c.value === chosen)?.left : undefined;
  const overNote = editing && userPick !== null && chosenLeft !== undefined && input.amount > chosenLeft + 0.5 ? `${f.nameOf(chosen)} had ${fmt(chosenLeft)} left unplanned, so this takes it ${fmt(input.amount - chosenLeft)} over plan.` : null;

  return {
    enabled: input.enabled,
    value: chosen,
    setValue: (next: string) => setUserPick(next),
    /** The fields to save, or undefined (income, or nothing chosen yet). */
    fields: !input.enabled || !source ? undefined : { fundingLineId: chosen && chosen !== NOT_FROM_INCOME ? chosen : null, fundingSource: chosen ? source : ('user' as FundingSource) },
    suggested: userPick === null && !keepInitial && auto?.source === 'suggested' && Boolean(auto.lineId),
    note: overNote ?? (userPick === null && !keepInitial ? (auto?.note ?? null) : null),
    choices,
    display: chosen === NOT_FROM_INCOME ? 'Not from a planned income' : chosen ? `${f.nameOf(chosen)}${userPick === null && !keepInitial && auto?.source === 'suggested' ? ' · Suggested' : ''}` : null,
    /** The chosen income has less left unplanned than this amount. */
    problem: chosenTooBig ? `${f.nameOf(chosen)} has only ${fmt(choices.find((c) => c.value === chosen)?.left ?? 0)} left unplanned. Choose another income or Not from a planned income.` : null,
    loading: f.loading,
  };
}
