import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GoalOffers } from '@/src/routes/Goal/GoalScreen';

export const metadata: Metadata = {
  title: 'Turn into goals · Dreda',
};

export default function Page() {
  return (
    <Suspense>
      <GoalOffers />
    </Suspense>
  );
}
