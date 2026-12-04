'use client';

// Today's prompt for Plan your week (brief 3 Dec 2026, data workflow, 6.1):
// "Import your plan" from the export until the import is done (it opens
// step 3), otherwise "Plan next week" from Friday to Sunday.

import Link from 'next/link';
import { useMemo } from 'react';
import { useLatestTimeExport } from '@/src/logic/planWeek/usePlanWeek';
import { useTimeZone } from '@/src/shared/hooks/useAccountability';
import { localParts } from '@/src/shared/exchange/dateTime';
import { todayPlanPrompt, weekLabel } from '@/src/viewmodels/planWeek';
import s from './PlanWeekCard.module.css';

const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

export function PlanWeekNudge() {
  const { latest, loading } = useLatestTimeExport();
  const timeZone = useTimeZone();
  const today = useMemo(() => localParts(new Date(), timeZone).date, [timeZone]);
  const prompt = loading ? null : todayPlanPrompt(today, latest);
  if (!prompt) return null;
  if (prompt === 'import') {
    return (
      <section className={s.nudge} aria-label="Import your plan">
        <p className={s.nudgeText}>
          <b>Import your plan.</b> When your AI returns the file for {latest?.week ? lowerFirst(weekLabel(latest.week, today)) : 'your week'}, bring it back here.
        </p>
        <Link href="/projects/plan?step=import" className={s.nudgeLink}>
          Import your plan
        </Link>
      </section>
    );
  }
  return (
    <section className={s.nudge} aria-label="Plan your week">
      <p className={s.nudgeText}>
        <b>Plan next week.</b> Export it, plan it with your AI chat, and bring it back.
      </p>
      <Link href="/projects/plan" className={s.nudgeLink}>
        Plan your week
      </Link>
    </section>
  );
}
