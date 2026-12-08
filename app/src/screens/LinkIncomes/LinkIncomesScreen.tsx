'use client';

// Link items to incomes (/settings/link-incomes; brief "income links", 7 Dec
// 2026, Part 7). A one-off helper, also offered once from Budget's Funding
// section. For each wallet that receives exactly one recurring income, its
// items are listed, ticked, to link to that income; for a wallet with
// several, the user chooses per item or for all. Nothing is linked until
// confirmed, and links apply from this month onwards.

import { useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { ScreenHeader } from '@/src/widgets/ScreenHeader/ScreenHeader';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import { linkItems } from '@/src/shared/firestore/funding';
import { linkHelperGroups } from '@/src/viewmodels/plans/linkHelper';
import { monthKeyOf } from '@/src/shared/budget/monthBudget';
import { monthTitle } from '@/src/viewmodels/planning';
import { formatAmountValue } from '@/src/widgets/Database/format';
import { showToast } from '@/src/widgets/Toast/Toast';
import page from '../ImportData/ImportDataScreen.module.css';
import styles from '@/src/widgets/Funding/Funding.module.css';

export function LinkIncomesScreen() {
  const back = useGoBack();
  const { user } = useFirebaseUser();
  const month = monthKeyOf(new Date());
  const f = useFundingLines(month);
  const { groups, noWallet, noIncome } = useMemo(
    () =>
      linkHelperGroups(
        f.data.budget.items
          .filter((i) => i.type !== 'Income' && !i.archived)
          .map((i) => ({ bucketId: i.bucketId, bucketName: i.bucketName, itemId: i.itemId, name: i.name, planned: i.planned, accountId: i.accountId, linked: i.funding.length > 0, recurring: i.recurring })),
        f.data.budget.items.filter((i) => i.type === 'Income' && !i.archived).map((i) => ({ lineId: i.itemId, name: i.name, accountId: i.accountId, recurring: i.recurring }))
      ),
    [f.data.budget.items]
  );
  // Per item: the line chosen ('' = leave it). One-income wallets start ticked.
  const [choice, setChoice] = useState<Record<string, string>>({});
  const key = (i: { bucketId: string; itemId: string }) => `${i.bucketId}/${i.itemId}`;
  // Never more than a line has left unplanned (owner, 7 Dec 2026): the
  // proposed ticks stop once the line is used up, and a tick that does not fit is refused.
  const freeOf = (lineId: string) => Math.max(0, f.lines.find((l) => l.lineId === lineId)?.free ?? 0);
  const defaults = useMemo(() => {
    const out: Record<string, string> = {};
    for (const g of groups) {
      if (!g.proposed) continue;
      let left = Math.max(0, f.lines.find((l) => l.lineId === g.proposed)?.free ?? 0);
      for (const i of g.items) {
        if (i.planned <= left + 0.5) {
          out[key(i)] = g.proposed;
          left -= i.planned;
        }
      }
    }
    return out;
  }, [groups, f.lines]);
  const chosen = (_g: (typeof groups)[number], i: (typeof groups)[number]['items'][number]) => choice[key(i)] ?? defaults[key(i)] ?? '';
  const picks = groups.flatMap((g) => g.items.filter((i) => chosen(g, i)).map((i) => ({ item: i, lineId: chosen(g, i) })));
  const usedOn = (lineId: string) => picks.filter((p) => p.lineId === lineId).reduce((sum, p) => sum + p.item.planned, 0);
  const fits = (lineId: string, amount: number) => usedOn(lineId) + amount <= freeOf(lineId) + 0.5;
  const overLine = [...new Set(picks.map((p) => p.lineId))].find((id) => usedOn(id) > freeOf(id) + 0.5);
  const [busy, setBusy] = useState(false);
  const fmt = (n: number) => formatAmountValue(n);

  async function confirm() {
    if (!user || !picks.length) return;
    setBusy(true);
    try {
      await linkItems(
        user.uid,
        month,
        picks.map((p) => ({ bucketId: p.item.bucketId, itemId: p.item.itemId, recurring: p.item.recurring, entries: [{ lineId: p.lineId, amount: null }] })),
        'future'
      );
      showToast(`${picks.length} ${picks.length === 1 ? 'item is' : 'items are'} now linked to an income`);
      back('/budget');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not link those items.');
      setBusy(false);
    }
  }

  return (
    <div className={page.page}>
      <ScreenHeader
        left={
          <button type="button" className={page.backButton} onClick={() => back('/settings/tools')} aria-label="Back">
            <ChevronLeft size={18} strokeWidth={2} />
          </button>
        }
        title="Link items to incomes"
      />
      <div className={page.form}>
        <ScreenState loading={f.loading} />
        {!f.loading && (
          <div className={styles.section}>
            <p className={styles.sentence}>
              Each item is linked to the income that pays for it, from {monthTitle(month)} onwards. Earlier months stay as they were. Nothing is linked until you confirm.
            </p>
            {!groups.length && <p className={styles.muted}>Nothing to suggest: every item is linked, or no wallet receives a repeating income.</p>}
            {groups.map((g) => (
              <section key={g.walletId} className={styles.section}>
                <h2 className={styles.title}>
                  {f.walletName(g.walletId) ?? 'A wallet'} · {g.proposed ? `receives ${g.lines[0].name}` : `receives ${g.lines.map((l) => l.name).join(', ')}`}
                </h2>
                {!g.proposed && (
                  <label className={styles.fund}>
                    <span className={styles.fundLabel}>For all of these</span>
                    <select
                      className={styles.select}
                      value=""
                      onChange={(e) => setChoice((c) => ({ ...c, ...Object.fromEntries(g.items.map((i) => [key(i), e.target.value])) }))}
                      aria-label={`Link every item paid from ${f.walletName(g.walletId) ?? 'this wallet'}`}
                    >
                      <option value="">Choose an income</option>
                      {g.lines.map((l) => (
                        <option key={l.lineId} value={l.lineId}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className={styles.pickList} style={{ maxHeight: 'none' }}>
                  {g.items.map((i) => (
                    <div key={key(i)} className={styles.pickRow}>
                      {g.proposed ? (
                        <input type="checkbox" checked={Boolean(chosen(g, i))} disabled={!chosen(g, i) && !fits(g.proposed!, i.planned)} onChange={(e) => setChoice((c) => ({ ...c, [key(i)]: e.target.checked ? g.proposed! : '' }))} aria-label={`Link ${i.name} to ${g.lines[0].name}`} />
                      ) : (
                        <select className={styles.select} value={chosen(g, i)} onChange={(e) => setChoice((c) => ({ ...c, [key(i)]: e.target.value }))} aria-label={`Income for ${i.name}`}>
                          <option value="">Leave it</option>
                          {g.lines.map((l) => (
                            <option key={l.lineId} value={l.lineId} disabled={chosen(g, i) !== l.lineId && !fits(l.lineId, i.planned)}>
                              {l.name} · {fmt(Math.max(0, freeOf(l.lineId) - usedOn(l.lineId)))} left
                            </option>
                          ))}
                        </select>
                      )}
                      <span>
                        {i.name} <span className={styles.pickMeta}>· {i.bucketName}</span>
                      </span>
                      <span className={styles.useAmount}>{fmt(i.planned)}</span>
                    </div>
                  ))}
                </div>
              </section>
            ))}
            {(noWallet > 0 || noIncome > 0) && (
              <p className={styles.muted}>
                {noWallet > 0 ? `${noWallet} ${noWallet === 1 ? 'item has' : 'items have'} no wallet. ` : ''}
                {noIncome > 0 ? `${noIncome} ${noIncome === 1 ? 'item is' : 'items are'} paid from a wallet no repeating income arrives in. ` : ''}
                Link those from each item&apos;s Paid from.
              </p>
            )}
            {overLine && <p className={styles.fieldError}>More is ticked for {f.nameOf(overLine)} than it has left unplanned. Untick some items.</p>}
            <div className={styles.actionsRow}>
              <button type="button" className={styles.button} data-primary disabled={busy || !picks.length || Boolean(overLine)} onClick={() => void confirm()}>
                {busy ? 'Linking…' : `Link ${picks.length} ${picks.length === 1 ? 'item' : 'items'}`}
              </button>
              <button type="button" className={styles.button} disabled={busy} onClick={() => back('/settings/tools')}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
