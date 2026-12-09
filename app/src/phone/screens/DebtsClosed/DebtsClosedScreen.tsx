'use client';

// The closed debts behind the Debts list's closed rows card: paid off,
// forgiven or cancelled, did not happen. Newest first.

import { useRouter } from 'next/navigation';
import { useLogic } from '@/src/logic/debtsList/useLogic';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { CLOSED_TITLE, type ClosedKind } from '@/src/viewmodels/debtsPage';
import { DebtRowLink, TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';

export function DebtsClosedScreen({ kind }: { kind: ClosedKind }) {
  const router = useRouter();
  const { closed, loading, error } = useLogic();
  const rows = loading || error ? [] : closed(kind);
  return (
    <div className={styles.page}>
      <TopBar title={CLOSED_TITLE[kind]} fallback="/debts" />
      <ScreenState loading={loading} error={error ? 'Could not load your debts.' : null} onRetry={() => router.refresh()} />
      {!loading && !error && rows.length === 0 && <p className={`${styles.label} ${styles.inset}`}>None yet.</p>}
      {rows.length > 0 && (
        <div className={styles.band}>
          {rows.map((r) => (
            <DebtRowLink key={r.id} row={r} />
          ))}
        </div>
      )}
    </div>
  );
}
