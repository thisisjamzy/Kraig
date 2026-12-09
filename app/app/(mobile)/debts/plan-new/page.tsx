import type { Metadata } from 'next';
import { PlanDebtRoute } from '@/src/routes/DebtForms/DebtFormRoutes';

export const metadata: Metadata = {
  title: 'Plan a debt · Dreda',
};

export default function PlanDebtPage() {
  return <PlanDebtRoute />;
}
