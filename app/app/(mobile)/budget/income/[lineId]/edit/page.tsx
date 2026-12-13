import type { Metadata } from 'next';
import { Suspense } from 'react';
import { IncomeLineForm } from '@/src/routes/IncomeLine/IncomeLineScreen';

export const metadata: Metadata = {
  title: 'Edit income · Dreda',
};

export default async function EditIncomeLinePage({ params }: { params: Promise<{ lineId: string }> }) {
  const { lineId } = await params;
  return (
    <Suspense>
      <IncomeLineForm lineId={decodeURIComponent(lineId)} />
    </Suspense>
  );
}
