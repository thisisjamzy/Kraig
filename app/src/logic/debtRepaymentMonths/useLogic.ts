'use client';

// Repayments by month (src/viewmodels/debtRepaymentMonths.ts), shared by the
// phone and web pages. The month is the page's ?month= (this month when
// absent); stepping replaces it so Back leaves the page.

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useLogic as useDebts } from '@/src/logic/debtsList/useLogic';
import { repaymentMonth } from '@/src/viewmodels/debtRepaymentMonths';

export function useLogic(month: string) {
  const router = useRouter();
  const debts = useDebts();
  const view = useMemo(() => repaymentMonth(debts.figures, debts.recordedRepayments, month, debts.today), [debts.figures, debts.recordedRepayments, month, debts.today]);
  const go = (to: string | null) => {
    if (to) router.replace(`/debts/upcoming?month=${to}`, { scroll: false });
  };
  return { view, loading: debts.loading, error: debts.error, prev: () => go(view.prev), next: () => go(view.next) };
}
