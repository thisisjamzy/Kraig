'use client';

// The + button's sheet (money planning brief, revision 4, 1.3): not
// designed yet, so a plain list of what can be added in the current mode,
// each opening its existing form. Kept behind this one component so the
// design can replace it.

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ADD_ACTIONS } from '@/src/shared/config/phoneMenu';
import type { AppMode } from '@/src/shared/config/pageTree';
import { Modal } from '@/src/widgets/Modal/Modal';
import styles from './AddSheet.module.css';

export function AddSheet({ mode, onClose }: { mode: AppMode; onClose: () => void }) {
  return (
    <Modal sheet title="Add" onClose={onClose}>
      <ul className={styles.list}>
        {ADD_ACTIONS[mode].map((a) => (
          <li key={a.label}>
            <Link href={a.href} className={styles.row} onClick={onClose}>
              <span>{a.label}</span>
              <ChevronRight size={18} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
