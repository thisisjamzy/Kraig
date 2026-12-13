import type { Metadata } from 'next';
import { Suspense } from 'react';
import { IncomeLineForm } from '@/src/routes/IncomeLine/IncomeLineScreen';

export const metadata: Metadata = {
  title: 'New income · Dreda',
};

export default function NewIncomeLinePage() {
  return (
    <Suspense>
      <IncomeLineForm />
    </Suspense>
  );
}
