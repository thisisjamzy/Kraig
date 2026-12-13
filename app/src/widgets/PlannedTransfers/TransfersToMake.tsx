'use client';

// Payments' moves (money planning brief, revision 4, Appendix A5): at the
// top, "Moves to make", one row per wallet pair whose funding income has
// arrived: from and to wallets with their colours, what is left to move,
// the chosen way's charge, by when, and what it is for. Each opens the
// move's page (B2), where it is recorded or marked paid another way. Moves
// still waiting for their income sit under "Waiting for income".

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { usePlannedTransfers } from '@/src/shared/hooks/usePlannedTransfers';
import type { PairMove } from '@/src/viewmodels/plans/plannedTransfers';
import { andList, moveHref } from '@/src/viewmodels/budgetPages';
import { formatAmountValue } from '@/src/widgets/Database/format';
import styles from './PlannedTransfers.module.css';

const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function purpose(m: PairMove): string {
  const names = [...new Set(m.shares.map((s) => s.name))];
  const lines = [...new Set(m.shares.map((s) => s.lineName))];
  const what = names.length <= 2 ? andList(names) : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
  return `For ${what}, from ${andList(lines)}`;
}

export function TransfersToMake({ month, currency }: { month: string; currency: string }) {
  const t = usePlannedTransfers(month);
  if (t.loading || (!t.toMake.length && !t.waiting.length)) return null;

  const Row = ({ x, waiting }: { x: PairMove; waiting: boolean }) => (
    <li className={styles.row}>
      <span className={styles.wallets}>
        <span className={styles.dot} style={{ background: t.accountColour(x.fromWalletId) ?? undefined }} aria-hidden />
        {t.accountName(x.fromWalletId)}
        <ArrowRight size={14} strokeWidth={2} aria-label="to" />
        <span className={styles.dot} style={{ background: t.accountColour(x.toWalletId) ?? undefined }} aria-hidden />
        {t.accountName(x.toWalletId)}
      </span>
      <span className={styles.amount}>
        {formatAmountValue(x.toGo)} {currency}
        {x.chosen?.known && x.chosen.fee > 0 && <small>+ {formatAmountValue(x.chosen.fee)} charge</small>}
      </span>
      <span className={styles.purpose}>
        {purpose(x)}
        {waiting ? <small>Waiting for {andList([...new Set(x.shares.map((s) => s.lineName))])}</small> : x.needBy && <small>Needed by {day(x.needBy)}</small>}
        {x.moved > 0.004 && <small>{formatAmountValue(x.moved)} already moved</small>}
        {x.chosen && x.chosen.days > 1 && <small>Over {x.chosen.days} days</small>}
      </span>
      {!waiting && (
        <Link className={styles.record} href={moveHref(x)}>
          Move
        </Link>
      )}
    </li>
  );

  return (
    <section className={styles.block} aria-label="Moves to make">
      {t.toMake.length > 0 && (
        <>
          <h2 className={styles.title}>Moves to make · {t.toMake.length}</h2>
          <ul className={styles.list}>
            {t.toMake.map((x) => (
              <Row key={x.key} x={x} waiting={false} />
            ))}
          </ul>
        </>
      )}
      {t.waiting.length > 0 && (
        <>
          <h2 className={styles.title}>Waiting for income · {t.waiting.length}</h2>
          <ul className={styles.list}>
            {t.waiting.map((x) => (
              <Row key={x.key} x={x} waiting />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** One line per move a basket needs this month (the basket page). */
export function BasketTransfers({ month, itemIds, currency }: { month: string; itemIds: Set<string>; currency: string }) {
  const t = usePlannedTransfers(month);
  const mine = t.moves
    .map((m) => ({ m, amount: m.shares.filter((s) => itemIds.has(s.itemId)).reduce((sum, s) => sum + s.amount, 0) }))
    .filter((x) => x.amount > 0.004 && x.m.toGo > 0.004);
  if (!mine.length) return null;
  return (
    <ul className={styles.basketLines} aria-label="Moves this basket needs">
      {mine.map(({ m, amount }) => (
        <li key={m.key}>
          <Link href={moveHref(m)}>
            Move {formatAmountValue(Math.min(amount, m.toGo))} {currency} from {t.accountName(m.fromWalletId)} to {t.accountName(m.toWalletId)}
          </Link>
          {m.needBy ? ` before ${day(m.needBy)}` : ''}
          {m.waiting ? ', once the income arrives' : ''}.
        </li>
      ))}
    </ul>
  );
}
