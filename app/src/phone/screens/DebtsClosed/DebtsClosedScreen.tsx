'use client';

// The closed debts behind the Debts list's closed rows card: paid off,
// forgiven or cancelled, did not happen, archived (each with Restore).
// Newest first.

import { useRouter } from 'next/navigation';
import { useLogic } from '@/src/logic/debtsList/useLogic';
import { showToast } from '@/src/widgets/Toast/Toast';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { CLOSED_TITLE, type ClosedKind } from '@/src/viewmodels/debtsPage';
import { DebtRowLink, TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';

export function DebtsClosedScreen({ kind }: { kind: ClosedKind }) {
  const router = useRouter();
  const { closed, restoreDebt, loading, error } = useLogic();
  const rows = loading || error ? [] : closed(kind);
  return (
    <div className={styles.page}>
      <TopBar title={CLOSED_TITLE[kind]} fallback="/debts" />
      <ScreenState loading={loading} error={error ? 'Could not load your debts.' : null} onRetry={() => router.refresh()} />
      {!loading && !error && rows.length === 0 && <p className={`${styles.label} ${styles.inset}`}>None yet.</p>}
      {rows.length > 0 && (
        <div className={styles.band}>
          {rows.map((r) =>
            kind === 'archived' ? (
              <div key={r.id} className={styles.restoreRow}>
                <DebtRowLink row={r} />
                <button
                  type="button"
                  className={styles.link}
                  onClick={() =>
                    void restoreDebt(r.id).then(
                      () => showToast(`${r.name} is back in your debts`),
                      () => showToast('Could not restore this debt.')
                    )
                  }
                >
                  Restore
                </button>
              </div>
            ) : (
              <DebtRowLink key={r.id} row={r} />
            )
          )}
        </div>
      )}
    </div>
  );
}
