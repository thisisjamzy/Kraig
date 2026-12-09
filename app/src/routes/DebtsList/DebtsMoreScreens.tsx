'use client';

// See all, Upcoming repayments and the closed lists: phone pages
// (docs/screens/debts/phone D01L, D16). From 768px up: the web Debts page
// on that tab, the web Closed debts page (W1C), the web debt page.

import dynamic from 'next/dynamic';
import { DeviceSplit } from '@/src/shared/device/DeviceSplit';
import { DebtsAllScreen } from '@/src/phone/screens/DebtsAll/DebtsAllScreen';
import { DebtsUpcomingScreen } from '@/src/phone/screens/DebtsUpcoming/DebtsUpcomingScreen';
import { DebtsClosedScreen } from '@/src/phone/screens/DebtsClosed/DebtsClosedScreen';
import { DebtScheduleScreen } from '@/src/phone/screens/DebtSchedule/DebtScheduleScreen';
import { DebtRepaymentsScreen } from '@/src/phone/screens/DebtRepayments/DebtRepaymentsScreen';
import type { ClosedKind, DebtsTab } from '@/src/viewmodels/debtsPage';

const WebDebtDetailScreen = dynamic(() => import('@/src/routes/DebtDetail/WebDetail').then((m) => m.WebDebtDetail), { ssr: false });
const WebDebtsListScreen = dynamic(() => import('@/src/screens/DebtsWeb/DebtsWebListScreen').then((m) => m.DebtsWebListScreen), { ssr: false });
const WebDebtsClosedScreen = dynamic(() => import('@/src/screens/DebtsWeb/DebtsWebClosedScreen').then((m) => m.DebtsWebClosedScreen), { ssr: false });

export function DebtsAllRoute({ tab }: { tab: DebtsTab }) {
  return <DeviceSplit phone={<DebtsAllScreen tab={tab} />} web={<WebDebtsListScreen initialTab={tab} />} />;
}

export function DebtsUpcomingRoute() {
  return <DeviceSplit phone={<DebtsUpcomingScreen />} web={<WebDebtsListScreen />} />;
}

export function DebtsClosedRoute({ kind }: { kind: ClosedKind | null }) {
  return <DeviceSplit phone={<DebtsClosedScreen kind={kind ?? 'paid'} />} web={<WebDebtsClosedScreen kind={kind} />} />;
}

/** Full schedule and All repayments (Phase 5): phone pages; the web debt page from 768px up. */
export function DebtScheduleRoute({ debtId }: { debtId: string }) {
  return <DeviceSplit phone={<DebtScheduleScreen debtId={debtId} />} web={<WebDebtDetailScreen debtId={debtId} tab="schedule" />} />;
}

export function DebtRepaymentsRoute({ debtId, openId }: { debtId: string; openId: string | null }) {
  return <DeviceSplit phone={<DebtRepaymentsScreen debtId={debtId} openId={openId} />} web={<WebDebtDetailScreen debtId={debtId} tab="repayments" />} />;
}
