'use client';

// Balance over time (docs/screens/debts/phone D07; web W2): what was
// owed so far as a solid line, the plan from today dashed, a dot for
// today with its balance, the starting amount top right, and the
// start, Today and paid-off months underneath. Plain SVG.

import type { BalanceOverTime } from '@/src/viewmodels/debtSchedule';
import styles from './Debts.module.css';

const W = 320;
const H = 120;
const PAD_TOP = 14;

const monthYear = (d: Date) => d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }).replace('Sept', 'Sep');

export function BalanceChart({ data, format }: { data: BalanceOverTime; format: (n: number) => string }) {
  const all = [...data.past, ...data.plan];
  const t0 = Math.min(...all.map((p) => p.date.getTime()));
  const t1 = Math.max(...all.map((p) => p.date.getTime()), t0 + 1);
  const top = Math.max(...all.map((p) => p.balance), 1);
  const x = (d: Date) => ((d.getTime() - t0) / (t1 - t0)) * W;
  const y = (b: number) => PAD_TOP + (1 - b / top) * (H - PAD_TOP);
  const line = (pts: { date: Date; balance: number }[]) => pts.map((p) => `${x(p.date).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
  const tx = x(data.today.date);
  const ty = y(data.today.balance);
  const end = data.plan[data.plan.length - 1]?.date ?? data.today.date;

  return (
    <figure className={styles.chart} aria-label={`Balance over time: ${format(data.today.balance)} today`}>
      <div className={styles.chartPlot}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={styles.chartSvg} role="img">
        {[0.5, 1].map((f) => (
          <line key={f} x1={0} x2={W} y1={PAD_TOP + f * (H - PAD_TOP) - 0.5} y2={PAD_TOP + f * (H - PAD_TOP) - 0.5} className={styles.chartGrid} />
        ))}
        <line x1={0} x2={W} y1={PAD_TOP} y2={PAD_TOP} className={styles.chartGrid} />
        {data.past.length > 1 && <polyline points={line(data.past)} className={styles.chartPast} vectorEffect="non-scaling-stroke" />}
        {data.plan.length > 1 && <polyline points={line(data.plan)} className={styles.chartPlan} vectorEffect="non-scaling-stroke" />}
      </svg>
      <span className={styles.chartTop}>{format(top)}</span>
      <span className={styles.chartDot} style={{ left: `${(tx / W) * 100}%`, top: `${(ty / H) * 100}%` }} aria-hidden />
      <span className={styles.chartToday} style={{ left: `${Math.min(62, (tx / W) * 100)}%`, top: `${(ty / H) * 100}%` }}>
        {format(data.today.balance)} today
      </span>
      </div>
      <div className={styles.chartAxis}>
        <span>{monthYear(new Date(t0))}</span>
        <span>Today</span>
        <span>{monthYear(end)}</span>
      </div>
      <figcaption className={styles.chartLegend}>
        <span>── Paid so far</span>
        <span>- - At this plan</span>
      </figcaption>
    </figure>
  );
}
