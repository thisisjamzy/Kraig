// The debt ring (docs/screens/debts/README.md, "DebtRing"): progress on a
// debt. Starts at 12 o'clock and runs clockwise over a border-coloured
// track. Planned debts have no fill, only a dashed outline, with the
// expected date inside at the larger sizes.

import type { ReactNode } from 'react';
import styles from './Debts.module.css';

// settled: cancelled by the lender (stops at the share paid, D03f);
// forgiven: money owed to you that you forgave (grey).
export type DebtRingState = 'active' | 'owed' | 'overdue' | 'paidOff' | 'settled' | 'forgiven' | 'planned';

export function DebtRing({
  size,
  share,
  state,
  children,
  label,
}: {
  /** 36 (rows), 64 (web summary cards) or 150 to 168 (detail hero). */
  size: number;
  /** 0 to 1: the share paid (or received). Ignored for planned. */
  share: number;
  state: DebtRingState;
  /** Centre text: "38%", or the expected date for planned. */
  children?: ReactNode;
  /** For screen readers, e.g. "36% paid". */
  label?: string;
}) {
  const outer = size / 2;
  const inner = outer * (size <= 40 ? 0.72 : 0.8);
  const stroke = outer - inner;
  const r = (outer + inner) / 2;
  const length = 2 * Math.PI * r;
  const fill = state === 'paidOff' ? 1 : Math.max(0, Math.min(1, share));

  return (
    <span className={styles.ring} style={{ width: size, height: size }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {state === 'planned' ? (
          <circle className={styles.ringPlanned} cx={outer} cy={outer} r={outer - 1} fill="none" strokeWidth={1.5} strokeDasharray="4 4" />
        ) : (
          <>
            <circle className={styles.ringTrack} cx={outer} cy={outer} r={r} fill="none" strokeWidth={stroke} />
            {fill > 0 && (
              <circle
                className={styles.ringFill}
                data-state={state}
                cx={outer}
                cy={outer}
                r={r}
                fill="none"
                strokeWidth={stroke}
                strokeDasharray={`${fill * length} ${length}`}
                transform={`rotate(-90 ${outer} ${outer})`}
              />
            )}
          </>
        )}
      </svg>
      {children !== undefined && children !== null && <span className={styles.ringCentre}>{children}</span>}
    </span>
  );
}
