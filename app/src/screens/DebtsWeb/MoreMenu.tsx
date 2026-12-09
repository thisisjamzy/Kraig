'use client';

// The "..." menu on the web debt pages: a small popover under the button.
// Esc or a click outside closes it.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';
import styles from './DebtsWeb.module.css';

export interface MenuItem {
  key: string;
  label: string;
  icon: ReactNode;
  href?: string;
  onClick?: () => void;
  /** Red: destructive only. */
  danger?: boolean;
}

export function MoreMenu({
  items,
  label,
  button,
}: {
  items: MenuItem[];
  label: string;
  /** A text button instead of "...". */ button?: {
    text: string;
    className: string;
  };
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className={styles.menuWrap} ref={ref}>
      {button ? (
        <button type="button" className={button.className} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
          {button.text}
        </button>
      ) : (
        <button type="button" className={styles.iconButton} aria-label={label} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
          <MoreHorizontal size={20} aria-hidden />
        </button>
      )}
      {open && (
        <div className={styles.menu} role="menu" data-full={button ? true : undefined}>
          {items.map((i) =>
            i.href ? (
              <Link key={i.key} href={i.href} role="menuitem" className={styles.menuItem} data-danger={i.danger || undefined} onClick={() => setOpen(false)}>
                {i.icon}
                {i.label}
              </Link>
            ) : (
              <button
                key={i.key}
                type="button"
                role="menuitem"
                className={styles.menuItem}
                data-danger={i.danger || undefined}
                onClick={() => {
                  setOpen(false);
                  i.onClick?.();
                }}
              >
                {i.icon}
                {i.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
