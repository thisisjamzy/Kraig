import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BudgetScreen } from '@/src/routes/Budget/BudgetScreen';

export const metadata: Metadata = {
  title: 'Savings · Budget · Dreda',
};

export default function BudgetSavingsPage() {
  return (
    <Suspense>
      <BudgetScreen area="savings" />
    </Suspense>
  );
}
