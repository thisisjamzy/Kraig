import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BudgetScreen } from '@/src/routes/Budget/BudgetScreen';

export const metadata: Metadata = {
  title: 'Transfers · Budget · Dreda',
};

export default function BudgetTransfersPage() {
  return (
    <Suspense>
      <BudgetScreen area="transfers" />
    </Suspense>
  );
}
