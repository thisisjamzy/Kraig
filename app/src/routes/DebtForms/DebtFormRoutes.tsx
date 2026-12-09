'use client';

// The debt forms (New debt, Edit debt, Payment plan, Record repayment,
// Plan a repayment): one
// form each on the form standard (src/screens/DebtForms, FormChrome), a
// full-screen page on a phone and a 640px page from 768px up; opened from
// a debt page on wide screens they show as a side peek instead (PanelHost).
// They save through src/shared/firestore/debtWrites.ts.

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

// New debt, Edit debt and Plan a debt: the phone steps (brief "Debts
// rebuild", Phase 4) under 768px; the web forms from 768px up until the
// web rebuild (Phase 8).
const DebtFormScreen = dynamic(() => import('@/src/screens/DebtForms/DebtFormScreen').then((m) => m.DebtFormScreen), { ssr: false });
const PlanFormScreen = dynamic(() => import('@/src/screens/DebtForms/PlanFormScreen').then((m) => m.PlanFormScreen), { ssr: false });
const RepaymentFormScreen = dynamic(() => import('@/src/screens/DebtForms/RepaymentFormScreen').then((m) => m.RepaymentFormScreen), { ssr: false });
const WalletEffectFormScreen = dynamic(() => import('@/src/screens/DebtForms/WalletEffectFormScreen').then((m) => m.WalletEffectFormScreen), { ssr: false });
const PlanDebtForm = dynamic(() => import('@/src/forms/PlanDebtForm/PlanDebtForm').then((m) => m.PlanDebtForm), { ssr: false });

export function NewDebtRoute({ direction = 'owe' }: { direction?: DebtDirection }) {
  return <DeviceSplit phone={<DebtNewScreen direction={direction} />} web={<DebtFormScreen debtId={null} />} />;
}

export function EditDebtRoute({ debtId }: { debtId: string }) {
  return <DeviceSplit phone={<DebtEditScreen debtId={debtId} />} web={<DebtFormScreen debtId={debtId} />} />;
}

export function PlanDebtRoute() {
  return <DeviceSplit phone={<PlanDebtScreen />} web={<PlanDebtForm />} />;
}

// Payment plan and Record a repayment: the phone screens (Phase 5) under 768px.
export function DebtPlanRoute({ debtId, openNext = false }: { debtId: string; openNext?: boolean }) {
  return <DeviceSplit phone={<DebtPlanScreen debtId={debtId} openNext={openNext} />} web={<PlanFormScreen debtId={debtId} />} />;
}

export function RepaymentRoute({ debtId, prefillAmount, scheduledId = null }: { debtId: string; prefillAmount: string | null; scheduledId?: string | null }) {
  return <DeviceSplit phone={<DebtRepayScreen debtId={debtId} prefillAmount={prefillAmount} scheduledId={scheduledId} />} web={<RepaymentFormScreen debtId={debtId} prefillAmount={prefillAmount} scheduledId={scheduledId} />} />;
}

/** Plan a repayment: on one debt, or (from Payments) choosing the debt first. */
export function ScheduleRoute({ debtId, scheduledId }: { debtId: string | null; scheduledId: string | null }) {
  return <ScheduleFormScreen debtId={debtId} scheduledId={scheduledId} />;
}

// Change how it affects your wallets: D15 as a sheet over the debt on a
// phone (Phase 6); the stepped form from 768px up.
export function WalletEffectRoute({ debtId, prefillTo }: { debtId: string; prefillTo: string | null }) {
  return <DeviceSplit phone={<DebtDetailRoute debtId={debtId} initialWallet />} web={<WalletEffectFormScreen debtId={debtId} prefillTo={prefillTo} />} />;
}
