'use client';

// A planned debt on a phone (docs/screens/debts/phone D09 to D12; brief
// "Debts rebuild", Phase 6). The data the page shows (the hero, what it
// pays for, the planned repayments) and the outcomes, on the existing
// writes in src/shared/firestore/plannedDebt.ts:
//   - It came in (D10) and Partly (D11): the income recorded on the debt's
//     line, then the debt becomes active; Partly first applies the choice
//     for what was not covered (resolveFunded).
//   - It did not happen (D12): markPlannedDebtNotHappened, then the choice
//     for every item that depended on it.
//   - Change the date (D09D), Add items (D09A), Edit plan and Delete plan
//     (D09M).
// Every save toasts; a failed one keeps the sheet with "Could not save.
// Check your connection and try again."

import { debtLineKey, isDebtKey } from '@/src/shared/budget/funding';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { serverTimestamp, updateDoc } from 'firebase/firestore';
import { useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { bucketLineItemRef, debtRef } from '@/src/shared/firestore/refs';
import { useAccounts, useCurrencyContext } from '@/src/shared/firestore/queries';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import {
  changePlannedDebtDate,
  deletePlannedDebt,
  addPlannedTransfer,
  linkPlannedItems,
  restorePlannedItem,
  unlinkPlannedItem,
  markPlannedDebtNotHappened,
  recordPlannedDebtIncome,
  resolveFunded,
  type FundedChoice,
} from '@/src/shared/firestore/plannedDebt';
import { updateDebtInterest } from '@/src/shared/firestore/debtWrites';
import type { DebtInterestInput } from '@/src/shared/firestore/aggregation';
import { interestTermsOf } from '@/src/shared/debt/interest';
import type { FirestoreDebt, PlannedDebtConfidence } from '@/src/shared/firestore/types';
import { CONFIDENCE_LABEL, linkedItemsOf } from '@/src/viewmodels/plannedDebt';
import { nextMonthKey, paysForView, plannedHero, plannedRepaymentRows, type FundedItem, type RestChoice } from '@/src/viewmodels/plannedDebtPage';
import type { SelectableItem } from '@/src/viewmodels/itemSelector';
import { formatMoney } from '@/src/widgets/Money/Money';
import { plannedStatement } from '@/src/viewmodels/debtStatement';
import { debtLink, exportStatement } from '@/src/logic/debtStatement/exportPdf';
import { showToast } from '@/src/widgets/Toast/Toast';

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const SAVE_ERROR = 'Could not save. Check your connection and try again.';

export type Funded = FundedItem & { recurring: boolean };

export function useLogic(debtId: string) {
  const router = useRouter();
  const { user } = useFirebaseUser();
  const uid = user?.uid ?? null;
  const { data: debt, loading, error } = useFirestoreDoc<FirestoreDebt>(useMemo(() => (uid ? debtRef(uid, debtId) : null), [uid, debtId]));
  const { data: accounts } = useAccounts();
  const { ctx } = useCurrencyContext();
  const today = useMemo(() => new Date(), []);
  const expected = debt?.expectedDate?.toDate() ?? null;
  const month = expected ? monthOf(expected) : monthOf(today);
  const f = useFundingLines(month);
  // The loan's funding key: its old income line until migrated, else its own (3.3).
  const lineId = debt ? debtLineKey({ ...debt, id: debtId }) : null;
  const planned = debt?.status === 'planned';
  const wallets = useMemo(() => accounts.filter((a) => !a.archived && !a.frozen), [accounts]);
  const wallet = accounts.find((a) => a.id === debt?.expectedWalletId)?.name ?? null;
  const amount = debt?.expectedAmount ?? 0;

  // What the money pays for that month, in Priorities order.
  const funded: Funded[] = useMemo(
    () =>
      lineId
        ? linkedItemsOf(lineId, f.data.budget.items).map((i) => ({ bucketId: i.bucketId, bucketName: i.bucketName, itemId: i.itemId, name: i.name, amount: i.amount, due: i.due, recurring: i.recurring }))
        : [],
    [f.data.budget.items, lineId]
  );

  const page = useMemo(() => {
    if (!debt) return null;
    return {
      hero: plannedHero(
        { expectedDate: expected, amount, lender: debt.lender ?? '', wallet, confidence: debt.confidence ?? 'likely', terms: interestTermsOf(debt), planned, today },
        formatMoney
      ),
      paysFor: paysForView(funded, amount, formatMoney),
      repayments: plannedRepaymentRows((debt.plannedRepayments ?? []).map((r) => ({ date: r.date.toDate(), amount: r.amount })), formatMoney),
    };
  }, [debt, expected, amount, wallet, planned, today, funded]);

  // D09A: the basket items that month; those already on this loan greyed.
  const selectable: SelectableItem[] = useMemo(
    () =>
      f.data.budget.items
        .filter((i) => i.type !== 'Income' && !i.archived)
        .map((i) => ({
          id: `${i.bucketId}/${i.itemId}`,
          bucketId: i.bucketId,
          bucketName: i.bucketName,
          name: i.name,
          dueDate: i.due,
          amount: i.planned,
          onThisLoan: Boolean(lineId && i.funding.some((x) => x.lineId === lineId)),
        })),
    [f.data.budget.items, lineId]
  );
  const recurringOf = useMemo(() => new Map(f.data.budget.items.map((i) => [`${i.bucketId}/${i.itemId}`, i.recurring])), [f.data.budget.items]);
  /** Other income lines that month, to pay from instead. */
  const otherLines = useMemo(() => f.lines.filter((l) => l.lineId !== lineId).map((l) => ({ lineId: l.lineId, name: l.name })), [f.lines, lineId]);

  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>, onError?: (message: string) => void): Promise<boolean> {
    if (!uid || busy) return false;
    setBusy(true);
    try {
      await action();
      return true;
    } catch (caught) {
      const message = caught instanceof Error && caught.message && !/network|offline|unavailable|fetch/i.test(caught.message) ? caught.message : SAVE_ERROR;
      if (onError) onError(message);
      else showToast(message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const choiceOf = (c: RestChoice, otherLineId: string | null): FundedChoice =>
    c === 'postpone' ? { kind: 'postpone', month: nextMonthKey(expected ?? today) } : c === 'move' && otherLineId ? { kind: 'move', lineId: otherLineId } : c === 'retire' ? { kind: 'retire' } : { kind: 'keep' };
  const choicesFor = (items: Funded[], c: RestChoice, otherLineId: string | null) =>
    items.map((i) => ({ bucketId: i.bucketId, itemId: i.itemId, recurring: i.recurring, due: i.due, choice: choiceOf(c, otherLineId) }));

  return {
    debt,
    planned,
    page,
    funded,
    selectable,
    otherLines,
    wallets,
    walletId: debt?.expectedWalletId ?? null,
    wallet,
    amount,
    expected,
    currency: debt?.currency ?? ctx.base,
    busy,
    loading: loading || f.loading,
    error,

    /** D10: everything came in. */
    cameIn: (received: { amount: number; date: Date; accountId: string }, onError: (m: string) => void) =>
      run(async () => {
        await recordPlannedDebtIncome(uid!, debtId, received, ctx);
        showToast(`${debt?.name ?? 'The loan'} is now active`);
      }, onError),

    /** D11: part of it came in; what was not ticked gets the choice. */
    cameInPartly: (received: { amount: number; date: Date; accountId: string }, rest: Funded[], choice: RestChoice, otherLineId: string | null, onError: (m: string) => void) =>
      run(async () => {
        if (rest.length) await resolveFunded(uid!, month, choicesFor(rest, choice, otherLineId));
        await recordPlannedDebtIncome(uid!, debtId, received, ctx);
        showToast(`${debt?.name ?? 'The loan'} is now active`);
      }, onError),

    /** D12-1: moves it to Did not happen. */
    notHappened: () =>
      run(async () => {
        await markPlannedDebtNotHappened(uid!, debtId);
        showToast(`${debt?.name ?? 'The loan'} moved to Did not happen`);
      }),

    /** D12-2: one choice for every item that depended on it. */
    resolveAll: (choice: RestChoice, otherLineId: string | null, onError: (m: string) => void) =>
      run(async () => {
        await resolveFunded(uid!, month, choicesFor(funded, choice, otherLineId));
        showToast('Done');
        router.replace('/debts');
      }, onError),

    /** D09D */
    changeDate: (to: Date, moveItems: boolean, onError: (m: string) => void) =>
      run(async () => {
        await changePlannedDebtDate(uid!, debtId, to, moveItems ? funded : null);
        showToast('Date changed');
      }, onError),

    /** D09A */
    addItems: (ids: string[]) =>
      run(async () => {
        if (!lineId) throw new Error('This plan has no income line to link items to.');
        await linkPlannedItems(
          uid!,
          lineId,
          month,
          ids.map((id) => {
            const [bucketId, itemId] = id.split('/');
            return { bucketId, itemId, recurring: recurringOf.get(id) ?? false };
          })
        );
        showToast(ids.length === 1 ? '1 item added' : `${ids.length} items added`);
      }),

    /** Part of the loan moved to another wallet (savings) when it comes in. */
    addTransfer: (input: { amount: number; toAccountId: string; date: Date; name: string }, onError: (m: string) => void) =>
      run(async () => {
        await addPlannedTransfer(uid!, debtId, input);
        const to = accounts.find((a) => a.id === input.toAccountId)?.name ?? 'the wallet';
        showToast(`Transfer to ${to} planned`);
      }, onError),

    /** Takes one item off this loan (other money paying for it stays), with Undo. */
    removeItem: (item: Funded) =>
      run(async () => {
        if (!lineId) return;
        const pick = { bucketId: item.bucketId, itemId: item.itemId, recurring: item.recurring };
        const before = await unlinkPlannedItem(uid!, lineId, month, pick);
        showToast(`${item.name} removed from ${debt?.name ?? 'this loan'}`, {
          duration: 10_000,
          action: { label: 'Undo', onClick: () => void restorePlannedItem(uid!, month, pick, before).then(() => showToast('Item back on the loan')).catch(() => showToast('Could not undo that.')) },
        });
      }),

    /** D09M Edit plan: amount, date-free details, wallet, how sure, interest. */
    saveEdit: (
      patch: { name: string; lender: string; expectedAmount: number; expectedWalletId: string | null; confidence: PlannedDebtConfidence },
      interest: DebtInterestInput | null,
      onError: (m: string) => void
    ) =>
      run(async () => {
        await updateDoc(debtRef(uid!, debtId), { ...patch, accountId: patch.expectedWalletId, updatedAt: serverTimestamp() });
        if (debt?.incomeBucketId && lineId && !isDebtKey(lineId)) {
          await updateDoc(bucketLineItemRef(uid!, debt.incomeBucketId, lineId), {
            name: patch.name,
            amount: patch.expectedAmount,
            accountId: patch.expectedWalletId,
            confidence: patch.confidence === 'confirmed' ? 'Confirmed' : 'Expected',
            updatedAt: serverTimestamp(),
          });
        }
        await updateDebtInterest(uid!, debtId, interest);
        showToast('Plan saved');
      }, onError),

    /** D09M Export as PDF (P2): the share sheet on a phone. */
    exportPdf: async (mode: 'share' | 'download' = 'share') => {
      if (!debt) return;
      await exportStatement(
        plannedStatement(
          {
            name: debt.name,
            lender: debt.lender ?? '',
            currency: debt.currency,
            expectedDate: expected,
            sure: CONFIDENCE_LABEL[debt.confidence ?? 'likely'],
            wallet,
            terms: interestTermsOf(debt),
            expected: amount,
            items: funded,
            repayments: (debt.plannedRepayments ?? []).map((r) => ({ date: r.date.toDate(), amount: r.amount })),
            today: new Date(),
            qr: debtLink(debtId),
          },
          formatMoney
        ),
        mode
      );
    },

    /** D09M Delete plan: the plan and its income line. */
    deletePlan: () =>
      run(async () => {
        await deletePlannedDebt(uid!, debtId, funded, ctx);
        showToast(`${debt?.name ?? 'Plan'} deleted`);
        router.replace('/debts');
      }),
  };
}
