'use client';

// A loan that was planned, after it came in: what it was planned to pay for
// against what has been paid (src/viewmodels/loanUse.ts). Read from the
// month the loan was planned for, where its items carry its funding link.
// Null for a debt that was never planned, or is still planned.

import { useMemo } from 'react';
import { debtLineKey } from '@/src/shared/budget/funding';
import { toDisplay } from '@/src/shared/firestore/currency';
import { useCurrencyContext } from '@/src/shared/firestore/queries';
import type { FirestoreDebt } from '@/src/shared/firestore/types';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { loanUse } from '@/src/viewmodels/loanUse';
import { formatMoney } from '@/src/widgets/Money/Money';

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function useLoanUse(debt: FirestoreDebt | null | undefined) {
  const { ctx } = useCurrencyContext();
  const cameIn = debt?.outcome && debt.status !== 'planned' && debt.status !== 'not_happened' ? debt.outcome : null;
  const plannedFor = debt?.expectedDate?.toDate() ?? cameIn?.receivedAt?.toDate() ?? null;
  const month = cameIn && plannedFor ? monthOf(plannedFor) : null;
  const budget = useMonthBudget(month);
  return useMemo(() => {
    if (!debt || !cameIn || !budget.budget || budget.loading) return null;
    const key = debtLineKey(debt);
    const items = budget.budget.items
      .filter((i) => i.type !== 'Income' && i.funding.some((f) => f.lineId === key))
      .map((i) => ({
        bucketId: i.bucketId,
        bucketName: i.bucketName,
        itemId: i.itemId,
        name: i.name,
        planned: i.planned,
        actual: i.actual,
        share: i.funding.filter((f) => f.lineId === key).reduce((s, f) => s + f.amount, 0),
      }));
    if (items.length === 0) return null;
    const received = toDisplay(ctx, cameIn.receivedAmount, debt.currency || ctx.base);
    return loanUse({ received, items }, formatMoney);
  }, [debt, cameIn, budget.budget, budget.loading, ctx]);
}
