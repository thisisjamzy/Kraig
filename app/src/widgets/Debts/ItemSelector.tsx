'use client';

// The item selector (docs/screens/debts/README.md; W3A, D09A, D04P step
// 4): one component, two presentations.
//   - popover (web and tablet): 400 wide, anchored to the Assign or Add
//     items control with its right edge lined up with the control's,
//     opening above when there is no room below.
//   - sheet (phone): a bottom sheet over a scrim.
// Search, items grouped by basket, checkbox rows ("name, due date" and the
// amount) tinted when ticked, oversized items allowed with a "would cover
// part of it" line, items already on this loan greyed, a green summary bar,
// Cancel and the confirm. Esc and a click outside close without saving.
// The rules are in src/viewmodels/itemSelector.ts.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

const noSubscribe = () => () => {};
import { createPortal } from 'react-dom';
import { Check, Search } from 'lucide-react';
import { itemLabel, selectedWords, selectorView, toggleSelected, type SelectableItem } from '@/src/viewmodels/itemSelector';
import styles from './Debts.module.css';

const WIDTH = 400;
const GAP = 8;
const MARGIN = 16;

export function ItemSelector({
  presentation,
  anchor,
  title,
  description,
  items,
  amount,
  initial = [],
  dueFrom,
  format,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  presentation: 'popover' | 'sheet';
  /** The control it opens from (popover only). */
  anchor?: HTMLElement | null;
  title: string;
  description?: string;
  items: SelectableItem[];
  /** How much there is to assign. */
  amount: number;
  initial?: string[];
  dueFrom?: Date | null;
  format: (n: number) => string;
  /** "Assign 2 items" (web) or "Add 2 items, 45,000" (phone). */
  confirmLabel: (count: number, used: number) => string;
  onConfirm: (ids: string[]) => void;
  onCancel: () => void;
}) {
  // Portals only in the browser, after hydration (no server mismatch).
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [selected, setSelected] = useState<string[]>(initial);
  const [query, setQuery] = useState('');
  const view = useMemo(() => selectorView(items, { amount, selected, query, dueFrom }, format), [items, amount, selected, query, dueFrom, format]);
  const ref = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(onCancel);
  useEffect(() => {
    cancelRef.current = onCancel;
  });

  // Place the popover beside its control.
  useLayoutEffect(() => {
    const el = ref.current;
    if (presentation !== 'popover' || !el) return;
    function place() {
      if (!el) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(WIDTH, vw - MARGIN * 2);
      const r = anchor?.getBoundingClientRect() ?? { right: vw - MARGIN, top: vh / 2, bottom: vh / 2 };
      const left = Math.max(MARGIN, Math.min(r.right - width, vw - MARGIN - width));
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
  }, [presentation, anchor, view.groups.length]);

  // Esc, and a click outside, close without saving.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cancelRef.current();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || anchor?.contains(target)) return;
      cancelRef.current();
    };
    document.addEventListener('keydown', onKey);
    if (presentation === 'popover') document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [presentation, anchor]);

  const body = (
    <div ref={ref} className={styles.selector} data-presentation={presentation} role="dialog" aria-modal={presentation === 'sheet' || undefined} aria-label={title}>
      {presentation === 'sheet' && <span className={styles.grabber} aria-hidden />}
      <div className={styles.selectorHead}>
        <h2 className={styles.selectorTitle}>{title}</h2>
        {description && <p className={styles.selectorText}>{description}</p>}
        <label className={styles.selectorSearch}>
          <Search size={16} aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items or baskets" aria-label="Search items or baskets" />
        </label>
      </div>
      <div className={styles.selectorList}>
        {view.empty && <p className={styles.selectorEmpty}>{query ? 'No items match.' : 'No basket items to choose from.'}</p>}
        {view.groups.map((g) => (
          <div key={g.bucketId} role="group" aria-label={g.bucketName}>
            <p className={styles.selectorGroup}>{g.bucketName}</p>
            {g.rows.map((row) => (
              <label key={row.item.id} className={styles.selectorRow} data-selected={row.selected || undefined} data-disabled={row.disabled || undefined}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={row.selected}
                  disabled={row.disabled}
                  onChange={() => setSelected((s) => toggleSelected(s, row))}
                />
                <span className={styles.selectorName}>
                  <span>{itemLabel(row.item, presentation === 'popover')}</span>
                  {row.note && <span className={styles.selectorNote}>{row.note}</span>}
                </span>
                <span className={styles.selectorAmount}>{format(row.item.amount)}</span>
              </label>
            ))}
          </div>
        ))}
      </div>
      <div className={styles.selectorSummary} data-empty={view.selectedCount === 0 || undefined} aria-live="polite">
        <span>
          {view.selectedCount > 0 && <Check size={14} aria-hidden />} {selectedWords(view.selectedCount)}
        </span>
        <span className={styles.selectorSummaryAmount}>
          {format(view.used)} of {format(view.amount)}
        </span>
      </div>
      <div className={styles.selectorFooter}>
        <button type="button" className={styles.buttonGhost} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={styles.buttonPrimary} disabled={view.selectedCount === 0} onClick={() => onConfirm(selected.filter((id) => items.some((i) => i.id === id && !i.onThisLoan)))}>
          {confirmLabel(view.selectedCount, view.used)}
        </button>
      </div>
    </div>
  );

  if (!mounted) return null;
  if (presentation === 'popover') return createPortal(body, document.body);
  return createPortal(
    <div className={styles.scrim} data-sheet onClick={(e) => e.target === e.currentTarget && onCancel()}>
      {body}
    </div>,
    document.body
  );
}
