import type { Metadata } from 'next';
import { DebtsClosedRoute } from '@/src/routes/DebtsList/DebtsMoreScreens';

export const metadata: Metadata = {
  title: 'Closed debts · Dreda',
};

export default async function DebtsClosedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { kind } = await searchParams;
  return <DebtsClosedRoute kind={kind === 'paid' || kind === 'settled' || kind === 'not_happened' || kind === 'archived' ? kind : null} />;
}
