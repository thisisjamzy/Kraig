import { notFound } from 'next/navigation';
import { PhonePreview } from '@/src/routes/DebtsPreview/PhonePreview';

// Development only: the phone Debts screens (brief "Debts rebuild",
// Phase 3) on the designs' sample figures, one state per ?screen=.
export default async function DebtsPhonePreviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const { screen } = await searchParams;
  return <PhonePreview screen={typeof screen === 'string' ? screen : 'D01'} />;
}
