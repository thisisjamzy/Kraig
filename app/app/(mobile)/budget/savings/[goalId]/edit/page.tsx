import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GoalForm } from '@/src/routes/Goal/GoalScreen';

export const metadata: Metadata = {
  title: 'Edit goal · Dreda',
};

export default async function Page({ params }: { params: Promise<{ goalId: string }> }) {
  const { goalId } = await params;
  return (
    <Suspense>
      <GoalForm goalId={decodeURIComponent(goalId)} />
    </Suspense>
  );
}
