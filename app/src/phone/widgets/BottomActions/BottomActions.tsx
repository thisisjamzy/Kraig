'use client';

// The phone's bottom row (money planning brief, revision 4, 1.1; owner,
// 11 Dec 2026): replaces the tab bars in Money and Time. A Menu button
// that names the current section and page on one line ("Budget ·
// Overview") and opens the menu sheet, and a + button that opens the add
// sheet. Shown wherever the tab bars were (phoneMenu.ts's hasBottomActions).

import { useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Plus } from 'lucide-react';
import { hasBottomActions, menuLabel, menuModeOf } from '@/src/shared/config/phoneMenu';
import { useRecentProjectTracker } from '@/src/logic/menuSheet/useLogic';
import { MenuSheet } from '@/src/phone/widgets/MenuSheet/MenuSheet';
import { AddSheet } from '@/src/phone/widgets/AddSheet/AddSheet';
import styles from './BottomActions.module.css';

/** `at` stands in for the current path in the dev preview only. */
export function BottomActions({ at }: { at?: string } = {}) {
  const current = usePathname();
  const pathname = at ?? current;
  const [open, setOpen] = useState<'menu' | 'add' | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  useRecentProjectTracker(pathname);
  if (!hasBottomActions(pathname)) return null;

  const label = menuLabel(pathname);
  const mode = menuModeOf(pathname);
  const spoken = label.replace(' · ', ', ');

  return (
    <>
      <div className={styles.row}>
        <button ref={menuRef} type="button" className={styles.menu} aria-haspopup="dialog" aria-expanded={open === 'menu'} aria-label={`Open menu, current page ${spoken}`} onClick={() => setOpen('menu')}>
          {label}
        </button>
        <button ref={addRef} type="button" className={styles.add} aria-haspopup="dialog" aria-expanded={open === 'add'} aria-label="Add" onClick={() => setOpen('add')}>
          <Plus size={26} strokeWidth={2.25} aria-hidden />
        </button>
      </div>
      {open === 'menu' && (
        <MenuSheet
          pathname={pathname}
          initialMode={mode}
          onClose={() => {
            setOpen(null);
            menuRef.current?.focus();
          }}
          onAdd={() => setOpen('add')}
        />
      )}
      {open === 'add' && (
        <AddSheet
          mode={mode}
          onClose={() => {
            setOpen(null);
            addRef.current?.focus();
          }}
        />
      )}
    </>
  );
}
