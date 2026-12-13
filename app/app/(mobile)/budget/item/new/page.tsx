import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ItemForm } from '@/src/routes/Basket/BasketScreen';

export const metadata: Metadata = {
  title: 'New item · Dreda',
};

export default function Page() {
  return (
    <Suspense>
      <ItemForm />
    </Suspense>
  );
}
