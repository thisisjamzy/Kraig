import { notFound } from 'next/navigation';
import { MoneyPlanningPreview } from '@/src/routes/MoneyPlanningPreview/Preview';

// Development only: Phase 1 of the money planning brief on the sample month.
export default async function MoneyPlanningPreviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const { screen } = await searchParams;
  return <MoneyPlanningPreview screen={typeof screen === 'string' ? screen : 'overview'} />;
}
