'use client';

// A long single choice on tablet and web (a basket, a basket item, a
// category): a popover anchored to its field, search at the top, the
// groups ("Planned for December", "Not planned for December") below.
// Made like the debt item selector (widgets/Debts/ItemSelector): lined up
// with the field, opening above it when there is no room below; Esc and a
// click outside close it. Arrow keys move through the options, Enter picks.
// Phones keep the full-screen ListSheet.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search } from 'lucide-react';
import { searchGroups, type PickerGroup } from '@/src/shared/budget/pickerGroups';
import styles from './ListPopover.module.css';

const noSubscribe = () => () => {};
const MIN_WIDTH = 320;
const MAX_WIDTH = 400;
const GAP = 8;
const MARGIN = 16;

export function ListPopover({
  anchor,
  label,
  value,
  groups,
  onPick,
  onClose,
}: {
  /** The field it opens from. */
  anchor: HTMLElement | null;
  label: string;
  value: string;
  /** Groups in order; a group with an empty label has no heading ("Not sure yet"). */
  groups: PickerGroup[];
  onPick: (next: string) => void;
  onClose: () => void;
}) {
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => searchGroups(groups, query).filter((g) => g.options.length), [groups, query]);
  const flat = useMemo(() => shown.flatMap((g) => g.options), [shown]);
  const [active, setActive] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  // Lined up with the field, as wide as it (320 to 400), above it when there is no room below.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    function place() {
      if (!el) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const r = anchor?.getBoundingClientRect() ?? { left: MARGIN, width: MAX_WIDTH, top: vh / 2, bottom: vh / 2 };
      const width = Math.min(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, r.width)), vw - MARGIN * 2);
      const left = Math.max(MARGIN, Math.min(r.left, vw - MARGIN - width));
      const height = el.offsetHeight;
      const roomBelow = vh - r.bottom - GAP - MARGIN;
      const above = height > roomBelow && r.top - GAP - MARGIN > roomBelow;
      const top = above ? Math.max(MARGIN, r.top - GAP - height) : Math.min(r.bottom + GAP, Math.max(MARGIN, vh - MARGIN - height));
      el.style.width = `${width}px`;
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(top)}px`;
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, shown.length, mounted]);

  // Esc, and a click outside, close without picking.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || anchor?.contains(target)) return;
      closeRef.current();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [anchor]);

  // The active option stays in view.
  useEffect(() => {
    if (active < 0) return;
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function pick(next: string) {
    onPick(next);
    onClose();
    anchor?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      anchor?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(flat.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && active >= 0 && flat[active]) {
      e.preventDefault();
      pick(flat[active].value);
    }
  }

  if (!mounted) return null;
  let index = -1;
  return createPortal(
    <div ref={ref} className={styles.popover} role="dialog" aria-label={label} onKeyDown={onKeyDown}>
      <div className={styles.head}>
        <label className={styles.search}>
          <Search size={16} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(-1);
            }}
            placeholder="Search"
            aria-label={`Search ${label.toLowerCase()}`}
            autoFocus
          />
        </label>
      </div>
      <div ref={listRef} className={styles.list} role="listbox" aria-label={label}>
        {shown.length === 0 && <p className={styles.empty}>{query.trim() ? `Nothing matches "${query.trim()}".` : 'Nothing to choose from.'}</p>}
        {shown.map((g, gi) => (
          <div key={`${gi}-${g.label}`} role="group" aria-label={g.label || undefined} className={g.label ? undefined : styles.plain}>
            {g.label && <p className={styles.group}>{g.label}</p>}
            {g.options.map((o) => {
              index += 1;
              const i = index;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={o.value === value}
                  data-index={i}
                  data-active={i === active || undefined}
                  className={styles.row}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(o.value)}
                >
                  <span className={styles.name}>
                    <span>{o.label}</span>
                    {o.tag && <span className={styles.tag}>{o.tag}</span>}
                  </span>
                  {o.value === value && <Check size={16} strokeWidth={2.25} aria-hidden />}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>,
    document.body
  );
}
