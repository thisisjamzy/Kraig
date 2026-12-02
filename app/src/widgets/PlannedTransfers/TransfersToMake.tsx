'use client';

// Payments' planned transfers (brief "funding and planned debt", 2.3): at
// the top, "Transfers to make", one row per move whose funding income has
// arrived: from and to wallets with their colours, the amount, the fee,
// "Needed by 1 Dec", what it is for, and "Record transfer" (Add
// transaction as a Transfer, prefilled). Moves still waiting for their
// income sit under "Waiting for income" with the expected date. A row goes
// once recorded transfers cover it. Nothing is recorded from here.

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { usePlannedTransfers } from '@/src/shared/hooks/usePlannedTransfers';
import { transferPurpose, type PlannedTransfer } from '@/src/viewmodels/plans/plannedTransfers';
import { formatAmountValue } from '@/src/widgets/Database/format';
import styles from './PlannedTransfers.module.css';

const day = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function TransfersToMake({ month, currency }: { month: string; currency: string }) {
  const t = usePlannedTransfers(month);
  if (t.loading || (!t.all.length && !t.skipped)) return null;

  const Row = ({ x, waiting }: { x: PlannedTransfer; waiting: boolean }) => {
    const purpose = transferPurpose(x);
    return (
      <li className={styles.row}>
        <span className={styles.wallets}>
          <span className={styles.dot} style={{ background: t.accountColour(x.fromWalletId) ?? undefined }} aria-hidden />
          {t.accountName(x.fromWalletId)}
          <ArrowRight size={14} strokeWidth={2} aria-label="to" />
          <span className={styles.dot} style={{ background: t.accountColour(x.toWalletId) ?? undefined }} aria-hidden />
          {t.accountName(x.toWalletId)}
        </span>
        <span className={styles.amount}>
          {formatAmountValue(x.amount)} {currency}
          {x.fee > 0 && <small>+ {formatAmountValue(x.fee)} fee</small>}
        </span>
        <span className={styles.purpose}>
          {purpose}
          {waiting ? (
            <small>{x.expectedDate ? `Waiting for ${x.lineName}, expected ${day(x.expectedDate)}` : `Waiting for ${x.lineName}`}</small>
          ) : (
            x.needBy && <small>Needed by {day(x.needBy)}</small>
          )}
          {x.recorded > 0 && <small>{formatAmountValue(x.recorded)} already moved</small>}
        </span>
        {!waiting && (
          <Link className={styles.record} href={t.recordHref(x, purpose)}>
            Record transfer
          </Link>
        )}
      </li>
    );
  };

  return (
    <section className={styles.block} aria-label="Planned transfers">
      {t.toMake.length > 0 && (
        <>
          <h2 className={styles.title}>Transfers to make · {t.toMake.length}</h2>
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
      {t.skipped > 0 && (
        <p className={styles.note}>
          {t.skipped} funded {t.skipped === 1 ? 'item has' : 'items have'} no wallet, or {t.skipped === 1 ? 'its' : 'their'} income line has none, so no transfer is worked out for{' '}
          {t.skipped === 1 ? 'it' : 'them'}: {t.skippedItems.slice(0, 3).join(', ')}
          {t.skippedItems.length > 3 ? ' and more' : ''}.
        </p>
      )}
    </section>
  );
}

/** One line per transfer a basket needs this month (the basket page). */
export function BasketTransfers({ month, itemIds, currency }: { month: string; itemIds: Set<string>; currency: string }) {
  const t = usePlannedTransfers(month);
  const mine = t.all.filter((x) => x.itemIds.some((id) => itemIds.has(id)));
  if (!mine.length) return null;
  return (
    <ul className={styles.basketLines} aria-label="Transfers this basket needs">
      {mine.map((x) => (
        <li key={x.key}>
          Move {formatAmountValue(x.amount)} {currency} from {t.accountName(x.fromWalletId)} to {t.accountName(x.toWalletId)}
          {x.needBy ? ` before ${day(x.needBy)}` : ''}
          {x.waiting ? `, once ${x.lineName} arrives` : ''}.
        </li>
      ))}
    </ul>
  );
}
