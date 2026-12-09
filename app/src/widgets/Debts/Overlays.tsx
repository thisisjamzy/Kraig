'use client';

// What opens over a Debts page on web and tablet (docs/screens/debts/README.md):
//   - StepDialog: 600 wide, centred, steps across the top (W4).
//   - SideSheet: 460 wide, full height, 16px from the edges, 24 radius,
//     from the right (W5), its footer pinned at the bottom.
// Both close on Escape, the close button or a click on the scrim, through
// onClose: the caller decides whether to ask "Discard this debt?" first.
// Confirmations use the existing small centred ConfirmDialog.

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import styles from './Debts.module.css';

function useEscape(onClose: () => void) {
  const ref = useRef(onClose);
  useEffect(() => {
    ref.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') ref.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className={styles.overlayClose} onClick={onClose} aria-label="Close">
      <X size={20} strokeWidth={2} aria-hidden />
    </button>
  );
}

export function StepDialog({
  title,
  steps,
  step,
  onClose,
  footer,
  children,
}: {
  title: string;
  /** "The basics", "The money", ... */
  steps: string[];
  /** 0-based. */
  step: number;
  onClose: () => void;
  /** Back and Continue. */
  footer: ReactNode;
  children: ReactNode;
}) {
  useEscape(onClose);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className={styles.scrim} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={styles.stepDialog} role="dialog" aria-modal="true" aria-label={title}>
        <div className={styles.overlayHead}>
          <h2 className={styles.overlayTitle}>{title}</h2>
          <CloseButton onClose={onClose} />
        </div>
        <ol className={styles.stepper} aria-label="Steps">
          {steps.map((s, i) => (
            <li key={s} className={styles.stepperStep} data-done={i <= step || undefined} aria-current={i === step ? 'step' : undefined}>
              <span className={styles.stepperBar} aria-hidden />
              <span className={styles.stepperLabel}>
                {i + 1} {s}
              </span>
            </li>
          ))}
        </ol>
        <div className={styles.stepBody}>{children}</div>
        <div className={styles.stepFooter}>{footer}</div>
      </div>
    </div>,
    document.body
  );
}

export function SideSheet({ title, onClose, footer, children }: { title: string; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  useEscape(onClose);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className={styles.scrim} data-side onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={styles.sideSheet} role="dialog" aria-modal="true" aria-label={title}>
        <div className={styles.overlayHead}>
          <h2 className={styles.overlayTitle}>{title}</h2>
          <CloseButton onClose={onClose} />
        </div>
        <div className={styles.sideBody}>{children}</div>
        {footer && <div className={styles.sideFooter}>{footer}</div>}
      </div>
    </div>,
    document.body
  );
}
