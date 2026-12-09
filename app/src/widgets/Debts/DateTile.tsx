// The date tile (docs/screens/debts/README.md): 44 square, 12 radius, the
// day in mono over the month. Purple for upcoming, green for money in,
// amber for overdue.

import styles from './Debts.module.css';

export function DateTile({ date, tone = 'upcoming' }: { date: Date; tone?: 'upcoming' | 'in' | 'overdue' }) {
  return (
    <span className={styles.dateTile} data-tone={tone} aria-hidden>
      <span className={styles.dateTileDay}>{date.getDate()}</span>
      <span className={styles.dateTileMonth}>{date.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase()}</span>
    </span>
  );
}
