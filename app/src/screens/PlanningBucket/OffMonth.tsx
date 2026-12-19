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

/** The items not planned in the month in view; each opens its item page. */
export function OffMonthItems({ rows, month, money }: { rows: OffMonthRow[]; month: string; money: (amount: number) => string }) {
  return (
    <ul className={styles.list}>
      {rows.map((r) => (
        <li key={r.key}>
          <Link href={`${r.href}?month=${month}`} className={styles.row}>
            <span className={styles.name}>{r.name}</span>
            <span className={styles.detail}>{r.detail}</span>
            <span className={styles.amount}>{money(r.amount)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** An item with no line in the month: what it usually is, and a way to record against it. */
export function OffMonthItem({ name, line, amount, basketName, basketHref, recordHref }: { name: string; line: string; amount: string; basketName: string; basketHref: string; recordHref: string }) {
  return (
    <div className={styles.item}>
      <h1 className={styles.itemTitle}>{name}</h1>
      <p className={styles.note} data-tone="neutral">
        {line} Anything recorded against it counts as unplanned spending in <Link href={basketHref}>{basketName}</Link>.
      </p>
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
      <Link href={recordHref} className={styles.record}>
        Record a payment
      </Link>
    </div>
  );
}
