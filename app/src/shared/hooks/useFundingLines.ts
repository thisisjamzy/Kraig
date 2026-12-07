'use client';

// The income lines items can be paid from, for one month (brief "income
// links", 7 Dec 2026): grouped by income basket, each with its kind tag
// (Earned, Other income, Debt financing), expected amount and wallet, and
// what is still not planned on it. Also the month's funding view
// (funding.ts) the pickers, panels and Budget read.

import { useMemo } from 'react';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { fundingView } from '@/src/shared/budget/funding';
import type { IncomeSubtype } from '@/src/shared/firestore/types';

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
  const lines = useMemo<FundingLineOption[]>(() => {
    const planned = new Map(data.budget.items.filter((i) => i.type === 'Income').map((i) => [i.itemId, i]));
    const rows = new Map(view.rows.map((r) => [r.lineId, r]));
    return data.buckets
      .filter((b) => b.type === 'Income' && !b.archived)
      .flatMap((b) =>
        (data.itemsByBucket[b.id] ?? []).map((item) => {
          const line = planned.get(item.id);
          const row = rows.get(item.id);
          const subtype = (line?.incomeSubtype ?? item.incomeSubtype ?? 'earned') as IncomeSubtype;
          return {
            lineId: item.id,
            bucketId: b.id,
            bucketName: b.name,
            name: item.name,
            kind: INCOME_KIND[subtype] ?? 'Earned',
            subtype,
            amount: line?.planned ?? 0,
            accountId: line?.accountId ?? item.accountId ?? null,
            assigned: row?.assigned ?? 0,
            free: row?.free ?? 0,
            due: line?.due ?? null,
            active: Boolean(line),
          };
        })
      )
      .sort((a, b) => a.bucketName.localeCompare(b.bucketName) || b.amount - a.amount || a.name.localeCompare(b.name));
  }, [data.budget.items, data.buckets, data.itemsByBucket, view.rows]);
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
