import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BasketScreen } from '@/src/routes/Basket/BasketScreen';

export const metadata: Metadata = {
  title: 'Basket · Dreda',
};

export default async function Page({ params }: { params: Promise<{ basketId: string }> }) {
  const { basketId } = await params;
  return (
    <Suspense>
      <BasketScreen basketId={decodeURIComponent(basketId)} />
    </Suspense>
  );
}
