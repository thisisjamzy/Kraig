'use client';

// The month's income ledger (viewmodels/plans/incomeLedger.ts), live: per
// income line, planned against actual and its deviations. Shared by the
// income line panel, Budget's Needs your attention, the month review and
// Insights, so all of them agree.

import { useMemo } from 'react';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { toDisplay } from '@/src/shared/firestore/currency';
import { incomeLedger } from '@/src/viewmodels/plans/incomeLedger';
import { ledgerInputs } from '@/src/viewmodels/plans/ledgerInputs';
import { formatAmountValue } from '@/src/widgets/Database/format';

export function useIncomeLedger(month: string | null) {
  const data = useMonthBudget(month);
  const ledger = useMemo(() => {
    if (!month) return { lines: [], notFromIncome: [], deviations: [] };
    const currencyOf = new Map(data.accounts.map((a) => [a.id, a.currency]));
    const inputs = ledgerInputs(data.budget, [...data.transactionsById.values()], [...data.transfersById.values()], (amount, accountId) => toDisplay(data.ctx, amount, currencyOf.get(accountId) ?? data.ctx.base));
    return incomeLedger(month, inputs.lines, inputs.items, inputs.transactions, data.accounts.map((a) => ({ id: a.id, name: a.name })), { fmt: (n) => formatAmountValue(n) });
  }, [month, data.budget, data.transactionsById, data.transfersById, data.accounts, data.ctx]);
  return { ledger, data, loading: data.loading };
}
