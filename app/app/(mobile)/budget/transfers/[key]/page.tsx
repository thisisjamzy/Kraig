import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MoveScreen } from '@/src/routes/Move/MoveScreen';

export const metadata: Metadata = {
  title: 'Move money · Dreda',
};

export default async function Page({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return (
    <Suspense>
      <MoveScreen moveKey={decodeURIComponent(key)} />
    </Suspense>
  );
}
