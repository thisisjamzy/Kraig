import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GoalForm } from '@/src/routes/Goal/GoalScreen';

export const metadata: Metadata = {
  title: 'New goal · Dreda',
};

export default function Page() {
  return (
    <Suspense>
      <GoalForm />
    </Suspense>
  );
}
