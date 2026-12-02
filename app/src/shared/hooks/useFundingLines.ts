'use client';

// The planned income lines a basket or item can be funded by (brief
// "funding and planned debt", Part 1): grouped by income basket, each with
// its kind (Earned, Other income, Debt financing) and what it brings in
// that month, for the "Funded by" pickers. "Not decided yet" is the empty
// value.

import { useMemo } from 'react';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { fundingView } from '@/src/shared/budget/funding';
import type { IncomeSubtype } from '@/src/shared/firestore/types';

// The brief's words: "Other income", not "Other".
const KIND: Record<IncomeSubtype, string> = { earned: 'Earned', other: 'Other income', debt_financing: 'Debt financing' };

export const NOT_DECIDED = 'Not decided yet';

export interface FundingLineOption {
  lineId: string;
  bucketId: string;
  bucketName: string;
  name: string;
  kind: string;
  amount: number;
}

export function useFundingLines(month: string) {
  const data = useMonthBudget(month);
  const lines = useMemo<FundingLineOption[]>(() => {
    // Every income line, planned this month or not, so a choice made for
    // another month still shows; this month's amount when it has one.
    const planned = new Map(data.budget.items.filter((i) => i.type === 'Income').map((i) => [i.itemId, i]));
    return data.buckets
      .filter((b) => b.type === 'Income' && !b.archived)
      .flatMap((b) =>
        (data.itemsByBucket[b.id] ?? []).map((item) => {
          const line = planned.get(item.id);
          return {
            lineId: item.id,
            bucketId: b.id,
            bucketName: b.name,
            name: item.name,
            kind: KIND[line?.incomeSubtype ?? item.incomeSubtype ?? 'earned'] ?? 'Earned',
            amount: line?.planned ?? 0,
          };
        })
      )
      .sort((a, b) => a.bucketName.localeCompare(b.bucketName) || b.amount - a.amount || a.name.localeCompare(b.name));
  }, [data.budget.items, data.buckets, data.itemsByBucket]);
  const money = (n: number) => Math.round(n).toLocaleString('en-US');
  const groups = useMemo(() => {
    const byBasket = new Map<string, { label: string; options: { value: string; label: string }[] }>();
    for (const l of lines) {
      const g = byBasket.get(l.bucketId) ?? { label: l.bucketName, options: [] };
      g.options.push({ value: l.lineId, label: `${l.name} · ${l.kind} · ${l.amount > 0 ? money(l.amount) : 'nothing this month'}` });
      byBasket.set(l.bucketId, g);
    }
    return [...byBasket.values()];
  }, [lines]);
  // The month's funding (funding.ts): per line, expected against assigned.
  const itemsById = useMemo(() => new Map(Object.values(data.itemsByBucket).flat().map((i) => [i.id, i])), [data.itemsByBucket]);
  const bucketsById = useMemo(() => new Map(data.buckets.map((b) => [b.id, b])), [data.buckets]);
  const view = useMemo(() => fundingView(data.budget, itemsById, bucketsById), [data.budget, itemsById, bucketsById]);
  return {
    lines,
    view,
    itemsById,
    bucketsById,
    /** The month's budget data the figures come from. */
    data,
    /** For a grouped select; the placeholder is NOT_DECIDED. */
    groups,
    nameOf: (lineId: string | null | undefined) => (lineId ? (lines.find((l) => l.lineId === lineId)?.name ?? 'An income line') : null),
    loading: data.loading,
  };
}
