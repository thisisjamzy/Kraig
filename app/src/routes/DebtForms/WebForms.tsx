'use client';

// The debt forms from 768px up (brief "Debts rebuild", Phase 8): the page
// they open from stays behind them. New debt and Plan a debt open as the
// centred step dialog over the Debts page (W4); Record a repayment, the
// Payment plan and Edit open as the side sheet over the debt page (W5).
// The form is the phone form (one set of fields and rules); FormHosts
// gives it the web frame. In src/routes: the one place the two lines meet. Here in src/routes: the one place the two lines meet.

import { DebtNewScreen } from '@/src/phone/screens/DebtNew/DebtNewScreen';
import { DebtEditScreen } from '@/src/phone/screens/DebtEdit/DebtEditScreen';
import { PlanDebtScreen } from '@/src/phone/screens/PlanDebt/PlanDebtScreen';
import { DebtRepayScreen } from '@/src/phone/screens/DebtRepay/DebtRepayScreen';
import { DebtPlanScreen } from '@/src/phone/screens/DebtPlan/DebtPlanScreen';
import type { DebtDirection } from '@/src/shared/firestore/types';
import { DebtsWebListScreen } from '@/src/screens/DebtsWeb/DebtsWebListScreen';
import { InDialog, InSheet } from '@/src/screens/DebtsWeb/FormHosts';
import { WebDebtDetail } from '@/src/routes/DebtDetail/WebDetail';

export function NewDebtWeb({ direction }: { direction: DebtDirection }) {
  return (
    <>
      <DebtsWebListScreen initialTab={direction === 'owed' ? 'owed' : 'owe'} />
      <InDialog>
        <DebtNewScreen direction={direction} />
      </InDialog>
    </>
  );
}

export function PlanDebtWeb() {
  return (
    <>
      <DebtsWebListScreen initialTab="planned" />
      <InDialog>
        <PlanDebtScreen />
      </InDialog>
    </>
  );
}

export function EditDebtWeb({ debtId }: { debtId: string }) {
  return (
    <>
      <WebDebtDetail debtId={debtId} />
      <InSheet>
        <DebtEditScreen debtId={debtId} />
      </InSheet>
    </>
  );
}

export function RepayWeb({ debtId, prefillAmount, scheduledId }: { debtId: string; prefillAmount: string | null; scheduledId: string | null }) {
  return (
    <>
      <WebDebtDetail debtId={debtId} />
      <InSheet>
        <DebtRepayScreen debtId={debtId} prefillAmount={prefillAmount} scheduledId={scheduledId} />
      </InSheet>
    </>
  );
}

export function PlanEditWeb({ debtId, openNext }: { debtId: string; openNext: boolean }) {
  return (
    <>
      <WebDebtDetail debtId={debtId} tab="schedule" />
      <InSheet>
        <DebtPlanScreen debtId={debtId} openNext={openNext} />
      </InSheet>
    </>
  );
}
