'use client';

// Savings goals (money planning brief, revision 4, 4.3). The phone layout
// on every width for now: the brief has no wide design for B7, B8 or B14.

import { GoalScreen as PhoneGoal } from '@/src/phone/screens/Goal/GoalScreen';
import { GoalForm as PhoneGoalForm } from '@/src/phone/screens/Goal/GoalForm';
import { GoalOffers as PhoneGoalOffers } from '@/src/phone/screens/Goal/GoalOffers';

export function GoalScreen({ goalId }: { goalId: string }) {
  return <PhoneGoal goalId={goalId} />;
}

export function GoalForm({ goalId }: { goalId?: string }) {
  return <PhoneGoalForm goalId={goalId} />;
}

export function GoalOffers() {
  return <PhoneGoalOffers />;
}
