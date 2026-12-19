'use client';

// A basket is always shown, whatever the month (brief 19 Dec 2026, Task 2):
// the month note under a basket's heading, its items with nothing planned
// in the month in view (their usual plan, muted), and an item's own page
// when it has no line that month. Web and tablet.

import Link from 'next/link';
import type { BasketMonthNote } from '@/src/viewmodels/basketMonthNote';
import type { OffMonthRow } from '@/src/viewmodels/basketDetail';
import styles from './OffMonth.module.css';

/** "December: 3 expenses recorded, 45 000 of 60 000 planned." Links to that month's transactions for the basket. */
export function MonthNoteBar({ note }: { note: BasketMonthNote }) {
  return (
    <Link href={note.href} className={styles.note} data-tone={note.tone}>
      {note.text}
    </Link>
  );
}

/** The items not planned in the month in view; each opens its item page, with "Plan for <Month>" beside it (brief 19 Dec 2026, basket edit). */
export function OffMonthItems({ rows, month, money, onPlan, planLabel, itemHref }: { rows: OffMonthRow[]; month: string; money: (amount: number) => string; onPlan?: (itemId: string) => void; planLabel?: string; itemHref?: (itemId: string) => string }) {
  return (
    <ul className={styles.list}>
      {rows.map((r) => (
        <li key={r.key} className={onPlan ? styles.withAction : undefined}>
          <Link href={itemHref ? itemHref(r.key) : `${r.href}?month=${month}`} className={styles.row}>
            <span className={styles.name}>{r.name}</span>
            <span className={styles.detail}>{r.detail}</span>
            <span className={styles.amount}>{money(r.amount)}</span>
          </Link>
          {onPlan && (
            <button type="button" className={styles.plan} onClick={() => onPlan(r.key)} aria-label={`${planLabel}: ${r.name}`}>
              {planLabel}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** An item with no line in the month: what it usually is, and a way to record against it. */
export function OffMonthItem({
  name,
  line,
  amount,
  basketName,
  basketHref,
  recordHref,
  recordLabel = 'Record a payment',
  unplannedWord = 'unplanned spending',
  plan,
  onRestore,
  lineLink,
}: {
  name: string;
  line: string;
  amount: string;
  basketName: string;
  basketHref: string;
  /** Null on an archived basket's item: nothing is recorded from here. */
  recordHref: string | null;
  recordLabel?: string;
  unplannedWord?: string;
  /** Plan for <Month> (brief 19 Dec 2026, basket edit, Task 3.4). */
  plan?: { label: string; onSelect: () => void };
  /** Shown when the item is retired. */
  onRestore?: () => void;
  /** An archived Income basket's item: where it lives now. */
  lineLink?: { href: string; label: string };
}) {
  return (
    <div className={styles.item}>
      <h1 className={styles.itemTitle}>{name}</h1>
      <p className={styles.note} data-tone="neutral">
        {line}
        {recordHref && (
          <>
            {' '}Anything recorded against it counts as {unplannedWord} in <Link href={basketHref}>{basketName}</Link>.
          </>
        )}
        {lineLink && (
          <>
            {' '}<Link href={lineLink.href}>{lineLink.label}</Link>
          </>
        )}
      </p>
      {(plan || onRestore) && (
        <div className={styles.itemActions}>
          {plan && (
            <button type="button" className={styles.record} onClick={plan.onSelect}>
              {plan.label}
            </button>
          )}
          {onRestore && (
            <button type="button" className={styles.plan} onClick={onRestore}>
              Restore
            </button>
          )}
        </div>
      )}
      <dl className={styles.facts}>
        <div>
          <dt>Usual plan</dt>
          <dd className={styles.amount}>{amount}</dd>
        </div>
        <div>
          <dt>Basket</dt>
          <dd>
            <Link href={basketHref}>{basketName}</Link>
          </dd>
        </div>
      </dl>
      {recordHref && (
        <Link href={recordHref} className={styles.plan}>
          {recordLabel}
        </Link>
      )}
    </div>
  );
}
