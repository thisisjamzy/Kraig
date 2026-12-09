import type { Metadata } from 'next';
import { DebtRepaymentsRoute } from '@/src/routes/DebtsList/DebtsMoreScreens';

export const metadata: Metadata = {
  title: 'All repayments · Dreda',
};

export default async function DebtRepaymentsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const { open } = await searchParams;
  return <DebtRepaymentsRoute debtId={decodeURIComponent(id)} openId={typeof open === 'string' ? open : null} />;
}
