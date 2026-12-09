import type { Metadata } from 'next';
import { DebtsUpcomingRoute } from '@/src/routes/DebtsList/DebtsMoreScreens';

export const metadata: Metadata = {
  title: 'Upcoming repayments · Dreda',
};

export default function DebtsUpcomingPage() {
  return <DebtsUpcomingRoute />;
}
