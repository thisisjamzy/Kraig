'use client';

// B10 Move a payment (money planning brief, revision 4, 5.4): asked after a
// calendar drop (B9), or from an item's Change date (B5, with a date
// field). Just this one or This and later ones for a repeating payment in
// the same month; dropping into another month says so first. Cancel (or
// Escape) leaves it where it was.

import { useState } from 'react';
import { Modal } from '@/src/widgets/Modal/Modal';
import { moveSheet, type MoveScope, type PaymentToMove } from '@/src/shared/budget/movePayment';
import styles from './MovePaymentSheet.module.css';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function MovePaymentSheet({ payment, to: dropped, pickDate = false, busy, error, onMove, onCancel }: { payment: PaymentToMove; to: Date; pickDate?: boolean; busy: boolean; error?: string | null; onMove: (to: Date, scope: MoveScope) => void; onCancel: () => void }) {
  const [value, setValue] = useState(iso(dropped));
  const [scope, setScope] = useState<MoveScope>('month');
  const [y, m, d] = value.split('-').map(Number);
  const to = value ? new Date(y, m - 1, d) : dropped;
  const s = moveSheet(payment, to);
  const same = iso(to) === iso(payment.due);
  return (
    <Modal sheet title={s.title} onClose={onCancel}>
      <div className={styles.sheet}>
        <p className={styles.lead}>{s.lead}</p>
        {pickDate && (
          <label className={styles.field}>
            <span>New date</span>
            <input type="date" value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
        )}
        {s.choices && (
          <div className={styles.choices} role="radiogroup" aria-label="Which payments move">
            {(['month', 'future'] as const).map((k) => {
              const c = k === 'month' ? s.one : s.later;
              return (
                <button key={k} type="button" role="radio" aria-checked={scope === k} className={styles.choice} onClick={() => setScope(k)}>
                  <span className={styles.radio} aria-hidden />
                  <span>
                    <strong>{c.title}</strong>
                    <span>{c.text}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <p className={styles.note}>{s.note}</p>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <button type="button" className={styles.primary} disabled={busy || same} onClick={() => onMove(to, s.choices ? scope : 'month')}>
          {busy ? 'Moving…' : 'Move it'}
        </button>
        <button type="button" className={styles.secondary} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
