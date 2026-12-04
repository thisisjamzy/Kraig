'use client';

// Plan your week with its logic, for the time plan page (phone and web).

import { usePlanWeek } from '@/src/logic/planWeek/usePlanWeek';
import { PlanWeekCard } from './PlanWeekCard';

export function PlanWeekSection() {
  const logic = usePlanWeek();
  return <PlanWeekCard logic={logic} />;
}
