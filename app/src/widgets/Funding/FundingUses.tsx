'use client';

// The income line panel's "What this pays for" (brief "income links", 7 Dec
// 2026, 2.3), also a planned debt's "What this money is for":
//   - the header: expected amount, date and wallet, and received so far;
//   - the linked items, basket before item, with each one's amount for the
//     month, the "whatever is left" item last;
//   - Add uses: every basket's items that month with checkboxes, to link
//     them in one go (one linked to another income offers Move here or
//     Split);
//   - the totals sentence, a warning when over-planned, and the split by
//     type with a thin stacked bar (the only place percentages show);
//   - a "Planned against actual" tab (incomeLedger).
// Link changes ask "From <month> onwards" or "Just <month>".

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { X } from 'lucide-react';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import { useIncomeLedger } from '@/src/shared/hooks/useIncomeLedger';
import { fundingSentence, percentToAmount, storedFundingIn, typeSplit, withLine, type LinkScope } from '@/src/shared/budget/funding';
import { linkItems, setRemainderItem } from '@/src/shared/firestore/funding';
import { formatAmountValue } from '@/src/widgets/Database/format';
import { showToast } from '@/src/widgets/Toast/Toast';
import { monthTitle } from '@/src/viewmodels/planning';
import type { FundingEntry } from '@/src/shared/firestore/types';
import styles from './Funding.module.css';

const shortDay = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function FundingUses({
  lineId,
  month,
  title = 'What this pays for',
}: {
  lineId: string;
  month: string;
  title?: string;
  /** Kept for older callers. */
  words?: { lead?: string };
}) {
  const { user } = useFirebaseUser();
  const f = useFundingLines(month);
  const { ledger } = useIncomeLedger(month);
  const search = useSearchParams();
  const [tab, setTab] = useState<'plan' | 'actual'>(search?.get('tab') === 'actual' ? 'actual' : 'plan');
  const [adding, setAdding] = useState(false);
  const [unlinking, setUnlinking] = useState<{ bucketId: string; itemId: string } | null>(null);
  const row = f.view.rows.find((r) => r.lineId === lineId) ?? null;
  const option = f.lines.find((l) => l.lineId === lineId) ?? null;
  const lineName = f.nameOf(lineId) ?? 'This income';
  const fmt = (n: number) => formatAmountValue(n);
  const entry = ledger.lines.find((l) => l.lineId === lineId) ?? null;

  if (f.loading) return null;
  const expected = row?.expected ?? option?.amount ?? 0;
  const assigned = row?.assigned ?? 0;
  const sentence = fundingSentence({ expected, assigned }, fmt);
  const wallet = f.walletName(option?.accountId ?? null);
  // Linked items grouped by basket.
  const byBasket = new Map<string, { bucketId: string; bucketName: string; uses: NonNullable<typeof row>['uses'] }>();
  for (const u of row?.uses ?? []) {
    const g = byBasket.get(u.bucketId) ?? { bucketId: u.bucketId, bucketName: u.bucketName, uses: [] };
    g.uses.push(u);
    byBasket.set(u.bucketId, g);
  }
  const remainderUse = row?.uses.find((u) => u.remainder) ?? null;
  const groups = [...byBasket.values()].map((g) => ({ ...g, uses: g.uses.filter((u) => !u.remainder) })).filter((g) => g.uses.length);
  const split = row ? typeSplit(row) : [];

  async function unlink(bucketId: string, itemId: string, scope: LinkScope) {
    if (!user) return;
    const raw = f.itemsById.get(itemId);
    const entry = f.data.budget.items.find((i) => i.itemId === itemId && i.bucketId === bucketId);
    if (!raw) return;
    const entries = storedFundingIn(raw, month, f.bucketsById.get(bucketId)).filter((e) => e.lineId !== lineId);
    try {
      if (row?.remainderItemId === itemId && option) await setRemainderItem(user.uid, option.bucketId, lineId, null);
      await linkItems(user.uid, month, [{ bucketId, itemId, recurring: entry?.recurring ?? false, entries }], scope);
      showToast(`${raw.name} is no longer paid from ${lineName}`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not change that.');
    } finally {
      setUnlinking(null);
    }
  }

  return (
    <section className={styles.section} aria-label={title}>
      <h3 className={styles.title}>{title}</h3>
      <p className={styles.sentence}>
        {fmt(expected)} expected{option?.due ? `, ${shortDay(option.due)}` : ''}
        {wallet ? `, into ${wallet}` : ''}. {row && row.received > 0.004 ? `${fmt(row.received)} received so far.` : 'Nothing received yet.'}
      </p>
      <div className={styles.tabs} role="tablist">
        <button type="button" role="tab" className={styles.tab} aria-selected={tab === 'plan'} onClick={() => setTab('plan')}>
          What this pays for
        </button>
        <button type="button" role="tab" className={styles.tab} aria-selected={tab === 'actual'} onClick={() => setTab('actual')}>
          Planned against actual
        </button>
      </div>

      {tab === 'plan' ? (
        <>
          {groups.length || remainderUse ? (
            <>
              {groups.map((g) => (
                <div key={g.bucketId}>
                  <p className={styles.basketHead}>
                    <Link className={styles.useName} href={`/budget/basket/${g.bucketId}?month=${month}`}>
                      {g.bucketName}
                    </Link>
                  </p>
                  <ul className={styles.uses}>
                    {g.uses.map((u) => (
                      <li key={u.itemId}>
                        <Link className={styles.useName} href={`/budget/item/${u.bucketId}/${u.itemId}?month=${month}`}>
                          {u.name}
                          {u.split ? <span className={styles.pickMeta}> · split</span> : null}
                        </Link>
                        <span className={styles.useAmount}>
                          {fmt(u.amount)}{' '}
                          <button type="button" className={styles.linkButton} aria-label={`Unlink ${u.name}`} onClick={() => setUnlinking({ bucketId: u.bucketId, itemId: u.itemId })}>
                            <X size={12} strokeWidth={2.25} />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {remainderUse && (
                <ul className={styles.uses}>
                  <li>
                    <Link className={styles.useName} href={`/budget/item/${remainderUse.bucketId}/${remainderUse.itemId}?month=${month}`}>
                      {remainderUse.bucketName}: {remainderUse.name}
                    </Link>
                    <span className={styles.useAmount}>
                      <span className={styles.tag}>Whatever is left</span> {fmt(remainderUse.amount)}
                    </span>
                  </li>
                </ul>
              )}
            </>
          ) : (
            <p className={styles.muted}>Nothing is paid from {lineName} in {monthTitle(month)} yet.</p>
          )}
          {unlinking && (
            <div className={styles.actionsRow}>
              <span className={styles.note}>Unlink it:</span>
              <button type="button" className={styles.button} data-primary onClick={() => void unlink(unlinking.bucketId, unlinking.itemId, 'future')}>
                From {monthTitle(month)} onwards
              </button>
              <button type="button" className={styles.button} onClick={() => void unlink(unlinking.bucketId, unlinking.itemId, 'month')}>
                Just {monthTitle(month)}
              </button>
              <button type="button" className={styles.button} onClick={() => setUnlinking(null)}>
                Cancel
              </button>
            </div>
          )}

          <p className={styles.sentence}>{sentence.text}</p>
          {sentence.warning && <p className={styles.warning}>{sentence.warning}</p>}

          {row && expected > 0 && (
            <>
              <div className={styles.stack} aria-hidden>
                {split.map((s) => (
                  <span key={s.key} data-key={s.key} style={{ width: `${s.percent}%` }} />
                ))}
              </div>
              <dl className={styles.splitTable}>
                {split.map((s) => (
                  <div key={s.key} style={{ display: 'contents' }}>
                    <span className={styles.dot} data-key={s.key} aria-hidden />
                    <dt>{s.label}</dt>
                    <dd className={styles.figure}>{fmt(s.amount)}</dd>
                    <dd className={styles.figure}>{s.percent}%</dd>
                  </div>
                ))}
              </dl>
            </>
          )}

          <RemainderChoice lineId={lineId} month={month} f={f} row={row} />

          {adding ? (
            <AddUses lineId={lineId} lineName={lineName} month={month} onDone={() => setAdding(false)} />
          ) : (
            <div className={styles.actionsRow}>
              <button type="button" className={styles.button} onClick={() => setAdding(true)}>
                Add uses
              </button>
            </div>
          )}
        </>
      ) : (
        <PlannedAgainstActual entry={entry} fmt={fmt} month={month} />
      )}
    </section>
  );
}

function PlannedAgainstActual({ entry, fmt, month }: { entry: ReturnType<typeof useIncomeLedger>['ledger']['lines'][number] | null; fmt: (n: number) => string; month: string }) {
  if (!entry) return <p className={styles.muted}>This income has no line in {monthTitle(month)}.</p>;
  return (
    <>
      <ul className={styles.uses}>
        {entry.plannedUses.map((u) => (
          <li key={u.itemId}>
            <span className={styles.useName}>{u.name}</span>
            <span className={styles.useAmount}>
              {fmt(u.spent)} of {fmt(u.planned)}
            </span>
          </li>
        ))}
      </ul>
      {entry.unplannedUses.length > 0 && (
        <>
          <p className={styles.basketHead}>Unplanned spending from it</p>
          <ul className={styles.uses}>
            {entry.unplannedUses.map((u) => (
              <li key={u.transactionId}>
                <Link className={styles.useName} href={`/transactions/${u.transactionId}`}>
                  {u.description}
                </Link>
                <span className={styles.useAmount}>{fmt(u.amount)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {entry.movedOut > 0.004 && <p className={styles.sentence}>Moved out: {fmt(entry.movedOut)}</p>}
      <p className={styles.sentence}>
        {fmt(entry.received)} received. {fmt(Math.max(0, entry.left))} left.
      </p>
      {entry.deviations.length > 0 ? (
        <ul className={styles.uses}>
          {entry.deviations.map((d, i) => (
            <li key={i}>
              <span className={d.kind === 'short' || d.kind === 'unplanned_spend' ? styles.warning : styles.sentence}>{d.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>{entry.tracked ? 'Going as planned.' : 'Nothing is linked to it this month, so there is nothing to compare.'}</p>
      )}
    </>
  );
}

/** "Whatever is left goes to": one linked item, or none. */
function RemainderChoice({ lineId, month, f, row }: { lineId: string; month: string; f: ReturnType<typeof useFundingLines>; row: ReturnType<typeof useFundingLines>['view']['rows'][number] | null }) {
  const { user } = useFirebaseUser();
  const option = f.lines.find((l) => l.lineId === lineId);
  if (!row || !option || !row.uses.length) return null;
  const candidates = row.uses.filter((u) => !u.split || u.remainder);
  return (
    <label className={styles.fund}>
      <span className={styles.fundLabel}>Whatever is left goes to</span>
      <select
        className={styles.select}
        value={row.remainderItemId ?? ''}
        onChange={async (e) => {
          if (!user) return;
          try {
            await setRemainderItem(user.uid, option.bucketId, lineId, e.target.value || null);
            showToast(e.target.value ? 'Saved. It now gets whatever is left.' : 'Saved.');
          } catch (error) {
            showToast(error instanceof Error ? error.message : 'Could not change that.');
          }
        }}
        aria-label={`Whatever is left of ${option.name} in ${monthTitle(month)}`}
      >
        <option value="">No one item</option>
        {candidates.map((u) => (
          <option key={u.itemId} value={u.itemId}>
            {u.bucketName}: {u.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Add uses: the month's items in every basket, with checkboxes. An item
 * linked to another income shows it ("Paid from Salary") and offers Move
 * here or Split (with an amount, or a percentage of this income).
 */
export function AddUses({
  lineId,
  lineName,
  month,
  onDone,
  confirmLabel,
  onPicked,
}: {
  lineId: string;
  lineName: string;
  month: string;
  onDone: () => void;
  confirmLabel?: string;
  /** Instead of saving, hand the picks over (a planned debt not created yet). */
  onPicked?: (picks: { bucketId: string; itemId: string }[]) => void;
}) {
  const { user } = useFirebaseUser();
  const f = useFundingLines(month);
  const [ticked, setTicked] = useState<Record<string, { how: 'link' | 'move' | 'split'; text: string }>>({});
  const [busy, setBusy] = useState(false);
  const expected = f.lines.find((l) => l.lineId === lineId)?.amount ?? 0;
  const candidates = useMemo(
    () =>
      f.data.budget.items
        .filter((i) => i.type !== 'Income' && !i.archived && !i.funding.some((s) => s.lineId === lineId))
        .sort((a, b) => a.bucketName.localeCompare(b.bucketName) || a.name.localeCompare(b.name)),
    [f.data.budget.items, lineId]
  );
  const key = (i: { bucketId: string; itemId: string }) => `${i.bucketId}/${i.itemId}`;
  const picks = candidates.filter((i) => ticked[key(i)]);
  const fmt = (n: number) => formatAmountValue(n);
  // Never more than the income has left unplanned (owner, 7 Dec 2026).
  const takeOf = (i: (typeof candidates)[number]) => {
    const t = ticked[key(i)];
    if (t?.how !== 'split') return i.planned;
    const pct = percentToAmount(t.text, expected);
    return pct ? pct.amount : Number(t.text.replace(/[^0-9.]/g, '')) || 0;
  };
  const freeNow = onPicked ? expected : Math.max(0, f.lines.find((l) => l.lineId === lineId)?.free ?? 0);
  const used = picks.reduce((sum, i) => sum + takeOf(i), 0);
  const leftNow = freeNow - used;

  async function save(scope: LinkScope) {
    if (onPicked) {
      onPicked(picks.map((i) => ({ bucketId: i.bucketId, itemId: i.itemId })));
      onDone();
      return;
    }
    if (!user || !picks.length) return;
    setBusy(true);
    try {
      await linkItems(
        user.uid,
        month,
        picks.map((i) => {
          const t = ticked[key(i)];
          const raw = f.itemsById.get(i.itemId) ?? {};
          const now: FundingEntry[] = storedFundingIn(raw, month, f.bucketsById.get(i.bucketId));
          const pct = percentToAmount(t.text, expected);
          const amount = t.how === 'split' ? (pct ? pct.amount : Number(t.text.replace(/[^0-9.]/g, '')) || 0) : null;
          return { bucketId: i.bucketId, itemId: i.itemId, recurring: i.recurring, entries: withLine(now, lineId, now.length ? t.how : 'link', amount) };
        }),
        scope
      );
      showToast(`${picks.length} ${picks.length === 1 ? 'item is' : 'items are'} now paid from ${lineName}`);
      onDone();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not link those items.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.section}>
      <p className={styles.basketHead}>Choose what {lineName} pays for in {monthTitle(month)}. {fmt(Math.max(0, leftNow))} left unplanned.</p>
      <div className={styles.pickList}>
        {candidates.length === 0 && <p className={styles.muted}>Every item this month is already paid from it.</p>}
        {candidates.map((i, idx) => {
          const k = key(i);
          const t = ticked[k];
          const other = i.funding.length ? i.funding.map((s) => f.nameOf(s.lineId)).join(' and ') : null;
          const head = idx === 0 || candidates[idx - 1].bucketName !== i.bucketName ? i.bucketName : null;
          const pct = t?.how === 'split' ? percentToAmount(t.text, expected) : null;
          return (
            <div key={k}>
              {head && <p className={styles.basketHead}>{head}</p>}
              <label className={styles.pickRow}>
                <input
                  type="checkbox"
                  checked={Boolean(t)}
                  disabled={!t && i.planned > leftNow + 0.5 && !other}
                  onChange={(e) => setTicked((cur) => {
                    const next = { ...cur };
                    if (e.target.checked) next[k] = { how: other ? 'move' : 'link', text: '' };
                    else delete next[k];
                    return next;
                  })}
                />
                <span>
                  {i.name}
                  {other && <span className={styles.pickMeta}> · Paid from {other}</span>}
                </span>
                <span className={styles.useAmount}>{fmt(i.planned)}</span>
              </label>
              {!t && !other && i.planned > leftNow + 0.5 && <p className={styles.convert} style={{ paddingLeft: 28 }}>More than the {fmt(Math.max(0, leftNow))} left unplanned</p>}
              {t && other && !onPicked && (
                <div className={styles.actionsRow} style={{ paddingLeft: 28 }}>
                  <select className={styles.select} value={t.how} onChange={(e) => setTicked((cur) => ({ ...cur, [k]: { ...t, how: e.target.value as 'move' | 'split' } }))} aria-label={`How ${i.name} is paid`}>
                    <option value="move">Move here</option>
                    <option value="split">Split</option>
                  </select>
                  {t.how === 'split' && (
                    <input className={styles.select} inputMode="decimal" placeholder="Amount or 5%" value={t.text} onChange={(e) => setTicked((cur) => ({ ...cur, [k]: { ...t, text: e.target.value.replace(/[^0-9.,%]/g, '') } }))} aria-label={`Amount of ${i.name} from ${lineName}`} />
                  )}
                  {pct && <span className={styles.convert}>{pct.note}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {used > freeNow + 0.5 && <p className={styles.fieldError}>That is {fmt(used - freeNow)} more than {lineName} has left unplanned. Untick an item or split it.</p>}
      <div className={styles.actionsRow}>
        {onPicked ? (
          <button type="button" className={styles.button} data-primary disabled={busy} onClick={() => void save('future')}>
            {confirmLabel ?? `Link ${picks.length || ''} ${picks.length === 1 ? 'item' : 'items'}`.replace('  ', ' ')}
          </button>
        ) : (
          <>
            <button type="button" className={styles.button} data-primary disabled={busy || !picks.length || used > freeNow + 0.5} onClick={() => void save('future')}>
              Link from {monthTitle(month)} onwards
            </button>
            <button type="button" className={styles.button} disabled={busy || !picks.length || used > freeNow + 0.5} onClick={() => void save('month')}>
              Just {monthTitle(month)}
            </button>
          </>
        )}
        <button type="button" className={styles.button} disabled={busy} onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}
