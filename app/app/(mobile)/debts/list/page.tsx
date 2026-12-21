import type { Metadata } from 'next';
import { DebtsAllRoute } from '@/src/routes/DebtsList/DebtsMoreScreens';

export const metadata: Metadata = {
  title: 'Your debts · Dreda',
};

export default async function DebtsAllPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab } = await searchParams;
  return <DebtsAllRoute tab={tab === 'owed' || tab === 'planned' || tab === 'paid' ? tab : 'owe'} />;
}
