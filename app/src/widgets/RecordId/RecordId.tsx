'use client';

// The record's ID on its detail panel (brief 3 Dec 2026, data workflow,
// 1.3): the last row, "ID  PJ-7K2QXM", muted, with a copy button. Never
// editable. Shows nothing for a record without a ref yet (made before refs
// and not yet backfilled).

import { Check, Copy } from 'lucide-react';
import { useCopyRef } from './useCopyRef';
import styles from './RecordId.module.css';

export function RecordId({ value, className }: { value: string | null | undefined; className?: string }) {
  const { copied, copy } = useCopyRef(value);
  if (!value) return null;
  return (
    <div className={[styles.row, className].filter(Boolean).join(' ')}>
      <span className={styles.label}>ID</span>
      <span className={styles.value}>{value}</span>
      <button type="button" className={styles.copy} onClick={copy} aria-label={copied ? `Copied ${value}` : `Copy ID ${value}`}>
        {copied ? <Check size={14} strokeWidth={2} aria-hidden /> : <Copy size={14} strokeWidth={1.75} aria-hidden />}
      </button>
      <span className={styles.live} aria-live="polite">
        {copied ? 'Copied' : ''}
      </span>
    </div>
  );
}
