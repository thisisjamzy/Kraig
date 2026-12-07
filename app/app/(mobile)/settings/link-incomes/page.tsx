import type { Metadata } from 'next';
import { LinkIncomesScreen } from '@/src/screens/LinkIncomes/LinkIncomesScreen';

export const metadata: Metadata = {
  title: 'Link items to incomes · Dreda',
};

export default function LinkIncomesPage() {
  return <LinkIncomesScreen />;
}
