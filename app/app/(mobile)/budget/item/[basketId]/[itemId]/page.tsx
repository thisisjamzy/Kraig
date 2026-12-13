import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ItemScreen } from '@/src/routes/Basket/BasketScreen';

export const metadata: Metadata = {
  title: 'Item · Dreda',
};

export default async function Page({ params }: { params: Promise<{ basketId: string; itemId: string }> }) {
  const { basketId, itemId } = await params;
  return (
    <Suspense>
      <ItemScreen basketId={decodeURIComponent(basketId)} itemId={decodeURIComponent(itemId)} />
    </Suspense>
  );
}
