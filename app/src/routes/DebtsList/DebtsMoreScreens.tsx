'use client';

// See all, Upcoming repayments and the closed lists: phone pages
// (docs/screens/debts/phone D01L, D16). From 768px up they show the web
// Debts page until the web rebuild (brief "Debts rebuild", Phase 8).

import dynamic from 'next/dynamic';
import { DeviceSplit } from '@/src/shared/device/DeviceSplit';
import { DebtsAllScreen } from '@/src/phone/screens/DebtsAll/DebtsAllScreen';
import { DebtsUpcomingScreen } from '@/src/phone/screens/DebtsUpcoming/DebtsUpcomingScreen';
import { DebtsClosedScreen } from '@/src/phone/screens/DebtsClosed/DebtsClosedScreen';
import type { ClosedKind, DebtsTab } from '@/src/viewmodels/debtsPage';

const WebDebtsListScreen = dynamic(() => import('@/src/screens/DebtsList/DebtsListScreen').then((m) => m.DebtsListScreen), { ssr: false });

export function DebtsAllRoute({ tab }: { tab: DebtsTab }) {
  return <DeviceSplit phone={<DebtsAllScreen tab={tab} />} web={<WebDebtsListScreen />} />;
}

export function DebtsUpcomingRoute() {
  return <DeviceSplit phone={<DebtsUpcomingScreen />} web={<WebDebtsListScreen />} />;
}

export function DebtsClosedRoute({ kind }: { kind: ClosedKind }) {
  return <DeviceSplit phone={<DebtsClosedScreen kind={kind} />} web={<WebDebtsListScreen />} />;
}
