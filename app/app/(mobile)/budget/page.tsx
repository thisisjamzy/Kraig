import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BudgetScreen } from '@/src/routes/Budget/BudgetScreen';

export const metadata: Metadata = {
  title: 'Budget · Dreda',
};

export default function BudgetPage() {
  return (
    <Suspense>
      <BudgetScreen />
    </Suspense>
  );
}
