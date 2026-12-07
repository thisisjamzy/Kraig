'use client';

// The income picker (owner, 7 Dec 2026): a light popover, not the system
// select, listing each income line active that month with only its name
// and what it still has left unplanned. No grouping. A line that cannot
// cover the amount asked is shown but cannot be chosen. Extra rows (Split
// between incomes, Not linked, Not from a planned income) come last.
// Used by the item form and panel (Paid from) and by Add and Edit
// transaction (Paid from income).

import { useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Popover } from '@/src/widgets/ListQuery/Popover';
import { PickerField } from '@/src/widgets/FormFrame/FormFrame';
import { RowShell } from '@/src/widgets/TransactionPanel/TransactionPanel';
import { formatAmountValue } from '@/src/widgets/Database/format';
import styles from './Funding.module.css';

export interface IncomeChoice {
  value: string;
  name: string;
  /** Left unplanned on it; absent for the extra rows. */
  left?: number;
  /** Shown but not choosable, with why. */
  disabledWhy?: string | null;
}

function PickerList({ label, value, choices, onPick }: { label: string; value: string; choices: IncomeChoice[]; onPick: (v: string) => void }) {
  return (
    <div className={styles.picker} role="listbox" aria-label={label}>
      {choices.map((c) => (
        <button
          key={c.value || 'none'}
          type="button"
          role="option"
          aria-selected={c.value === value}
          aria-disabled={c.disabledWhy ? true : undefined}
          disabled={Boolean(c.disabledWhy)}
          title={c.disabledWhy ?? undefined}
          className={styles.pickerRow}
          data-row
          data-extra={c.left === undefined || undefined}
          onClick={() => onPick(c.value)}
        >
          <span className={styles.pickerName}>
            {c.name}
            {c.disabledWhy && <small>{c.disabledWhy}</small>}
          </span>
          {c.left !== undefined && <span className={styles.pickerLeft}>{formatAmountValue(Math.max(0, c.left))}</span>}
          {c.value === value ? <Check size={14} strokeWidth={2.5} aria-hidden /> : <span className={styles.pickerCheck} />}
        </button>
      ))}
    </div>
  );
}

/** The trigger plus its popover. `variant` matches the form it sits in. */
export function IncomePicker({
  label,
  value,
  display,
  choices,
  onChange,
  placeholder,
  variant = 'field',
  icon,
}: {
  label: string;
  value: string;
  /** What the trigger shows (the chosen line's name, "Split", ...). */
  display: string | null;
  choices: IncomeChoice[];
  onChange: (next: string) => void;
  placeholder: string;
  variant?: 'field' | 'row';
  icon?: ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const trigger =
    variant === 'field' ? (
      <PickerField label={label} onClick={() => setOpen(true)} placeholder={!display}>
        {display ?? placeholder}
      </PickerField>
    ) : (
      <button type="button" className={styles.rowTrigger} onClick={() => setOpen(true)} aria-haspopup="listbox">
        <RowShell icon={icon} label={label}>
          <span className={styles.rowValue} data-placeholder={display ? undefined : ''}>
            {display ?? placeholder}
          </span>
        </RowShell>
      </button>
    );
  return (
    <>
      <span ref={setAnchor} style={{ display: 'block' }}>
        {trigger}
      </span>
      {open && (
        <Popover anchor={anchor} label={label} onClose={() => setOpen(false)}>
          <PickerList
            label={label}
            value={value}
            choices={choices}
            onPick={(v) => {
              setOpen(false);
              onChange(v);
            }}
          />
        </Popover>
      )}
    </>
  );
}
