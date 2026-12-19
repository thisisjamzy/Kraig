'use client';

// Plan for <Month> and Change amount on a basket item (brief 19 Dec 2026,
// basket edit, Tasks 3.3 and 3.4): amount (prefilled with its last plan),
// due day, then "Just <Month>" or "From <Month> onwards". History is never
// rewritten. Also Move to another basket. Presentational: the logic is in
// src/logic/basketPage/usePlanActions.ts.

import { useState } from 'react';
import { Modal } from '@/src/widgets/Modal/Modal';
import type { PlanScope } from '@/src/shared/budget/planPatch';
import styles from './PlanSheet.module.css';

export function PlanSheet({
  mode,
  name,
  monthName,
  prefill,
  label,
  dueDay,
  showDue,
  busy,
  error,
  onSave,
  onCancel,
}: {
  mode: 'plan' | 'change';
  name: string;
  monthName: string;
  prefill: Record<PlanScope, number>;
  label: Record<PlanScope, string>;
  dueDay: number | null;
  showDue: boolean;
  busy: boolean;
  error: string | null;
  onSave: (amount: number, dueDay: number | null, scope: PlanScope) => void;
  onCancel: () => void;
}) {
  const [scope, setScope] = useState<PlanScope>('month');
  const [amounts, setAmounts] = useState<Record<PlanScope, string>>({ month: String(prefill.month || ''), future: String(prefill.future || '') });
  const [day, setDay] = useState(dueDay ? String(dueDay) : '');
  const amount = Number(amounts[scope]);
  const dayValue = day ? Math.min(31, Math.max(1, Math.round(Number(day)))) : null;
  const valid = amounts[scope] !== '' && amount >= 0 && Number.isFinite(amount);
  const choices: { key: PlanScope; title: string; text: string }[] = [
    { key: 'month', title: `Just ${monthName}`, text: `Only ${monthName} changes. Other months keep their plan.` },
    { key: 'future', title: `From ${monthName} onwards`, text: `${monthName} and every month after. Earlier months stay as they were.` },
  ];
  return (
    <Modal sheet title={mode === 'plan' ? `Plan ${name} for ${monthName}` : `Change amount: ${name}`} onClose={onCancel}>
      <form
        className={styles.sheet}
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !busy) onSave(amount, showDue ? dayValue : null, scope);
        }}
      >
        <div className={showDue ? styles.row : undefined}>
          <label className={styles.field}>
            <span>{label[scope]}</span>
            <input
              inputMode="decimal"
              value={amounts[scope]}
              onChange={(e) => setAmounts({ ...amounts, [scope]: e.target.value.replace(/[^0-9.]/g, '') })}
              autoFocus
            />
          </label>
          {showDue && (
            <label className={styles.field}>
              <span>Due day</span>
              <input inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))} placeholder="None" />
            </label>
          )}
        </div>
        <div className={styles.choices} role="radiogroup" aria-label="Which months change">
          {choices.map((c) => (
            <button key={c.key} type="button" role="radio" aria-checked={scope === c.key} className={styles.choice} onClick={() => setScope(c.key)}>
              <span className={styles.radio} aria-hidden />
              <span>
                <strong>{c.title}</strong>
                <span>{c.text}</span>
              </span>
            </button>
          ))}
        </div>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={styles.primary} disabled={busy || !valid}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={styles.secondary} onClick={onCancel}>
          Cancel
        </button>
      </form>
    </Modal>
  );
}

export function MoveItemSheet({
  name,
  targets,
  busy,
  error,
  onMove,
  onCancel,
}: {
  name: string;
  targets: { value: string; label: string }[];
  busy: boolean;
  error: string | null;
  onMove: (basketId: string) => void;
  onCancel: () => void;
}) {
  const [to, setTo] = useState(targets[0]?.value ?? '');
  return (
    <Modal sheet title={`Move ${name}`} onClose={onCancel}>
      <form
        className={styles.sheet}
        onSubmit={(e) => {
          e.preventDefault();
          if (to && !busy) onMove(to);
        }}
      >
        {targets.length === 0 ? (
          <p className={styles.lead}>There is no other basket of this kind to move it to.</p>
        ) : (
          <>
            <p className={styles.lead}>Its plan and everything recorded against it move with it.</p>
            <label className={styles.field}>
              <span>To basket</span>
              <select value={to} onChange={(e) => setTo(e.target.value)}>
                {targets.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={styles.primary} disabled={busy || !to}>
          {busy ? 'Moving…' : 'Move it'}
        </button>
        <button type="button" className={styles.secondary} onClick={onCancel}>
          Cancel
        </button>
      </form>
    </Modal>
  );
}
