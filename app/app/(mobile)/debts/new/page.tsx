import type { Metadata } from 'next';
import { NewDebtRoute } from '@/src/routes/DebtForms/DebtFormRoutes';

export const metadata: Metadata = {
  title: 'New debt · Dreda',
};

// Phones: the four New debt steps ("Someone owes me" opens with
// ?direction=owed). Wider screens: the web form (it usually opens as a
// side peek instead, src/shared/navigation/debtForms.ts).
export default async function NewDebtPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { direction } = await searchParams;
  return <NewDebtRoute direction={direction === 'owed' ? 'owed' : 'owe'} />;
}
