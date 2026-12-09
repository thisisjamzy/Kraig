'use client';

// Pieces the phone Debts screens share: the top bars, a debt row, a menu
// sheet row. Styles in DebtsPhone.module.css.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DebtRing, type DebtRingState } from '@/src/widgets/Debts/DebtRing';
import { formatMoney } from '@/src/widgets/Money/Money';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import styles from './DebtsPhone.module.css';

export function BackButton({ fallback }: { fallback: string }) {
  const goBack = useGoBack();
  return (
    <button type="button" className={styles.circle} onClick={() => goBack(fallback)} aria-label="Back">
      <ChevronLeft size={20} strokeWidth={2} />
    </button>
  );
}

/** A big title on the left (D01) or a small centred one (D03, D16). */
export function TopBar({ title, fallback, right, big = false }: { title: string; fallback: string; right?: ReactNode; big?: boolean }) {
  if (big) {
    return (
      <header className={styles.top}>
        <BackButton fallback={fallback} />
        <h1 className={styles.bigTitle}>{title}</h1>
        {right}
      </header>
    );
  }
  return (
    <header className={styles.top} data-centred>
      <BackButton fallback={fallback} />
      <h1 className={styles.smallTitle}>{title}</h1>
      {right ?? <span />}
    </header>
  );
}

export interface PhoneDebtRow {
  id: string;
  name: string;
  line: string;
  amount: number;
  unit?: string;
  ring: { share: number; state: DebtRingState };
}

export function DebtRowLink({ row }: { row: PhoneDebtRow }) {
  return (
    <Link href={`/debts/${encodeURIComponent(row.id)}`} className={styles.row}>
      <DebtRing size={36} share={row.ring.share} state={row.ring.state} />
      <span className={styles.rowText}>
        <span className={styles.rowName}>{row.name}</span>
        <span className={styles.rowLine}>{row.line}</span>
      </span>
      <span className={styles.rowEnd}>
        <span className={styles.rowAmount}>{formatMoney(row.amount)}</span>
        {row.unit && <span className={styles.rowUnit}>{row.unit}</span>}
      </span>
    </Link>
  );
}

export function MenuRow({
  icon,
  tone,
  title,
  sub,
  onClick,
  href,
}: {
  icon: ReactNode;
  tone: 'purple' | 'green' | 'blue' | 'amber' | 'grey';
  title: string;
  sub: string;
  onClick?: () => void;
  href?: string;
}) {
  const body = (
    <>
      <span className={styles.menuIcon} data-tone={tone}>
        {icon}
      </span>
      <span className={styles.rowText}>
        <span className={styles.rowName}>{title}</span>
        <span className={styles.rowLine}>{sub}</span>
      </span>
      <ChevronRight size={18} className={styles.chevron} />
    </>
  );
  if (href) {
    return (
      <Link href={href} className={styles.menuRow}>
        {body}
      </Link>
    );
  }
  return (
    <button type="button" className={styles.menuRow} onClick={onClick}>
      {body}
    </button>
  );
}

export { styles as phoneStyles };
