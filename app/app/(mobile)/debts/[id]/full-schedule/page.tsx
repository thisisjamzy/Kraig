import type { Metadata } from 'next';
import { DebtScheduleRoute } from '@/src/routes/DebtsList/DebtsMoreScreens';

export const metadata: Metadata = {
  title: 'Full schedule · Dreda',
};

export default async function DebtFullSchedulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DebtScheduleRoute debtId={decodeURIComponent(id)} />;
}
