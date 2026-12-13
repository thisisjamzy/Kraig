'use client';

// Budget (money planning brief, revision 4, section 2). On a phone: the
// Overview and the four area pages. Old links to the Planning tabs
// (?tab=payments, ?tab=history) still open them. Wide screens show W1;
// the area pages there use the same Budget page, ?area= picks the tab.

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { DeviceSplit } from '@/src/shared/device/DeviceSplit';
import { BudgetPage } from '@/src/phone/screens/Budget/BudgetPages';
import { PlanningScreen as PhonePlanningScreen } from '@/src/phone/screens/Planning/PlanningScreen';
import type { BudgetArea } from '@/src/viewmodels/budgetPages';

const BudgetWebScreen = dynamic(() => import('@/src/screens/BudgetWeb/BudgetWebScreen').then((m) => m.BudgetWebScreen), { ssr: false });

export function BudgetScreen({ area = 'overview' }: { area?: BudgetArea | 'overview' }) {
  const tab = useSearchParams().get('tab');
  const phone = area === 'overview' && (tab === 'payments' || tab === 'history') ? <PhonePlanningScreen /> : <BudgetPage area={area} />;
  return <DeviceSplit phone={phone} web={area === 'overview' ? <BudgetWebScreen /> : <BudgetPage area={area} />} />;
}
