'use client';

// Debt hub — its own bottom-nav tab, split from Buckets (src/logic/buckets is
// Buckets' own equivalent hub now) per the "two separate pages" request: they
// used to share one Buckets & Debt screen behind an in-page tab. List-level
// data only — a debt's repayment history/trend lives on its own detail
// screen (src/logic/debtDetail).

import { debtLineKey } from '@/src/shared/budget/funding';
import { isRealDebt } from '@/src/viewmodels/plannedDebt';
import { debtNextAndPlan } from '@/src/viewmodels/debtSchedule';
import { useEffect, useMemo, useState } from 'react';
import { onSnapshot, query, where } from 'firebase/firestore';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { debtsRef, repaymentsRef } from '@/src/shared/firestore/refs';
import { useCurrencyContext } from '@/src/shared/firestore/queries';
import { toDisplay, round2 } from '@/src/shared/firestore/currency';
import { setDebtArchived } from '@/src/shared/firestore/debtWrites';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import type { FirestoreDebt, FirestoreRepayment, DebtPriority } from '@/src/shared/firestore/types';
import { useAccounts } from '@/src/shared/firestore/queries';
import { REPAYMENTS_BASKET_ID } from '@/src/shared/firestore/debtSchedule';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { storedFundingIn } from '@/src/shared/budget/funding';
import { paidFromKey, paidFromLabel, useIncomeLines } from '@/src/logic/debtForm/planFields';
import { formatMoney } from '@/src/widgets/Money/Money';
import { archivedRows, closedRows, debtsPage, upcomingRepayments, type ArchivedDebt, type ClosedKind } from '@/src/viewmodels/debtsPage';
import { debtFiguresOf } from './figures';

const PRIORITY_ORDER: DebtPriority[] = ['high', 'medium', 'low'];
const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function useLogic() {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const { ctx, loading: ctxLoading } = useCurrencyContext();

  const debtsQuery = useMemo(() => (uid ? query(debtsRef(uid), where('archivedAt', '==', null)) : null), [uid]);
  const { data: debtDocs, loading: debtsLoading, error: debtsError } = useFirestoreCollection<FirestoreDebt>(debtsQuery);

  // Archived debts, for Archived and Restore (owner, 21 Dec 2026).
  const archivedQuery = useMemo(() => (uid ? query(debtsRef(uid), where('archivedAt', '!=', null)) : null), [uid]);
  const { data: archivedDocs } = useFirestoreCollection<FirestoreDebt>(archivedQuery);
  const archived = useMemo<ArchivedDebt[]>(
    () =>
      archivedDocs.map((d) => {
        const status = d.status ?? 'active';
        const planned = status === 'planned' || status === 'not_happened';
        return {
          id: d.id,
          name: d.name,
          status,
          direction: d.direction ?? 'owe',
          amount: planned ? round2(toDisplay(ctx, d.expectedAmount ?? 0, d.currency ?? ctx.base)) : round2(toDisplay(ctx, d.currentBalance, ctx.base)),
          archivedAt: d.archivedAt?.toDate() ?? null,
        };
      }),
    [archivedDocs, ctx]
  );

  const currency = ctx.display;

  // Planned debts and ones that did not happen are listed apart and count
  // in no total (brief "funding and planned debt", Part 3).
  const planned = useMemo(
    () =>
      debtDocs
        .filter((d) => d.status === 'planned' || d.status === 'not_happened')
        .map((d) => ({
          id: d.id,
          name: d.name,
          lender: d.lender ?? '',
          status: d.status as 'planned' | 'not_happened',
          amount: round2(toDisplay(ctx, d.expectedAmount ?? 0, d.currency ?? ctx.base)),
          date: d.expectedDate?.toDate() ?? null,
          confidence: d.confidence ?? 'likely',
          incomeLineId: debtLineKey(d),
        }))
        .sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity)),
    [debtDocs, ctx]
  );

  const debts = useMemo(
    () =>
      debtDocs
        .filter(isRealDebt)
        .map((debt) => {
          const principal = round2(toDisplay(ctx, debt.principalAmount, ctx.base));
          const balance = round2(toDisplay(ctx, debt.currentBalance, ctx.base));
          const repaid = round2(toDisplay(ctx, debt.totalRepaid, ctx.base));
          // Next payment and plan from the repeating plan AND the dated
          // repayments (owner, 7 Dec 2026), in the debt's own currency.
          const r = debt.paymentPlan.type === 'recurring' ? debt.paymentPlan.recurring : undefined;
          const plan = r
            ? { amount: r.amount, interval: r.interval, nextPaymentDate: r.nextPaymentDate.toDate(), isActive: r.isActive, nextOverride: r.nextOverride ? { amount: r.nextOverride.amount, date: r.nextOverride.date.toDate() } : null }
            : null;
          const scheduled = (debt.paymentPlan.scheduled ?? []).map((x) => ({ id: x.id, date: x.date.toDate(), amountMode: x.amountMode, amount: x.amount, recorded: Boolean(x.repaymentId) }));
          const np = debtNextAndPlan(debt.currentBalance, plan, scheduled, plan && plan.isActive ? `${Math.round(plan.amount).toLocaleString('en-US')} ${plan.interval}` : null);
          const nextDue = np.next?.date ?? null;
          const status = debt.status ?? 'active';
          const settled = status === 'forgiven' || status === 'cancelled';
          return {
            id: debt.id,
            name: debt.name,
            lender: debt.lender ?? '',
            direction: debt.direction ?? 'owe',
            status,
            settled,
            overdue: !settled && balance > 0 && nextDue !== null && nextDue < new Date(new Date().setHours(0, 0, 0, 0)),
            debtType: debt.debtType,
            priority: debt.priority,
            principal,
            balance,
            repaid,
            percent: principal > 0 ? Math.min(100, Math.round((repaid / principal) * 100)) : 0,
            nextPaymentDate: nextDue,
            nextPaymentAmount: np.next ? round2(toDisplay(ctx, np.next.amount, debt.currency)) : null,
            planText: np.planText,
            startDate: debt.startDate.toDate(),
          };
        })
        .sort((a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority)),
    [debtDocs, ctx]
  );

  const debtSummary = useMemo(() => {
    const byPriority: Record<DebtPriority, number> = { high: 0, medium: 0, low: 0 };
    const byType = { cash: 0, existing: 0 };
    let totalDebt = 0;
    let totalFinanced = 0;
    let totalRefunded = 0;
    let nextPaymentDate: Date | null = null;
    // You owe and Owed to you: open debts only; forgiven and cancelled
    // ones leave both (owner, 23 Nov 2026).
    let owe = 0;
    let oweCount = 0;
    let owed = 0;
    let owedCount = 0;
    for (const debt of debts) {
      if (debt.settled) continue;
      if (debt.direction === 'owed') {
        owed += debt.balance;
        owedCount += 1;
        continue;
      }
      owe += debt.balance;
      oweCount += 1;
      totalDebt += debt.balance;
      totalFinanced += debt.principal;
      totalRefunded += debt.repaid;
      byPriority[debt.priority] += debt.balance;
      byType[debt.debtType] += debt.balance;
      if (debt.nextPaymentDate && (!nextPaymentDate || debt.nextPaymentDate < nextPaymentDate)) {
        nextPaymentDate = debt.nextPaymentDate;
      }
    }
    return {
      totalDebt: round2(totalDebt),
      totalFinanced: round2(totalFinanced),
      totalRefunded: round2(totalRefunded),
      nextPaymentDate,
      byPriority,
      byType,
      debtCount: debts.length,
      owe: round2(owe),
      oweCount,
      owed: round2(owed),
      owedCount,
    };
  }, [debts]);

  // Total-debt-over-time chart — needs every debt's own repayment history,
  // which a debts-collection query alone doesn't carry (repayments are a
  // subcollection per debt). Fanning out one onSnapshot per debt id (rather
  // than a collectionGroup query) avoids needing a composite index just for
  // this chart — keyed off a stable, sorted id string so an unrelated field
  // changing on a debt doc (still the same set of ids) doesn't tear down
  // and resubscribe every listener.
  const [repaymentsByDebt, setRepaymentsByDebt] = useState<Record<string, FirestoreRepayment[]>>({});
  const debtIdsKey = debtDocs.map((debt) => debt.id).sort().join(',');
  useEffect(() => {
    // Stale entries for removed debts are never read (everything walks debtDocs).
    if (!uid || debtDocs.length === 0) return;
    const unsubscribers = debtDocs.map((debt) =>
      onSnapshot(repaymentsRef(uid, debt.id), (snap) => {
        setRepaymentsByDebt((current) => ({
          ...current,
          [debt.id]: snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<FirestoreRepayment, 'id'>) })),
        }));
      })
    );
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, debtIdsKey]);

  // One point per month, from the earliest debt's start month to now (its
  // "entire lifetime") — total outstanding balance across every debt still
  // active at that point, each converted to the display currency.
  const totalDebtTrend = useMemo(() => {
    if (debtDocs.length === 0) return [];
    const earliestStart = new Date(Math.min(...debtDocs.map((debt) => debt.startDate.toDate().getTime())));
    const now = new Date();
    const points: { label: string; monthEnd: Date }[] = [];
    const cursor = new Date(earliestStart.getFullYear(), earliestStart.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 1);
    while (cursor <= last) {
      points.push({
        label: cursor.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
        monthEnd: new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0, 23, 59, 59),
      });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return points.map((point) => {
      let total = 0;
      for (const debt of debtDocs) {
        if (debt.startDate.toDate() > point.monthEnd) continue;
        const repaidByThen = (repaymentsByDebt[debt.id] ?? [])
          .filter((repayment) => repayment.date.toDate() <= point.monthEnd)
          .reduce((sum, repayment) => sum + repayment.amount, 0);
        total += toDisplay(ctx, Math.max(0, debt.principalAmount - repaidByThen), debt.currency);
      }
      return { label: point.label, total: round2(total) };
    });
  }, [debtDocs, repaymentsByDebt, ctx]);

  // Borrowed and repaid per month, from the first month with debt, and
  // this year's totals.
  const monthly = useMemo(() => {
    if (debtDocs.length === 0) return [];
    const now = new Date();
    const first = new Date(Math.min(...debtDocs.map((d) => d.startDate.toDate().getTime())));
    const out: { key: string; label: string; borrowed: number; repaid: number }[] = [];
    for (let m = new Date(first.getFullYear(), first.getMonth(), 1); m <= now; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
      let borrowed = 0;
      let repaid = 0;
      for (const d of debtDocs) {
        const start = d.startDate.toDate();
        if (start >= m && start < next) borrowed += toDisplay(ctx, d.principalAmount, d.currency);
        for (const r of repaymentsByDebt[d.id] ?? []) {
          const at = r.date.toDate();
          if (at >= m && at < next) repaid += toDisplay(ctx, r.amount, d.currency);
        }
      }
      out.push({ key: `${m.getFullYear()}-${m.getMonth()}`, label: m.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }), borrowed: round2(borrowed), repaid: round2(repaid) });
    }
    return out;
  }, [debtDocs, repaymentsByDebt, ctx]);
  const year = new Date().getFullYear();
  const thisYear = monthly.filter((m) => m.key.startsWith(`${year}-`));
  const borrowedThisYear = round2(thisYear.reduce((s, m) => s + m.borrowed, 0));
  const repaidThisYear = round2(thisYear.reduce((s, m) => s + m.repaid, 0));

  // The phone list (brief "Debts rebuild", Phase 3): each debt's figures
  // today with interest, then the page (src/viewmodels/debtsPage.ts).
  const { data: accounts } = useAccounts();
  const incomeLines = useIncomeLines();
  // This month always: the web page shows the Debt repayments basket (W1).
  const budget = useMonthBudget(monthOf(new Date()));
  const today = useMemo(() => new Date(), []);
  const figures = useMemo(() => {
    const paidFrom = (debt: FirestoreDebt, scheduledId: string | null) => {
      const from = scheduledId
        ? debt.paymentPlan.scheduled?.find((x) => x.id === scheduledId)?.paidFrom
        : debt.paymentPlan.type === 'recurring'
          ? debt.paymentPlan.recurring?.paidFrom
          : null;
      return from ? paidFromLabel(paidFromKey(from), accounts, incomeLines, debtDocs) : null;
    };
    // How many baskets a planned debt pays for, in its expected month.
    const basketsFor = (debt: FirestoreDebt) => {
      if (debt.status !== 'planned') return 0;
      const key = debtLineKey(debt);
      const month = monthOf(debt.expectedDate?.toDate() ?? today);
      const baskets = new Set<string>();
      for (const b of budget.buckets) {
        for (const item of budget.itemsByBucket[b.id] ?? []) {
          if (storedFundingIn(item, month, b).some((f) => f.lineId === key)) baskets.add(b.id);
        }
      }
      return baskets.size;
    };
    return debtDocs.map((d) => debtFiguresOf(d, repaymentsByDebt[d.id] ?? null, ctx, today, { paidFrom, paysForBaskets: basketsFor(d) }));
  }, [debtDocs, repaymentsByDebt, ctx, today, accounts, incomeLines, budget.buckets, budget.itemsByBucket]);
  // The Debt repayments basket this month, for the note under Coming up (W1).
  const repaymentsBasket = useMemo(() => {
    const b = budget.budget?.buckets.find((x) => x.bucketId === REPAYMENTS_BASKET_ID);
    return b ? { available: b.available, remaining: b.remaining, actual: b.actual } : null;
  }, [budget.budget]);
  const page = useMemo(() => debtsPage(figures, today, formatMoney), [figures, today]);
  const upcoming = useMemo(() => upcomingRepayments(figures, today), [figures, today]);
  // Every repayment recorded, in the display currency (Repayments by month).
  const recordedRepayments = useMemo(
    () =>
      debtDocs.flatMap((d) =>
        (repaymentsByDebt[d.id] ?? []).map((r) => ({ id: r.id, debtId: d.id, date: r.date.toDate(), amount: round2(toDisplay(ctx, r.amount, d.currency || ctx.base)), fromWallet: Boolean(r.transactionId) }))
      ),
    [debtDocs, repaymentsByDebt, ctx]
  );
  const closed = (kind: ClosedKind) => (kind === 'archived' ? archivedRows(archived, formatMoney) : closedRows(figures, kind));

  async function archiveDebt(id: string) {
    if (!uid) return;
    await setDebtArchived(uid, id, true);
  }

  /** Out of the archive and back in the lists. */
  async function restoreDebt(id: string) {
    if (!uid) return;
    await setDebtArchived(uid, id, false);
  }

  return {
    /** The phone list (D01, D01L, D16). */
    page,
    /** Archived debts (Archived on the closed card, Restore). */
    archivedCount: archived.length,
    archived,
    /** Each debt's figures, for the web pages (viewmodels/debtsWeb.ts). */
    figures,
    today,
    repaymentsBasket,
    upcoming,
    recordedRepayments,
    closed,
    /** Planned (not received) debts, soonest first. */
    planned: planned.filter((d) => d.status === 'planned'),
    /** Planned debts that did not happen, kept with what was tied to them. */
    notHappened: planned.filter((d) => d.status === 'not_happened'),
    currency,
    debts,
    debtSummary,
    totalDebtTrend,
    monthly,
    borrowedThisYear,
    repaidThisYear,
    archiveDebt,
    restoreDebt,
    loading: ctxLoading || debtsLoading,
    error: debtsError,
  };
}
