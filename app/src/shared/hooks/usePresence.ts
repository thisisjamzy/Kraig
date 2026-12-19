'use client';

// AnimatePresence without Framer Motion (19 Dec 2026). Two helpers so a
// widget can play its exit animation before it leaves the page:
//
// - usePresence(value): keeps the last value on screen while `exiting`
//   is true, then lets it go. For widgets that own their own open state
//   (Toast).
// - useExitThen(onClose): for widgets the parent unmounts (Modal,
//   ConfirmDialog). `close()` sets `exiting`, waits for the exit, then
//   calls the parent's onClose.
//
// The wait follows --duration-exit and is skipped under reduced motion.

import { useCallback, useEffect, useRef, useState } from 'react';

const EXIT_MS = 140;

function exitMs(): number {
  if (typeof window === 'undefined') return 0;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 0;
  return EXIT_MS;
}

export function usePresence<T>(value: T | null | undefined): { shown: T | null; exiting: boolean } {
  const [shown, setShown] = useState<T | null>(value ?? null);
  const [exiting, setExiting] = useState(false);

  // Adjusted during render, not in an effect: a new value shows at once;
  // losing it starts the exit (or ends it at once under reduced motion).
  if (value != null && (shown !== value || exiting)) {
    setShown(value);
    setExiting(false);
  } else if (value == null && shown != null && !exiting) {
    if (exitMs() === 0) setShown(null);
    else setExiting(true);
  }

  // Only the timer lives in an effect: the exit plays, then the value goes.
  useEffect(() => {
    if (!exiting) return;
    const timer = window.setTimeout(() => {
      setShown(null);
      setExiting(false);
    }, exitMs());
    return () => window.clearTimeout(timer);
  }, [exiting]);

  return { shown, exiting };
}

export function useExitThen(onClose: () => void): { exiting: boolean; close: () => void } {
  const [exiting, setExiting] = useState(false);
  const pending = useRef(false);
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  }, [onClose]);

  const close = useCallback(() => {
    if (pending.current) return;
    const ms = exitMs();
    if (ms === 0) {
      latest.current();
      return;
    }
    pending.current = true;
    setExiting(true);
    window.setTimeout(() => {
      pending.current = false;
      latest.current();
      // Still here (the parent kept us open): show again.
      setExiting(false);
    }, ms);
  }, []);

  return { exiting, close };
}
