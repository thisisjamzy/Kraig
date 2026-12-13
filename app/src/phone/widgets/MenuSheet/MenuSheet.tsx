'use client';

// The phone menu sheet (money planning brief, revision 4, 1.2; frames N2
// and N8): all navigation in one dark sheet. Top to bottom: Menu and the
// Money | Time switch, the four main places, the current section's pages
// (Budget's pages, or Time's projects), More, then Close menu and +.
// Closes by Close menu, the scrim, a drag down or Escape; focus stays
// inside while it is open and returns to the Menu button after.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { CalendarDays, Check, Folder, House, Layers, List, PieChart, Plus, Repeat, ShoppingBag, Sun, Target, Zap, type LucideIcon } from 'lucide-react';
import { BUDGET_PAGES, BUDGET_PAGES_BUILT, MENU_MORE, MENU_PLACES, budgetPageOf, currentPlace, type BudgetPageId } from '@/src/shared/config/phoneMenu';
import type { AppMode } from '@/src/shared/config/pageTree';
import { useBudgetTotals, useMoneyMenu, useTimeMenu } from '@/src/logic/menuSheet/useLogic';
import { formatMoney } from '@/src/widgets/Money/Money';
import styles from './MenuSheet.module.css';

const PLACE_ICON: Record<string, LucideIcon> = {
  home: House,
  insights: PieChart,
  budget: List,
  payments: CalendarDays,
  today: Sun,
  calendar: CalendarDays,
  tasks: Check,
  projects: Folder,
};

const BUDGET_ICON: Record<BudgetPageId, LucideIcon> = {
  overview: Layers,
  expenses: ShoppingBag,
  income: Zap,
  savings: Target,
  transfers: Repeat,
};

export function MenuSheet({ pathname, initialMode, onClose, onAdd }: { pathname: string | null; initialMode: AppMode; onClose: () => void; onAdd: () => void }) {
  const [mode, setMode] = useState<AppMode>(initialMode);
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const [offset, setOffset] = useState(0);

  // Focus the sheet, trap Tab inside it, close on Escape.
  useEffect(() => {
    const sheet = sheetRef.current;
    // Focus lands on the sheet itself, so nothing shows a focus ring until Tab.
    sheet?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !sheet) return;
      const items = [...sheet.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Choosing a place closes the sheet; the link does the navigation.
  const go = () => onClose();
  // The current place is only marked in the mode you are in.
  const place = mode === initialMode ? currentPlace(pathname) : null;

  return (
    <div className={styles.layer}>
      <div className={styles.scrim} onClick={onClose} aria-hidden />
      <div
        ref={sheetRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        tabIndex={-1}
        style={offset ? { transform: `translateY(${offset}px)` } : undefined}
      >
        <div
          className={styles.grabber}
          onPointerDown={(e) => {
            drag.current = e.clientY;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => drag.current !== null && setOffset(Math.max(0, e.clientY - drag.current))}
          onPointerUp={() => {
            const moved = offset;
            drag.current = null;
            setOffset(0);
            if (moved > 80) onClose();
          }}
          aria-hidden
        >
          <span />
        </div>
        <div className={styles.scroll}>
          <div className={styles.head}>
            <h2 className={styles.title}>Menu</h2>
            <div className={styles.switch} role="radiogroup" aria-label="Mode">
              {(['money', 'time'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} className={styles.segment} data-on={mode === m || undefined} onClick={() => setMode(m)}>
                  {m === 'money' ? 'Money' : 'Time'}
                </button>
              ))}
            </div>
          </div>
          {mode === 'money' ? <MoneyContent pathname={pathname} place={place} onGo={go} /> : <TimeContent place={place} onGo={go} />}
        </div>
        <div className={styles.foot}>
          <button type="button" className={styles.close} onClick={onClose}>
            Close menu
          </button>
          <button type="button" className={styles.plus} aria-label="Add" onClick={onAdd}>
            <Plus size={26} strokeWidth={2.25} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}

function Places({ mode, place, meta, onGo }: { mode: AppMode; place: string | null; meta: Record<string, string | null>; onGo: () => void }) {
  return (
    <nav className={styles.places} aria-label={mode === 'money' ? 'Money' : 'Time'}>
      {MENU_PLACES[mode].map((p) => {
        const Icon = PLACE_ICON[p.id];
        const on = place === p.id;
        const text = meta[p.id] ?? (on ? 'Open' : null);
        return (
          <Link key={p.id} href={p.href} className={styles.tile} data-on={on || undefined} aria-current={on ? 'page' : undefined} onClick={onGo}>
            <Icon size={20} strokeWidth={2} aria-hidden />
            <span className={styles.tileLabel}>{p.label}</span>
            {text && <span className={styles.tileMeta}>{text}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={label}>
      <h3 className={styles.sectionLabel}>{label}</h3>
      {children}
    </section>
  );
}

function More({ mode, onGo }: { mode: AppMode; onGo: () => void }) {
  return (
    <Section label="More">
      <div className={styles.chips}>
        {MENU_MORE[mode].map((l) => (
          <Link key={l.label} href={l.href} className={styles.chip} onClick={onGo}>
            {l.label}
          </Link>
        ))}
      </div>
    </Section>
  );
}

function MoneyContent({ pathname, place, onGo }: { pathname: string | null; place: string | null; onGo: () => void }) {
  const v = useMoneyMenu();
  const budgetPage = budgetPageOf(pathname);
  const pages = BUDGET_PAGES.filter((p) => BUDGET_PAGES_BUILT.includes(p.id));
  return (
    <>
      <Places mode="money" place={place} meta={{ payments: v.paymentsDue ? `${v.paymentsDue} due` : null }} onGo={onGo} />
      {place === 'budget' && <BudgetPages budgetPage={budgetPage} pages={pages} onGo={onGo} />}
      <More mode="money" onGo={onGo} />
    </>
  );
}

/** Budget's pages with each area's total (1.2), for the month the page shows. */
function BudgetPages({ budgetPage, pages, onGo }: { budgetPage: BudgetPageId | null; pages: typeof BUDGET_PAGES; onGo: () => void }) {
  const { totals, loading } = useBudgetTotals();
  return (
        <Section label="Budget pages">
          <ul className={styles.rows}>
            {pages.map((p) => {
              const Icon = BUDGET_ICON[p.id];
              const on = budgetPage === p.id;
              return (
                <li key={p.id}>
                  <Link href={p.href} className={styles.row} data-on={on || undefined} aria-current={on ? 'page' : undefined} onClick={onGo}>
                    <Icon size={20} strokeWidth={2} aria-hidden />
                    <span className={styles.rowLabel}>{p.label}</span>
                    {p.id === 'overview' ? <span className={styles.rowMeta}>Everything at once</span> : !loading && <span className={styles.rowMeta} data-mono>{formatMoney(totals[p.id])}</span>}
                    {on && <span className={styles.dot} aria-hidden />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Section>
  );
}

function TimeContent({ place, onGo }: { place: string | null; onGo: () => void }) {
  const v = useTimeMenu();
  return (
    <>
      <Places mode="time" place={place} meta={{ today: v.running ? 'Now' : null, tasks: v.late ? `${v.late} late` : null }} onGo={onGo} />
      {v.projects.length > 0 && (
        <Section label="Your projects">
          <ul className={styles.rows}>
            {v.projects.map((p) => (
              <li key={p.id}>
                <Link href={`/projects/${encodeURIComponent(p.id)}`} className={styles.row} onClick={onGo}>
                  <span className={styles.projectDot} style={{ background: `var(--label-${p.hue}-solid)` }} aria-hidden />
                  <span className={styles.rowLabel}>{p.name}</span>
                  <span className={styles.rowMeta}>{p.open === 1 ? '1 task' : `${p.open} tasks`}</span>
                </Link>
              </li>
            ))}
            {v.moreProjects && (
              <li>
                <Link href="/projects/all" className={styles.row} onClick={onGo}>
                  <span className={styles.rowLabel}>All projects</span>
                </Link>
              </li>
            )}
          </ul>
        </Section>
      )}
      <More mode="time" onGo={onGo} />
    </>
  );
}
