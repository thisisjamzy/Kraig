'use client';

// "Paid from" (brief "income links", 7 Dec 2026, 2.1): which income lines
// pay for a basket item. A picker of the income lines active that month,
// grouped by income basket (name, kind tag, expected amount and wallet,
// and what is still not planned on it), then "Split between incomes" and
// "Not linked". A split lists one row per income with its amount; typing
// "5%" shows the amount it makes before saving, and only the amount is
// kept. When the line's wallet is not the item's, a one-line note says a
// transfer will be planned.

import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { FieldCard, formFrameStyles as ff } from '@/src/widgets/FormFrame/FormFrame';
import { percentToAmount, unlinkedPart, fillShares, fundingOverLine, lineRoom, type FundingShare } from '@/src/shared/budget/funding';
import { IncomePicker, type IncomeChoice } from './IncomePicker';
import type { FundingEntry } from '@/src/shared/firestore/types';
import type { FundingLineOption } from '@/src/shared/hooks/useFundingLines';
import styles from './Funding.module.css';

const SPLIT = '__split';
const money = (n: number) => Math.round(n).toLocaleString('en-US');

export function PaidFromField({
  value,
  onChange,
  lines,
  walletName,
  accountId,
  planned,
  current = [],
  exempt = false,
  label = 'Paid from',
}: {
  value: FundingEntry[];
  onChange: (next: FundingEntry[]) => void;
  lines: FundingLineOption[];
  /** Unused since the picker lists lines without groups; kept for callers. */
  groups?: { label: string; options: { value: string; label: string }[] }[];
  walletName: (id: string | null) => string | null;
  /** The item's wallet, for the transfer note. */
  accountId: string | null;
  /** The item's plan for the month, for a split's gap. */
  planned: number;
  /** What the item takes from each line now (already counted as planned). */
  current?: FundingShare[];
  /** The line's "whatever is left" item: it always fits. */
  exempt?: boolean;
  label?: string;
}) {
  const [splitOpen, setSplitOpen] = useState(value.length > 1 || (value.length === 1 && value[0].amount !== null));
  // The text typed in each split row (a percentage stays visible until the next change).
  const [texts, setTexts] = useState<string[]>(() => value.map((e) => (e.amount === null ? '' : String(e.amount))));
  const lineOf = (id: string) => lines.find((l) => l.lineId === id);
  const split = splitOpen;
  const selected = split ? SPLIT : (value[0]?.lineId ?? '');
  // Every income line active this month, by name, with what it still has unplanned.
  const roomOf = (id: string) => {
    const l = lineOf(id);
    return l && l.active ? lineRoom(l.free, current.find((c) => c.lineId === id)?.amount ?? 0) : 0;
  };
  const lineChoices = (need: number): IncomeChoice[] =>
    lines
      .filter((l) => l.active || value.some((e) => e.lineId === l.lineId))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((l) => {
        const left = roomOf(l.lineId);
        return { value: l.lineId, name: l.name, left, disabledWhy: !exempt && need > left + 0.5 ? (left > 0.5 ? `Only ${money(left)} left unplanned` : 'Nothing left unplanned') : null };
      });
  const nameOf = (id: string) => lineOf(id)?.name ?? 'An income line';
  const over = exempt ? null : fundingOverLine(value, planned, lines, current);

  function pick(next: string) {
    if (next === SPLIT) {
      setSplitOpen(true);
      const first = value[0]?.lineId ?? lines.find((l) => l.active)?.lineId ?? '';
      const entries = first ? [{ lineId: first, amount: null }] : [];
      setTexts(entries.map(() => ''));
      onChange(entries);
      return;
    }
    setSplitOpen(false);
    onChange(next ? [{ lineId: next, amount: null }] : []);
  }

  function setRow(i: number, patch: { lineId?: string; text?: string }) {
    const nextTexts = [...texts];
    if (patch.text !== undefined) nextTexts[i] = patch.text;
    setTexts(nextTexts);
    onChange(
      value.map((e, j) => {
        if (j !== i) return e;
        const lineId = patch.lineId ?? e.lineId;
        const text = nextTexts[i] ?? '';
        const pct = percentToAmount(text, lineOf(lineId)?.amount ?? 0);
        const amount = text.trim() === '' ? null : pct ? pct.amount : Number(text.replace(/[^0-9.]/g, '')) || 0;
        return { lineId, amount };
      })
    );
  }

  const shares = fillShares(value, planned);
  const gap = unlinkedPart(shares, planned);
  const walletNote = (() => {
    if (!accountId) return null;
    const differs = shares.map((s) => lineOf(s.lineId)).filter((l) => l?.accountId && l.accountId !== accountId);
    if (!differs.length) return null;
    const into = walletName(differs[0]!.accountId);
    return into ? `Arrives in ${into}, paid from ${walletName(accountId) ?? 'another wallet'}. A transfer will be planned.` : null;
  })();

  return (
    <div className={styles.paidFrom}>
      <IncomePicker
        label={label}
        value={selected}
        display={split ? 'Split between incomes' : value[0] ? nameOf(value[0].lineId) : null}
        choices={[...lineChoices(planned), { value: SPLIT, name: 'Split between incomes' }, { value: '', name: 'Not linked' }]}
        onChange={pick}
        placeholder="Not linked"
      />
      {split && (
        <div className={styles.splitRows}>
          {value.map((e, i) => {
            const pct = percentToAmount(texts[i] ?? '', lineOf(e.lineId)?.amount ?? 0);
            return (
              <div key={i} className={styles.splitRow}>
                <IncomePicker label="Income" value={e.lineId} display={e.lineId ? nameOf(e.lineId) : null} choices={lineChoices(0.01)} onChange={(lineId) => setRow(i, { lineId })} placeholder="Choose an income" />
                <FieldCard label="Amount">
                  <input className={ff.input} inputMode="decimal" value={texts[i] ?? ''} placeholder={i === 0 ? 'The rest' : '0 or 5%'} onChange={(ev) => setRow(i, { text: ev.target.value.replace(/[^0-9.,%]/g, '') })} />
                  {pct && <span className={styles.convert}>{pct.note}</span>}
                </FieldCard>
                {value.length > 1 && (
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Remove this income"
                    onClick={() => {
                      setTexts(texts.filter((_, j) => j !== i));
                      onChange(value.filter((_, j) => j !== i));
                    }}
                  >
                    <X size={14} strokeWidth={2.25} />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => {
              const next = lines.find((l) => l.active && !value.some((e) => e.lineId === l.lineId));
              if (!next) return;
              setTexts([...texts, '']);
              onChange([...value, { lineId: next.lineId, amount: 0 }]);
            }}
          >
            <Plus size={14} strokeWidth={2.25} aria-hidden /> Add an income
          </button>
          {gap > 0.5 && <p className={styles.muted}>{money(gap)} not linked</p>}
        </div>
      )}
      {over && <p className={styles.fieldError}>More than the {money(over.room)} left unplanned on {over.name}.</p>}
      {walletNote && <p className={styles.note}>{walletNote}</p>}
    </div>
  );
}
