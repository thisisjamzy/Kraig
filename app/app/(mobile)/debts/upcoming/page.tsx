import type { Metadata } from 'next';
import { DebtsUpcomingRoute } from '@/src/routes/DebtsList/DebtsMoreScreens';

export const metadata: Metadata = {
  title: 'Repayments · Dreda',
};

export default async function DebtsUpcomingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { month } = await searchParams;
  return <DebtsUpcomingRoute month={typeof month === 'string' ? month : null} />;
}
