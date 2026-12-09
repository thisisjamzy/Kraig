import { notFound } from 'next/navigation';
import { DebtsPreview } from './DebtsPreview';

// Development only: the Debts shared components (brief "Debts rebuild",
// Phase 2) on sample data, to check them against docs/screens/debts.
export default function DebtsPreviewPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <DebtsPreview />;
}
