'use client';

// Two UI lines for this screen (docs/UI-LINES.md): the phone version under
// 768px, the web version from 768px up, loaded only on wide screens.

import dynamic from 'next/dynamic';
import type { ComponentProps } from 'react';
import { useMemo } from 'react';
import { DeviceSplit } from '@/src/shared/device/DeviceSplit';
import { useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { debtRef } from '@/src/shared/firestore/refs';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import type { FirestoreDebt } from '@/src/shared/firestore/types';
import { DebtDetailScreen as PhoneDebtDetailScreen } from '@/src/phone/screens/DebtDetail/DebtDetailScreen';
import { PlannedDebtScreen } from '@/src/phone/screens/PlannedDebt/PlannedDebtScreen';

const WebPlannedDebt = dynamic(() => import('./WebDetail').then((m) => m.WebPlannedDebt), { ssr: false });
const WebDebtDetail = dynamic(() => import('./WebDetail').then((m) => m.WebDebtDetail), { ssr: false });

export function DebtDetailScreen({ tab, ...props }: ComponentProps<typeof PhoneDebtDetailScreen> & { /** Web: Overview, Schedule or Repayments (?tab=). */ tab?: 'overview' | 'schedule' | 'repayments' }) {
  // A planned debt (or one that did not happen) has its own page: D09 on a
  // phone (Phase 6), W3 from 768px up (Phase 8).
  const { user } = useFirebaseUser();
  const { data: debt, loading } = useFirestoreDoc<FirestoreDebt>(useMemo(() => (user ? debtRef(user.uid, props.debtId) : null), [user, props.debtId]));
  if (!loading && debt && (debt.status === 'planned' || debt.status === 'not_happened')) return <DeviceSplit phone={<PlannedDebtScreen debtId={props.debtId} />} web={<WebPlannedDebt debtId={props.debtId} />} />;
  return <DeviceSplit phone={<PhoneDebtDetailScreen {...props} />} web={<WebDebtDetail debtId={props.debtId} tab={tab} />} />;
}
