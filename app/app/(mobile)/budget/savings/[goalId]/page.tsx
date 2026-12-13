import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GoalScreen } from '@/src/routes/Goal/GoalScreen';

export const metadata: Metadata = {
  title: 'Goal · Dreda',
};

export default async function Page({ params }: { params: Promise<{ goalId: string }> }) {
  const { goalId } = await params;
  return (
    <Suspense>
      <GoalScreen goalId={decodeURIComponent(goalId)} />
    </Suspense>
  );
}
