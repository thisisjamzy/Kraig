import { notFound } from 'next/navigation';
import { WebPreview } from '@/src/routes/DebtsPreview/WebPreview';

// Development only: the web Debts list pages (brief "Debts rebuild",
// Phase 8) on the designs' sample figures, one per ?screen=.
export default async function DebtsWebPreviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const { screen } = await searchParams;
  return (
    <div style={{ padding: '32px 32px 32px 32px', background: 'var(--color-bg-page)', minHeight: '100vh' }}>
      <WebPreview screen={typeof screen === 'string' ? screen : 'W1'} />
    </div>
  );
}
