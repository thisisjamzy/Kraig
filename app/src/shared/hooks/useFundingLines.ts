'use client';

// The income lines items can be paid from, for one month (brief "income
// links", 7 Dec 2026): grouped by income basket, each with its kind tag
// (Earned, Other income, Debt financing), expected amount and wallet, and
// what is still not planned on it. Also the month's funding view
// (funding.ts) the pickers, panels and Budget read.

import { useMemo } from 'react';
import { query, where } from 'firebase/firestore';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { debtsRef } from '@/src/shared/firestore/refs';
import { debtFundingKey, fundingView } from '@/src/shared/budget/funding';
import type { FirestoreDebt, IncomeSubtype } from '@/src/shared/firestore/types';

export const INCOME_KIND: Record<IncomeSubtype, string> = { earned: 'Earned', other: 'Other income', debt_financing: 'Debt financing' };

export const NOT_DECIDED = 'Not linked';

export interface FundingLineOption {
  lineId: string;
  bucketId: string;
  bucketName: string;
  name: string;
  kind: string;
  subtype: IncomeSubtype;
  /** Expected this month. */
  amount: number;
  accountId: string | null;
  /** Planned from it this month. */
  assigned: number;
  /** expected - assigned (negative: over-planned). */
  free: number;
  due: Date | null;
  /** Active this month (has a line in the month). */
  active: boolean;
}

export function useFundingLines(month: string) {
  const data = useMonthBudget(month);
  const view = useMemo(() => fundingView(data.budget), [data.budget]);
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  // Loans can pay for items too (money planning 3.3): never income, listed
  // under Loans, stored as { debtId }.
  const debts = useFirestoreCollection<FirestoreDebt>(useMemo(() => (uid ? query(debtsRef(uid), where('archivedAt', '==', null)) : null), [uid]));
  const lines = useMemo<FundingLineOption[]>(() => {
    const rows = new Map(view.rows.map((r) => [r.lineId, r]));
    // The month's Income items: basket items and income lines alike
    // (money planning 3.1, shared/budget/incomeLineItems.ts). Loans are
    // never income, so a debt financing line is never offered.
    const active = data.budget.items
      .filter((i) => i.type === 'Income' && !i.archived && i.incomeSubtype !== 'debt_financing')
      .map((line) => {
        const row = rows.get(line.itemId);
        const subtype = (line.incomeSubtype ?? 'earned') as IncomeSubtype;
        return {
          lineId: line.itemId,
          bucketId: line.bucketId,
          bucketName: line.bucketName,
          name: line.name,
          kind: INCOME_KIND[subtype] ?? 'Earned',
          subtype,
          amount: line.planned,
          accountId: line.accountId,
          assigned: row?.assigned ?? 0,
          free: row?.free ?? 0,
          due: line.due,
          active: true,
        };
      });
    const seen = new Set(active.map((l) => l.lineId));
    // Lines with nothing this month, from Income baskets still in use.
    const idle = data.buckets
      .filter((b) => b.type === 'Income' && !b.archived)
      .flatMap((b) =>
        (data.itemsByBucket[b.id] ?? [])
          .filter((item) => !seen.has(item.id) && item.incomeSubtype !== 'debt_financing')
          .map((item) => {
            const subtype = (item.incomeSubtype ?? 'earned') as IncomeSubtype;
            return { lineId: item.id, bucketId: b.id, bucketName: b.name, name: item.name, kind: INCOME_KIND[subtype] ?? 'Earned', subtype, amount: 0, accountId: item.accountId ?? null, assigned: 0, free: 0, due: null, active: false };
          })
      );
    // Income lines with nothing this month (the Income baskets can be archived).
    for (const l of data.incomeLines ?? []) {
      if (l.archived || seen.has(l.id) || idle.some((x) => x.lineId === l.id)) continue;
      const subtype: IncomeSubtype = l.kind === 'other' ? 'other' : 'earned';
      idle.push({ lineId: l.id, bucketId: l.legacyBucketId ?? 'income-lines', bucketName: 'Income', name: l.name, kind: INCOME_KIND[subtype], subtype, amount: 0, accountId: l.walletId ?? null, assigned: 0, free: 0, due: null, active: false });
    }
    const loans = debts.data
      .filter((d) => (d.direction ?? 'owe') === 'owe' && (d.status === 'active' || d.status === 'planned'))
      .map((d) => {
        const lineId = debtFundingKey(d.id);
        const assigned = rows.get(lineId)?.assigned ?? 0;
        return { lineId, bucketId: 'loans', bucketName: 'Loans', name: d.name, kind: 'Loan', subtype: 'debt_financing' as IncomeSubtype, amount: d.principalAmount, accountId: (d.status === 'planned' ? (d.expectedWalletId ?? d.accountId) : d.accountId) ?? null, assigned, free: d.principalAmount - assigned, due: d.expectedDate?.toDate() ?? null, active: true };
      });
    return [...[...active, ...idle].sort((a, b) => a.bucketName.localeCompare(b.bucketName) || b.amount - a.amount || a.name.localeCompare(b.name)), ...loans];
  }, [data.budget.items, data.buckets, data.itemsByBucket, data.incomeLines, view.rows, debts.data]);
  const money = (n: number) => Math.round(n).toLocaleString('en-US');
  const walletName = (id: string | null) => (id ? (data.accounts.find((a) => a.id === id)?.name ?? null) : null);
  /** Lines active this month, grouped by income basket, for a grouped select. */
  const groups = useMemo(() => {
    const byBasket = new Map<string, { label: string; options: { value: string; label: string }[] }>();
    for (const l of lines) {
      if (!l.active) continue;
      const g = byBasket.get(l.bucketId) ?? { label: l.bucketName, options: [] };
      const wallet = walletName(l.accountId);
      const rest = l.free > 0.5 ? `${money(l.free)} not yet planned` : l.free < -0.5 ? `${money(-l.free)} over-planned` : 'fully planned';
      g.options.push({ value: l.lineId, label: `${l.name} · ${l.kind} · ${money(l.amount)}${wallet ? ` into ${wallet}` : ''} · ${rest}` });
      byBasket.set(l.bucketId, g);
    }
    return [...byBasket.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, data.accounts]);
  const itemsById = useMemo(() => new Map(Object.values(data.itemsByBucket).flat().map((i) => [i.id, i])), [data.itemsByBucket]);
  const bucketsById = useMemo(() => new Map(data.buckets.map((b) => [b.id, b])), [data.buckets]);
  return {
    lines,
    activeLines: lines.filter((l) => l.active),
    view,
    itemsById,
    bucketsById,
    walletName,
    /** The month's budget data the figures come from. */
    data,
    groups,
    nameOf: (lineId: string | null | undefined) => (lineId ? (lines.find((l) => l.lineId === lineId)?.name ?? 'An income line') : null),
    loading: data.loading,
  };
}
