import type { Metadata } from 'next';
import { MoneyImportScreen } from '@/src/screens/MoneyImport/MoneyImportScreen';

export const metadata: Metadata = {
  title: 'Import a Money file · Dreda',
};

export default function MoneyImportPage() {
  return <MoneyImportScreen />;
}
