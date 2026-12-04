'use client';

// Import a Money file (/settings/money-import; brief 3 Dec 2026, data
// workflow, Money). Opened from Settings > Data, Budget's Review your
// month and Plan next month, and a basket's Import items.

import { ChevronLeft } from 'lucide-react';
import { useMoneyImport } from '@/src/logic/moneyExchange/useMoneyExchange';
import { MoneyImportFlow } from '@/src/widgets/ImportFlow/MoneyImportFlow';
import { ScreenHeader } from '@/src/widgets/ScreenHeader/ScreenHeader';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import styles from '../ImportData/ImportDataScreen.module.css';

export function MoneyImportScreen() {
  const v = useMoneyImport();
  const back = useGoBack();
  return (
    <div className={styles.page}>
      <ScreenHeader
        left={
          <button type="button" className={styles.backButton} onClick={() => back('/settings/data')} aria-label="Back">
            <ChevronLeft size={18} strokeWidth={2} />
          </button>
        }
        title="Import a Money file"
      />
      <div className={styles.form}>
        <MoneyImportFlow v={v} />
      </div>
    </div>
  );
}
