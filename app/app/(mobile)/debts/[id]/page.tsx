import type { Metadata } from 'next';
import { DebtDetailScreen } from '@/src/routes/DebtDetail/DebtDetailScreen';

export const metadata: Metadata = {
  title: 'Debt · Dreda',
};

export default async function DebtDetailPage({ params, searchParams }: PageProps<'/debts/[id]'>) {
  const { id } = await params;
  const { tab } = await searchParams;
  return <DebtDetailScreen debtId={decodeURIComponent(id)} tab={tab === 'schedule' || tab === 'repayments' ? tab : 'overview'} />;
}
