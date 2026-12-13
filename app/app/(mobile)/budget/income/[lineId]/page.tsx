import type { Metadata } from 'next';
import { Suspense } from 'react';
import { IncomeLineScreen } from '@/src/routes/IncomeLine/IncomeLineScreen';

export const metadata: Metadata = {
  title: 'Income line · Dreda',
};

export default async function IncomeLinePage({ params }: { params: Promise<{ lineId: string }> }) {
  const { lineId } = await params;
  return (
    <Suspense>
      <IncomeLineScreen lineId={decodeURIComponent(lineId)} />
    </Suspense>
  );
}
