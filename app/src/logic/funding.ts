// Where an item's money comes from (money planning brief, revision 4, 3.3):
// an income line or a loan. Every reader that needs the source's wallet or
// whether its money has arrived asks fundingSource; readers that only look
// income lines up by id never match a loan's `debt:` key (shared/budget/
// funding.ts). Pure: the caller passes what it has loaded.

import { debtIdOfKey } from '@/src/shared/budget/funding';

export interface IncomeSourceInfo {
  walletId: string | null;
  /** Received so far in the month, and when it last arrived. */
  received: number;
  receivedAt: Date | null;
}

export interface DebtSourceInfo {
  /** The wallet the loan's money lands in (its receiving wallet, else the one it was planned into). */
  walletId: string | null;
  /** When its money arrived (the disbursement); null while it is still to come. */
  arrivedOn: Date | null;
}

export interface FundingSource {
  kind: 'income' | 'debt';
  id: string;
  walletId: string | null;
  arrived: boolean;
  arrivedOn: Date | null;
}

export function fundingSource(
  entry: { lineId: string },
  ctx: { incomeLine: (id: string) => IncomeSourceInfo | null | undefined; debt: (id: string) => DebtSourceInfo | null | undefined }
): FundingSource | null {
  const debtId = debtIdOfKey(entry.lineId);
  if (debtId) {
    const d = ctx.debt(debtId);
    return d ? { kind: 'debt', id: debtId, walletId: d.walletId, arrived: Boolean(d.arrivedOn), arrivedOn: d.arrivedOn } : null;
  }
  const line = ctx.incomeLine(entry.lineId);
  return line ? { kind: 'income', id: entry.lineId, walletId: line.walletId, arrived: line.received > 0.004, arrivedOn: line.receivedAt } : null;
}

/** A debt as a funding source: its receiving wallet and its disbursement. */
export function debtSourceInfo(debt: { status?: string | null; accountId?: string | null; expectedWalletId?: string | null; startDate?: { toDate(): Date } | null; outcome?: { receivedAt?: { toDate(): Date } | null } | null }): DebtSourceInfo {
  const planned = debt.status === 'planned';
  return {
    walletId: (planned ? debt.expectedWalletId : debt.accountId) ?? debt.expectedWalletId ?? debt.accountId ?? null,
    arrivedOn: planned ? null : (debt.outcome?.receivedAt?.toDate() ?? debt.startDate?.toDate() ?? null),
  };
}
