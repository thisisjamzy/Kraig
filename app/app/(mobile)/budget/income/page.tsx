import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BudgetScreen } from '@/src/routes/Budget/BudgetScreen';

export const metadata: Metadata = {
  title: 'Income · Budget · Dreda',
};

export default function BudgetIncomePage() {
  return (
    <Suspense>
      <BudgetScreen area="income" />
    </Suspense>
  );
}
