import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BasketForm } from '@/src/routes/Basket/BasketScreen';

export const metadata: Metadata = {
  title: 'New basket · Dreda',
};

export default function Page() {
  return (
    <Suspense>
      <BasketForm />
    </Suspense>
  );
}
