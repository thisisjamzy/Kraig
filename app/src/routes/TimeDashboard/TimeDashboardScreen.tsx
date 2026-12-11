'use client';

// Two UI lines for this screen (docs/UI-LINES.md). On the phone, Time's
// Home (a page of quick actions) is retired (money planning brief,
// revision 4, 1.1): the menu sheet and the + button replace it, so the
// route goes to Today. The web version stays.

import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { DeviceSplit } from '@/src/shared/device/DeviceSplit';

const WebTimeDashboardScreen = dynamic(() => import('@/src/screens/TimeDashboard/TimeDashboardScreen').then((m) => m.TimeDashboardScreen), { ssr: false });

function ToToday() {
  const router = useRouter();
  useEffect(() => router.replace('/projects'), [router]);
  return null;
}

export function TimeDashboardScreen() {
  return <DeviceSplit phone={<ToToday />} web={<WebTimeDashboardScreen />} />;
}
