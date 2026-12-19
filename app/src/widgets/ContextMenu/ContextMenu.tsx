'use client';

// A classic context menu, the one way a row's actions open in tables,
// lists, boards and cards: right-click a row (or press the "..." at its end,
// or Shift+F10 / the Menu key) and a compact menu opens at the pointer,
// kept on screen. Open comes first, then the row's actions, the
// destructive ones last in red after a separator. Arrow keys move,
// Enter runs, Escape, a click outside, scrolling or resizing closes.
// Clicking the row itself opens it; nothing appears on hover.

import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import { useExitThen } from '@/src/shared/hooks/usePresence';
import styles from './ContextMenu.module.css';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean }>;
  danger?: boolean;
  disabled?: boolean;
  run: () => void;
}

/** Where it opens: the pointer, or under an element. */
export type MenuPoint = { x: number; y: number };

const MARGIN = 8;

export function pointOf(e: ReactMouseEvent | MouseEvent): MenuPoint {
  return { x: e.clientX, y: e.clientY };
}

export function pointUnder(el: HTMLElement): MenuPoint {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.bottom + 4 };
}

export function ContextMenu({ at, items, label, onClose }: { at: MenuPoint; items: ContextMenuItem[]; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  // Escape fades it out. A click outside closes it at once: that click may
  // be opening another row's menu, which a delayed close would shut.
  const { exiting, close: dismiss } = useExitThen(onClose);

  // Kept on screen: flipped left or up when it would run off.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = at.x + w > window.innerWidth - MARGIN ? Math.max(MARGIN, at.x - w) : at.x;
    const top = at.y + h > window.innerHeight - MARGIN ? Math.max(MARGIN, at.y - h) : at.y;
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [at]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismiss();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
      const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
      if (!buttons.length) return;
      e.preventDefault();
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : e.key === 'ArrowDown' ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
      buttons[next].focus();
    };
    const away = () => close.current();
    // A right-click elsewhere opens the browser's (or another row's) menu: this one goes.
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', away);
    window.addEventListener('scroll', away, true);
    window.addEventListener('blur', away);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', away);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('blur', away);
    };
  }, [dismiss]);

  // Destructive items last, after a separator.
  const plain = items.filter((i) => !i.danger);
  const danger = items.filter((i) => i.danger);
  const row = (item: ContextMenuItem) => {
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        role="menuitem"
        className={styles.item}
        data-danger={item.danger || undefined}
        disabled={item.disabled}
        onClick={() => {
          onClose();
          item.run();
        }}
      >
        {Icon ? <Icon size={14} strokeWidth={2} aria-hidden /> : <span style={{ width: 14 }} aria-hidden />}
        <span className={styles.label}>{item.label}</span>
      </button>
    );
  };

  return createPortal(
    <div ref={ref} className={styles.menu} role="menu" aria-label={label} data-exiting={exiting || undefined} style={{ left: at.x, top: at.y }} onContextMenu={(e) => e.preventDefault()}>
      {plain.map(row)}
      {plain.length > 0 && danger.length > 0 && <div className={styles.separator} role="separator" />}
      {danger.map(row)}
    </div>,
    document.body
  );
}

/**
 * State for a context menu on a list of rows: `openAt(row, point)` from a
 * right-click or the "..." button, and the menu to render.
 */
export function useRowMenu<T>() {
  const [menu, setMenu] = useState<{ row: T; at: MenuPoint } | null>(null);
  return {
    menu,
    openAt: (row: T, at: MenuPoint) => setMenu({ row, at }),
    close: () => setMenu(null),
    /** onContextMenu for a row: opens the menu at the pointer instead of the browser's. */
    onContextMenu: (row: T) => (e: ReactMouseEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return;
      e.preventDefault();
      setMenu({ row, at: pointOf(e) });
    },
    /** Shift+F10 or the Menu key on a focused row. */
    onKeyDown: (row: T) => (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault();
        setMenu({ row, at: pointUnder(e.currentTarget) });
      }
    },
  };
}

/** The "..." at the end of a row: the same menu, for touch and keyboard. */
export function MenuTrigger({ label, open, onOpen }: { label: string; open: boolean; onOpen: (at: MenuPoint) => void }) {
  return (
    <button
      type="button"
      className={styles.trigger}
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(pointUnder(e.currentTarget));
      }}
    >
      <MoreHorizontal size={16} strokeWidth={2} />
    </button>
  );
}
