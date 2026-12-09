import type { Metadata } from 'next';
import { DebtPlanRoute } from '@/src/routes/DebtForms/DebtFormRoutes';

export const metadata: Metadata = {
  title: 'Payment plan · Dreda',
};

export default async function EditDebtPlanPage({ params, searchParams }: PageProps<'/debts/[id]/plan'>) {
  const { id } = await params;
  const { next } = await searchParams;
  return <DebtPlanRoute debtId={decodeURIComponent(id)} openNext={next === '1'} />;
}
