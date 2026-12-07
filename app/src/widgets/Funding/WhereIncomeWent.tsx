'use client';

// "Where your income went" (brief "income links", 7 Dec 2026, 6.3): in the
// month review, one card per income line of the month that ended, planned
// against actual with its deviations, and the total spent "Not from a
// planned income". Hidden when nothing was linked that month.

import { useIncomeLedger } from '@/src/shared/hooks/useIncomeLedger';
import { formatAmountValue } from '@/src/widgets/Database/format';
import { monthTitle } from '@/src/viewmodels/planning';
import styles from './Funding.module.css';

export function WhereIncomeWent({ month, currency }: { month: string; currency: string }) {
  const { ledger, loading } = useIncomeLedger(month);
  if (loading) return null;
  const lines = ledger.lines.filter((l) => l.tracked || l.unplannedUses.length || l.movedOut);
  if (!lines.length) return null;
  const fmt = (n: number) => formatAmountValue(n);
  const notFrom = ledger.notFromIncome.reduce((s, n) => s + n.amount, 0);
  return (
    <section className={styles.section} aria-label="Where your income went">
      <h2 className={styles.title}>Where your income went · {monthTitle(month)}</h2>
      {lines.map((l) => {
        const planned = l.plannedUses.reduce((s, u) => s + u.planned, 0);
        const spent = l.plannedUses.reduce((s, u) => s + u.spent, 0);
        const unplanned = l.unplannedUses.reduce((s, u) => s + u.amount, 0);
        return (
          <article key={l.lineId} className={styles.section} style={{ padding: 12, border: '1px solid var(--color-border-subtle)', borderRadius: 12 }}>
            <h3 className={styles.sentence} style={{ fontWeight: 600 }}>
              {l.name}: {fmt(l.received)} of {fmt(l.expected)} {currency} received
            </h3>
            <p className={styles.sentence}>
              Planned uses {fmt(spent)} of {fmt(planned)}. Unplanned {fmt(unplanned)}.{l.movedOut > 0.004 ? ` Moved out ${fmt(l.movedOut)}.` : ''} Left {fmt(Math.max(0, l.left))}.
            </p>
            {l.deviations.length > 0 ? (
              <ul className={styles.uses}>
                {l.deviations.map((d, i) => (
                  <li key={i}>
                    <span className={d.kind === 'short' || d.kind === 'unplanned_spend' ? styles.warning : styles.sentence}>{d.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.muted}>Went as planned.</p>
            )}
          </article>
        );
      })}
      {notFrom > 0.5 && (
        <p className={styles.sentence}>
          Not from a planned income: {fmt(notFrom)} {currency}
        </p>
      )}
    </section>
  );
}
