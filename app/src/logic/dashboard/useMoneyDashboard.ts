'use client';

// The Money dashboard: the period (usePeriod), the finance model, wallets,
// debts and reconciliation checks, turned into one view model per card
// (src/viewmodels/dashboard/money.ts) for the period's layout. Live: every
// source is a Firestore listener, so a new entry updates the figures.

import { useEffect, useMemo, useState } from 'react';
import { onSnapshot, query, where } from 'firebase/firestore';
import { useFinanceData } from '@/src/logic/financeInsights/useFinanceData';
import { classifySpending } from '@/src/viewmodels/finance/classify';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { debtsRef, reconciliationsRef, repaymentsRef } from '@/src/shared/firestore/refs';
import { toDisplay } from '@/src/shared/firestore/currency';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { usePeriod } from '@/src/shared/dashboard/usePeriod';
import { cardsIn, MONEY_LAYOUT } from '@/src/shared/dashboard/layouts';
import { moneyDashboard, type MoneyInput } from '@/src/viewmodels/dashboard/money';
import { moneyVerdict } from '@/src/viewmodels/dashboard/verdict';
import { isRealDebt } from '@/src/viewmodels/plannedDebt';
import type { FirestoreDebt, FirestoreReconciliation, FirestoreRepayment } from '@/src/shared/firestore/types';

const MONTHLY: Record<string, number> = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, yearly: 1 / 12 };

export function useMoneyDashboard() {
  const fin = useFinanceData();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const debtDocs = useFirestoreCollection<FirestoreDebt>(useMemo(() => (uid ? query(debtsRef(uid), where('archivedAt', '==', null)) : null), [uid]));
  // Planned debts (not received) and ones that did not happen count in no debt figure.
  const realDebts = useMemo(() => debtDocs.data.filter(isRealDebt), [debtDocs.data]);
  const debts = { ...debtDocs, data: realDebts };
  // Each open debt's repayments, for Debt over time: one listener per debt
  // (the rules have no collection-group match for repayments).
  const [repaymentsByDebt, setRepaymentsByDebt] = useState<Record<string, { date: Date; amount: number }[]>>({});
  const debtIds = debts.data.map((d) => d.id).sort().join(',');
  useEffect(() => {
    if (!uid || !debtIds) return;
    const stops = debtIds.split(',').map((id) =>
      onSnapshot(repaymentsRef(uid, id), (snap) =>
        setRepaymentsByDebt((cur) => ({
          ...cur,
          [id]: snap.docs.map((doc) => doc.data() as FirestoreRepayment).filter((r) => r.date).map((r) => ({ date: r.date.toDate(), amount: r.amount })),
        }))
      )
    );
    return () => stops.forEach((stop) => stop());
  }, [uid, debtIds]);
  const checks = useFirestoreCollection<FirestoreReconciliation>(useMemo(() => (uid ? query(reconciliationsRef(uid)) : null), [uid]));

  const first = useMemo(() => {
    const m = fin.data.firstMonth;
    if (!m) return null;
    return new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1);
  }, [fin.data.firstMonth]);
  const p = usePeriod('money', first);
  const layout = MONEY_LAYOUT[p.kind];

  const input: MoneyInput = useMemo(() => {
    const { ctx } = fin;
    const currencyOf = (id: string) => fin.accounts.find((a) => a.id === id)?.currency ?? ctx.base;
    const wallets = fin.accounts.filter((a) => !a.archived && !a.isSystemWallet).map((a) => ({ id: a.id, name: a.name, type: a.type, balance: toDisplay(ctx, a.currentBalance, a.currency) }));
    const known = new Set(wallets.map((w) => w.id));
    return {
      data: fin.data,
      splits: classifySpending(fin.data.txs, fin.data),
      currency: fin.currency,
      wallets,
      debts: debts.data.map((d) => ({
        id: d.id,
        name: d.name,
        principal: toDisplay(ctx, d.principalAmount, d.currency),
        outstanding: toDisplay(ctx, Math.max(0, d.currentBalance), d.currency),
        monthly: d.paymentPlan?.type === 'recurring' && d.paymentPlan.recurring?.isActive ? toDisplay(ctx, d.paymentPlan.recurring.amount * (MONTHLY[d.paymentPlan.recurring.interval] ?? 1), d.currency) : null,
        direction: d.direction ?? 'owe',
        start: d.startDate?.toDate(),
        repayments: (repaymentsByDebt[d.id] ?? []).map((r) => ({ date: r.date, amount: toDisplay(ctx, r.amount, d.currency) })),
        settled: d.settledEvent ? { date: d.settledEvent.date.toDate(), amount: toDisplay(ctx, d.settledEvent.amount, d.currency) } : null,
      })),
      // A check counted every wallet at once: per wallet, what the records
      // said (ledger) and what was counted (reported).
      checks: checks.data
        .filter((c) => c.performedAt)
        .map((c) => ({
          at: c.performedAt.toDate(),
          wallets: Object.keys(c.reportedBalances ?? {})
            .filter((id) => known.has(id) || id in (c.ledgerBalancesAtTime ?? {}))
            .map((id) => ({
              id,
              recorded: toDisplay(ctx, c.ledgerBalancesAtTime?.[id] ?? 0, currencyOf(id)),
              counted: toDisplay(ctx, c.reportedBalances[id] ?? 0, currencyOf(id)),
            })),
        })),
      savingsGoal: (() => {
        const goal = fin.buckets.filter((b) => !b.archived && b.type === 'Savings' && (b.targetAmount ?? 0) > 0).reduce((sum, b) => sum + toDisplay(ctx, b.targetAmount ?? 0, b.currency), 0);
        return goal > 0 ? goal : null;
      })(),
      untrackedTarget: 0.02,
    };
  }, [fin, debts.data, checks.data, repaymentsByDebt]);

  const dash = useMemo(() => moneyDashboard(input, p.period, cardsIn(layout)), [input, p.period, layout]);

  // Insights level one: the verdict, the action cards and one chart.
  const verdict = useMemo(() => moneyVerdict(input, p.period), [input, p.period]);

  return { ...p, layout, dash, verdict, currency: fin.currency, loading: fin.loading || debts.loading || checks.loading };
}
