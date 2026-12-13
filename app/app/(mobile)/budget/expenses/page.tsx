import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BudgetScreen } from '@/src/routes/Budget/BudgetScreen';

export const metadata: Metadata = {
  title: 'Expenses · Budget · Dreda',
};

export default function BudgetExpensesPage() {
  return (
    <Suspense>
      <BudgetScreen area="expenses" />
    </Suspense>
  );
}
