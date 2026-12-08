'use client';

import { debtNextAndPlan } from '@/src/viewmodels/debtSchedule';
import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { query, orderBy } from 'firebase/firestore';
import { useFirestoreDoc, useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { debtRef, repaymentsRef } from '@/src/shared/firestore/refs';
import { round2 } from '@/src/shared/firestore/currency';
import { setDebtArchived } from '@/src/shared/firestore/debtWrites';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import type { FirestoreDebt, FirestoreRepayment } from '@/src/shared/firestore/types';
import { useGoBack } from '@/src/shared/navigation/useGoBack';

export function useLogic(debtId: string) {
  const router = useRouter();
  const { user } = useFirebaseUser();
  const uid = user?.uid;

  const debtDocRef = useMemo(() => (uid ? debtRef(uid, debtId) : null), [uid, debtId]);
  const { data: debt, loading: debtLoading, error: debtError } = useFirestoreDoc<FirestoreDebt>(debtDocRef);

  const repaymentsQuery = useMemo(
    () => (uid ? query(repaymentsRef(uid, debtId), orderBy('date', 'desc')) : null),
    [uid, debtId]
  );
  const { data: repaymentDocs, loading: repaymentsLoading, error: repaymentsError } =
    useFirestoreCollection<FirestoreRepayment>(repaymentsQuery);

  const currency = debt?.currency ?? '';
  const percent =
    debt && debt.principalAmount > 0 ? Math.min(100, Math.round((debt.totalRepaid / debt.principalAmount) * 100)) : 0;
  // Next payment and plan from the repeating plan and the dated repayments (owner, 7 Dec 2026).
  const r = debt?.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
  const nextAndPlan = debt
    ? debtNextAndPlan(
        debt.currentBalance,
        r ? { amount: r.amount, interval: r.interval, nextPaymentDate: r.nextPaymentDate.toDate(), isActive: r.isActive, nextOverride: r.nextOverride ? { amount: r.nextOverride.amount, date: r.nextOverride.date.toDate() } : null } : null,
        (debt.paymentPlan.scheduled ?? []).map((x) => ({ id: x.id, date: x.date.toDate(), amountMode: x.amountMode, amount: x.amount, recorded: Boolean(x.repaymentId) })),
        r && r.isActive ? 'repeating' : null
      )
    : null;
  const nextPaymentDate = nextAndPlan?.next?.date ?? null;

  const repayments = repaymentDocs.map((repayment) => ({
    ...repayment,
    date: repayment.date.toDate(),
  }));

  // Balance trend — PRD Files/prd debt n goals section 4.1, over the debt's
  // entire lifetime (its full start-month-to-now range, no trimming): one
  // point per month, balance = principal minus every repayment dated on or
  // before that month's end. Entirely derived from `repayments`, no
  // separate history collection to keep in sync.
  const trend = useMemo(() => {
    if (!debt) return [];
    const start = debt.startDate.toDate();
    const now = new Date();
    const points: { label: string; monthEnd: Date }[] = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 1);
    while (cursor <= last) {
      points.push({
        label: cursor.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
        monthEnd: new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0, 23, 59, 59),
      });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return points.map((point) => {
      const repaidByThen = repayments
        .filter((repayment) => repayment.date <= point.monthEnd)
        .reduce((sum, repayment) => sum + repayment.amount, 0);
      return { label: point.label, balance: Math.max(0, round2(debt.principalAmount - repaidByThen)) };
    });
  }, [debt, repayments]);

  async function archiveDebt() {
    if (!uid) return;
    await setDebtArchived(uid, debtId, true);
    router.push('/debts');
  }

  // Back to the page the user came from (skipping forms); '/debts' only
  // when there's no history — see src/shared/navigation/useGoBack.ts.
  const navigateBack = useGoBack();
  function goBack() {
    navigateBack('/debts');
  }

  return {
    debt,
    nextAndPlan,
    currency,
    percent,
    nextPaymentDate,
    remaining: debt ? round2(debt.currentBalance) : 0,
    repayments,
    trend,
    archiveDebt,
    goBack,
    loading: debtLoading || repaymentsLoading,
    error: debtError || repaymentsError,
  };
}
