'use client';

// All repayments on a phone (docs/screens/debts/phone D08, D08R, D08x):
// the repayments newest first with their splits; one opens a sheet with
// Open the transaction, Edit note and Delete repayment (asks first; the
// balance goes back up and the wallet transaction is removed).

import { useMemo } from 'react';
import { useDebtLedger } from '@/src/shared/hooks/useDebtLedger';
import { deleteRepayment } from '@/src/shared/firestore/aggregation';
import { updateRepaymentNote } from '@/src/shared/firestore/debtWrites';
import { debtFigures } from '@/src/shared/debt/interest';
import { repaymentWords, repaymentsPage, type RepaymentLike } from '@/src/viewmodels/debtRepayments';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';

export function useLogic(debtId: string) {
  const ledger = useDebtLedger(debtId);
  const { uid, debt, repayments, linked, accounts, ctx } = ledger;
  const today = useMemo(() => new Date(), []);
  const owed = debt?.direction === 'owed';

  const list = useMemo<RepaymentLike[]>(() => {
    if (!debt) return [];
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const txs = new Map(linked.map((t) => [t.id, t]));
    // The splits as stored, else worked out again (older repayments).
    const splits = debtFigures(debt, repayments, today).splits;
    return repayments.map((r) => {
      const tx = r.transactionId ? txs.get(r.transactionId) : undefined;
      const split = r.toInterest != null && r.toPrincipal != null ? { toInterest: r.toInterest, toPrincipal: r.toPrincipal } : (splits.get(r.id) ?? { toInterest: 0, toPrincipal: r.amount });
      return {
        id: r.id,
        date: r.date.toDate(),
        amount: r.amount,
        toInterest: split.toInterest,
        toPrincipal: split.toPrincipal,
        wallet: tx && !tx.excluded ? (names.get(tx.accountId) ?? null) : null,
        transactionId: tx && !tx.excluded ? r.transactionId : null,
        note: r.notes ?? '',
      };
    });
  }, [debt, repayments, linked, accounts, today]);

  const page = useMemo(() => repaymentsPage(list, owed, today, formatMoney), [list, owed, today]);
  const byId = useMemo(() => new Map(list.map((r) => [r.id, r])), [list]);

  return {
    debt,
    owed,
    page,
    find: (id: string) => byId.get(id) ?? null,
    words: (r: RepaymentLike) => repaymentWords(r, owed, formatMoney),
    async remove(r: RepaymentLike) {
      if (!uid) return false;
      try {
        await deleteRepayment(uid, debtId, r.id, ctx);
        showToast('Repayment deleted');
        return true;
      } catch (caught) {
        showToast(caught instanceof Error ? caught.message : 'Could not save. Check your connection and try again.');
        return false;
      }
    },
    async saveNote(r: RepaymentLike, note: string) {
      if (!uid) return;
      try {
        await updateRepaymentNote(uid, debtId, r.id, note);
        showToast('Note saved');
      } catch {
        showToast('Could not save. Check your connection and try again.');
      }
    },
    loading: ledger.loading,
    error: ledger.error,
  };
}
