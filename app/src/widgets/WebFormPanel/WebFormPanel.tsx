'use client';

// Desktop/tablet-only wrapper for the PARA "create" screens (CreateArea,
// CreateProject, TaskEdit) — Design/web/Webpages/page2.webp's own pattern:
// on wide viewports the form opens as a fixed-width panel anchored to the
// right edge over a dimmed backdrop, instead of stretching across the
// whole content column the way it does on mobile. Each screen's own
// `.page` markup is untouched and simply renders inside this panel
// unchanged — every one of them already carries its own header with an X
// "close" button wired to that screen's own goBack, so this only needs
// the backdrop's click-outside-to-close, no header of its own.
//
// isWeb-gated by the caller, same convention as every other *.web split
// in this codebase (see HomeScreen.tsx) — never rendered for a mobile
// visitor.

import { useEffect, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { useExitThen } from '@/src/shared/hooks/usePresence';
import styles from './WebFormPanel.module.css';

/** 560px from the right edge (60% of the width on a tablet held upright). */
export function WebFormPanel({ children, onClose, width = 560 }: { children: ReactNode; onClose: () => void; width?: number }) {
  // Escape and a click outside slide the panel out before it closes.
  const { exiting, close } = useExitThen(onClose);

  useEffect(() => {
    function handleKeydown(event: KeyboardEvent) {
      if (event.key === 'Escape') close();
    }
    document.addEventListener('keydown', handleKeydown);
    return () => document.removeEventListener('keydown', handleKeydown);
  }, [close]);

  function handleBackdropClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) close();
  }

  return (
    <div className={styles.backdrop} onClick={handleBackdropClick} data-panel-open data-exiting={exiting || undefined}>
      <div className={styles.panel} style={{ '--panel-width': `${width}px` } as CSSProperties}>
        {children}
      </div>
    </div>
  );
}
