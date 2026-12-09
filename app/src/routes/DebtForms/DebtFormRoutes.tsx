'use client';

// The debt forms (New debt, Edit debt, Payment plan, Record repayment,
// Plan a repayment): a full-screen page on a phone; from 768px up over the
// page they belong to (./WebForms).

import dynamic from 'next/dynamic';
import { DeviceSplit } from '@/src/shared/device/DeviceSplit';
import { DebtNewScreen } from '@/src/phone/screens/DebtNew/DebtNewScreen';
import { DebtEditScreen } from '@/src/phone/screens/DebtEdit/DebtEditScreen';
import { PlanDebtScreen } from '@/src/phone/screens/PlanDebt/PlanDebtScreen';
import type { DebtDirection } from '@/src/shared/firestore/types';
import { DebtRepayScreen } from '@/src/phone/screens/DebtRepay/DebtRepayScreen';
import { DebtPlanScreen } from '@/src/phone/screens/DebtPlan/DebtPlanScreen';
import { DebtDetailScreen as DebtDetailRoute } from '@/src/routes/DebtDetail/DebtDetailScreen';
import { ScheduleFormScreen } from '@/src/screens/DebtForms/ScheduleFormScreen';

// The phone steps (brief "Debts rebuild", Phases 4 and 5) under 768px;
// from 768px up the same forms over the web page (Phase 8): a step dialog
// over Debts (W4), a side sheet over the debt (W5).
const web = () => import('./WebForms');
const NewDebtWeb = dynamic(() => web().then((m) => m.NewDebtWeb), { ssr: false });
const EditDebtWeb = dynamic(() => web().then((m) => m.EditDebtWeb), { ssr: false });
const PlanDebtWeb = dynamic(() => web().then((m) => m.PlanDebtWeb), { ssr: false });
const PlanEditWeb = dynamic(() => web().then((m) => m.PlanEditWeb), { ssr: false });
const RepayWeb = dynamic(() => web().then((m) => m.RepayWeb), { ssr: false });
const WebDebtDetail = dynamic(() => import('@/src/routes/DebtDetail/WebDetail').then((m) => m.WebDebtDetail), { ssr: false });

export function NewDebtRoute({ direction = 'owe' }: { direction?: DebtDirection }) {
  return <DeviceSplit phone={<DebtNewScreen direction={direction} />} web={<NewDebtWeb direction={direction} />} />;
}

export function EditDebtRoute({ debtId }: { debtId: string }) {
  return <DeviceSplit phone={<DebtEditScreen debtId={debtId} />} web={<EditDebtWeb debtId={debtId} />} />;
}

export function PlanDebtRoute() {
  return <DeviceSplit phone={<PlanDebtScreen />} web={<PlanDebtWeb />} />;
}

// Payment plan and Record a repayment: the phone screens (Phase 5) under 768px.
export function DebtPlanRoute({ debtId, openNext = false }: { debtId: string; openNext?: boolean }) {
  return <DeviceSplit phone={<DebtPlanScreen debtId={debtId} openNext={openNext} />} web={<PlanEditWeb debtId={debtId} openNext={openNext} />} />;
}

export function RepaymentRoute({ debtId, prefillAmount, scheduledId = null }: { debtId: string; prefillAmount: string | null; scheduledId?: string | null }) {
  return <DeviceSplit phone={<DebtRepayScreen debtId={debtId} prefillAmount={prefillAmount} scheduledId={scheduledId} />} web={<RepayWeb debtId={debtId} prefillAmount={prefillAmount} scheduledId={scheduledId} />} />;
}

/** Plan a repayment: on one debt, or (from Payments) choosing the debt first. */
export function ScheduleRoute({ debtId, scheduledId }: { debtId: string | null; scheduledId: string | null }) {
  return <ScheduleFormScreen debtId={debtId} scheduledId={scheduledId} />;
}

// Change how it affects your wallets: D15 as a sheet over the debt, on a
// phone (Phase 6) and from 768px up (Phase 8).
export function WalletEffectRoute({ debtId }: { debtId: string; prefillTo: string | null }) {
  return <DeviceSplit phone={<DebtDetailRoute debtId={debtId} initialWallet />} web={<WebDebtDetail debtId={debtId} initialWallet />} />;
}
