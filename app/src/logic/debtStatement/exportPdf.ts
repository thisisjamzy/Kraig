'use client';

// Export as PDF (brief "Debts rebuild", Phase 7): P1 Debt statement from
// D03M and the web debt page; P2 Planned debt from D09M and the web
// planned page. Made on the device from the same data the screens use,
// with the receipt export (receiptPdf.ts). A phone opens the share sheet;
// the web downloads the file.

import { useMemo, useState } from 'react';
import { useDebtLedger } from '@/src/shared/hooks/useDebtLedger';
import { debtFigures, standingStateOf } from '@/src/shared/debt/interest';
import { planLikeOf, scheduledLikeOf } from '@/src/shared/firestore/debtSchedule';
import { balanceOf } from '@/src/viewmodels/debtInterest';
import { repaymentSchedule } from '@/src/viewmodels/debtSchedule';
import { debtStatement } from '@/src/viewmodels/debtStatement';
import { downloadFile, receiptFile, shareOrDownload, statementPdf, type StatementDoc } from '@/src/logic/planningBucket/receiptPdf';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';

export type ExportMode = 'share' | 'download';

/** Makes the PDF and shares or downloads it, with a toast either way. */
export async function exportStatement(doc: StatementDoc, mode: ExportMode): Promise<void> {
  try {
    const file = receiptFile(await statementPdf(doc), doc.fileName);
    if (mode === 'download') {
      downloadFile(file);
      showToast('PDF downloaded');
      return;
    }
    const result = await shareOrDownload(file, doc.name);
    if (result === 'downloaded') showToast('PDF downloaded');
  } catch {
    showToast('Could not make the PDF. Try again.');
  }
}

/** The link printed as the QR: this debt in Dreda. */
export function debtLink(debtId: string): string | null {
  if (typeof window === 'undefined') return null;
  return `${window.location.origin}/debts/${encodeURIComponent(debtId)}`;
}

/** P1 for one debt. */
export function useDebtStatementExport(debtId: string, mode: ExportMode) {
  const ledger = useDebtLedger(debtId);
  const { debt, repayments, linked, accounts } = ledger;
  const [busy, setBusy] = useState(false);

  const doc = useMemo(() => {
    if (!debt) return null;
    const today = new Date();
    const { figures } = debtFigures(debt, repayments, today);
    const state = standingStateOf(debt, repayments, today);
    const left = balanceOf(state);
    const plan = planLikeOf(debt);
    const schedule = left > 0.005 ? repaymentSchedule(left, plan && plan.isActive ? plan : null, scheduledLikeOf(debt.paymentPlan.scheduled), 600, state.terms ? state : null) : null;
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const txs = new Map(linked.map((t) => [t.id, t]));
    return debtStatement(
      {
        name: debt.name,
        owed: debt.direction === 'owed',
        lender: debt.lender ?? '',
        currency: debt.currency,
        startDate: debt.startDate.toDate(),
        terms: state.terms,
        wallet: debt.debtType === 'cash' && debt.accountId ? (names.get(debt.accountId) ?? null) : null,
        principal: debt.principalAmount,
        interestSoFar: figures.interestAccrued,
        repaid: figures.totalRepaid,
        left,
        paidOffOn: schedule?.paidOffOn ?? null,
        schedule: schedule?.events ?? [],
        repayments: repayments.map((r) => {
          const tx = r.transactionId ? txs.get(r.transactionId) : undefined;
          return { date: r.date.toDate(), amount: r.amount, wallet: tx && !tx.excluded ? (names.get(tx.accountId) ?? null) : null };
        }),
        today,
        qr: debtLink(debtId),
      },
      formatMoney
    );
  }, [debt, repayments, linked, accounts, debtId]);

  return {
    ready: Boolean(doc),
    busy,
    async exportPdf() {
      if (!doc || busy) return;
      setBusy(true);
      await exportStatement(doc, mode);
      setBusy(false);
    },
  };
}
