import type { Metadata } from 'next';
import { PlanDebtForm } from '@/src/forms/PlanDebtForm/PlanDebtForm';

export const metadata: Metadata = {
  title: 'Plan a debt · Dreda',
};

export default function PlanDebtPage() {
  return <PlanDebtForm />;
}
