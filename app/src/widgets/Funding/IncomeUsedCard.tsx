'use client';

// Insights, "Income used as planned" (brief "income links", 7 Dec 2026,
// 6.3): per income line and in total, the share of what came in that went
// to its planned uses, to unplanned spending, moved out, and what is left.
// Reporting, so percentages are shown.

import { ChartCard } from '@/src/widgets/Charts/ChartCard';
import { useIncomeLedger } from '@/src/shared/hooks/useIncomeLedger';
import { ledgerShares } from '@/src/viewmodels/plans/incomeLedger';
import { formatAmountValue } from '@/src/widgets/Database/format';
import { monthTitle } from '@/src/viewmodels/planning';
import styles from './Funding.module.css';

const PARTS = [
  { key: 'planned', label: 'Planned uses', color: 'var(--color-data-positive)' },
  { key: 'unplanned', label: 'Unplanned spending', color: 'var(--color-data-negative)' },
  { key: 'movedOut', label: 'Moved out', color: 'var(--color-money-transfer-fg)' },
  { key: 'left', label: 'Left', color: 'var(--color-data-reference)' },
] as const;

export function IncomeUsedCard({ month }: { month: string }) {
  const { ledger, loading } = useIncomeLedger(month);
  const lines = ledger.lines.filter((l) => l.tracked && l.received > 0.004);
  const total = lines.reduce(
    (t, l) => {
      const s = ledgerShares(l);
      return { received: t.received + l.received, planned: t.planned + s.planned, unplanned: t.unplanned + s.unplanned, movedOut: t.movedOut + s.movedOut, left: t.left + s.left };
    },
    { received: 0, planned: 0, unplanned: 0, movedOut: 0, left: 0 }
  );
  const rows = [
    ...lines.map((l) => ({ id: l.lineId, name: l.name, received: l.received, ...ledgerShares(l) })),
    ...(lines.length > 1
      ? [{ id: 'total', name: 'All incomes', received: total.received, ...ledgerShares({ received: total.received, plannedUses: [{ itemId: '', name: '', planned: 0, spent: total.planned }], unplannedUses: [{ transactionId: '', amount: total.unplanned, source: null, description: '' }], movedOut: total.movedOut, left: total.left }) }]
      : []),
  ];
  const fmt = (n: number) => formatAmountValue(n);
  return (
    <ChartCard
      title="Income used as planned"
      subtitle={`What each income received in ${monthTitle(month)} went to`}
      chartType="stacked"
      guide={{ title: 'How to read this', text: 'Each bar is one income. Planned uses is money spent on the items linked to it; unplanned is spending tied to it that was not in its plan; moved out is transfers tied to it; left is what has not been spent yet.' }}
      legend={PARTS.map((p) => ({ label: p.label, color: p.color }))}
      state={loading ? { status: 'loading' } : rows.length ? { status: 'ready' } : { status: 'empty', text: 'Link items to the incomes that pay for them to see this.' }}
    >
      <div className={styles.section} style={{ marginTop: 0 }}>
        {rows.map((r) => (
          <div key={r.id}>
            <p className={styles.sentence}>
              <strong>{r.name}</strong> · {fmt(r.received)} received · {r.percent.planned}% as planned
            </p>
            <div className={styles.stack} style={{ height: 10 }} role="img" aria-label={PARTS.map((p) => `${p.label} ${r.percent[p.key]}%`).join(', ')}>
              {PARTS.map((p) => (
                <span key={p.key} style={{ width: `${r.percent[p.key]}%`, background: p.color }} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </ChartCard>
  );
}
