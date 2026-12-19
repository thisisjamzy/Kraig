'use client';

import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useExitThen } from '@/src/shared/hooks/usePresence';
import styles from './Modal.module.css';

/**
 * A dialog. With `sheet` (Dreda v1.0 `Sheet` 53388, 53525): a bottom sheet
 * with a grabber and 24px top corners over a scrim at 40 percent of
 * neutral 900; the title is optional and there is no close button (tap
 * the scrim or press Escape).
 */
export function Modal({
  title,
  onClose,
  children,
  sheet = false,
  titleHidden = false,
  centred = false,
}: {
  title?: string;
  /** Sheet: the title only names the dialog for screen readers. */
  titleHidden?: boolean;
  onClose: () => void;
  children: ReactNode;
  sheet?: boolean;
  /** In the middle of the screen at every width (confirmations, owner 9 Dec 2026). */
  centred?: boolean;
}) {
  // Plays the exit (scrim fades, panel drops) before the parent unmounts us.
  const { exiting, close } = useExitThen(onClose);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sheet, close]);

  if (sheet) {
    return (
      <div className={styles.sheetBackdrop} data-exiting={exiting || undefined} onClick={close}>
        <div className={styles.bottomSheet} role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
          <span className={styles.grabber} aria-hidden />
          {title && !titleHidden && <h2 className={styles.sheetTitle}>{title}</h2>}
          {children}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.backdrop} data-centred={centred || undefined} data-exiting={exiting || undefined} onClick={close}>
      <div className={styles.sheet} onClick={(event) => event.stopPropagation()}>
        <div className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          <button type="button" className={styles.closeButton} onClick={close} aria-label="Close">
            <X size={18} strokeWidth={2} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
