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
import { PlannedDebtView } from '@/src/widgets/PlannedDebt/PlannedDebtView';
import { DebtDetailScreen as PhoneDebtDetailScreen } from '@/src/phone/screens/DebtDetail/DebtDetailScreen';

const WebDebtDetailScreen = dynamic(() => import('@/src/screens/DebtDetail/DebtDetailScreen').then((m) => m.DebtDetailScreen), { ssr: false });

export function DebtDetailScreen(props: ComponentProps<typeof PhoneDebtDetailScreen>) {
  // A planned debt (or one that did not happen) has its own page, phone and web alike.
  const { user } = useFirebaseUser();
  const { data: debt, loading } = useFirestoreDoc<FirestoreDebt>(useMemo(() => (user ? debtRef(user.uid, props.debtId) : null), [user, props.debtId]));
  if (!loading && debt && (debt.status === 'planned' || debt.status === 'not_happened')) return <PlannedDebtView debtId={props.debtId} />;
  return <DeviceSplit phone={<PhoneDebtDetailScreen {...props} />} web={<WebDebtDetailScreen {...props} />} />;
}
