'use client';

// See all (docs/screens/debts/phone D01L): one tab of Your debts in full,
// with its total and a sort that cycles next payment, amount left, name.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLogic } from '@/src/logic/debtsList/useLogic';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { NEXT_SORT, SORT_WORD, TAB_TITLE, sortedRows, tabSummary, type DebtsSort, type DebtsTab } from '@/src/viewmodels/debtsPage';
import { formatMoney } from '@/src/widgets/Money/Money';
import { DebtRowLink, TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';

export function DebtsAllScreen({ tab }: { tab: DebtsTab }) {
  const router = useRouter();
  const { page, loading, error } = useLogic();
  const [sort, setSort] = useState<DebtsSort>('next');
  const rows = sortedRows(page.tabs[tab], sort);
  return (
    <div className={styles.page}>
      <TopBar title={TAB_TITLE[tab]} fallback="/debts" />
      <ScreenState loading={loading} error={error ? 'Could not load your debts.' : null} onRetry={() => router.refresh()} />
      {!loading && !error && (
        <>
          <div className={styles.sectionHead}>
            <span className={styles.label}>{tabSummary(tab, rows, formatMoney)}</span>
            <button type="button" className={styles.link} onClick={() => setSort(NEXT_SORT[sort])}>
              Sort: {SORT_WORD[sort]}
            </button>
          </div>
          <div className={styles.band}>
            {rows.map((r) => (
              <DebtRowLink key={r.id} row={r} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
