'use client';

// The payments month on a phone, drawn from Dreda.figcraft `Calendar /
// Phone`: the year over the month name with round previous and next
// buttons; a white card of days (Monday first) where a day with payments
// carries a short mark (danger when one is late, brand otherwise) and today
// is a filled brand circle; then the chosen day ("Saturday 14", what's due)
// with each payment as a card with a coloured edge. Tapping an open payment
// marks it paid; a paid one opens its item.
// B9 (money planning brief, revision 4, 5.4): hold an open payment (or drag
// it with a mouse) and drop it on another day; `onDrop` then asks (B10).
// Escape, or letting go on its own day or off the calendar, cancels.

import { movedFromText } from '@/src/widgets/ChangeDate/ChangeDateSheet';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MonthPayment } from '@/src/logic/planning/usePaymentsTab';
import styles from './PaymentsCalendar.module.css';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const amount = (n: number) => Math.round(n).toLocaleString('en-US');

export function PaymentsCalendar({
  month,
  onMonth,
  payments,
  onOpen,
  onDrop,
}: {
  month: string;
  onMonth: (delta: number) => void;
  payments: MonthPayment[];
  onOpen: (payment: MonthPayment) => void;
  onDrop?: (payment: MonthPayment, to: Date) => void;
}) {
  const drag = useDragPayment(onDrop);
  const [y, m] = month.split('-').map(Number);
  const todayIso = iso(new Date());
  const [picked, setPicked] = useState<string | null>(null);
  const first = new Date(y, m - 1, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(y, m, 0).getDate();
  const cells = Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => new Date(y, m - 1, 1 - lead + i));
  const byDay = new Map<string, MonthPayment[]>();
  for (const p of payments) byDay.set(iso(p.due), [...(byDay.get(iso(p.due)) ?? []), p]);
  const fallback = todayIso.slice(0, 7) === month ? todayIso : `${month}-01`;
  const shown = picked && picked.slice(0, 7) === month ? picked : fallback;
  const list = byDay.get(shown) ?? [];
  const shownDate = new Date(`${shown}T00:00:00`);
  const due = list.filter((p) => p.status !== 'paid').reduce((s, p) => s + p.remaining, 0);

  return (
    <section className={styles.wrap} aria-label="Payments calendar">
      <header className={styles.head}>
        <span className={styles.titles}>
          <span className={styles.year}>{y}</span>
          <span className={styles.month}>{first.toLocaleDateString('en-GB', { month: 'long' })}</span>
        </span>
        <button type="button" className={styles.round} onClick={() => onMonth(-1)} aria-label="Previous month">
          <ChevronLeft size={18} strokeWidth={2} />
        </button>
        <button type="button" className={styles.round} onClick={() => onMonth(1)} aria-label="Next month">
          <ChevronRight size={18} strokeWidth={2} />
        </button>
      </header>

      <div className={styles.card}>
        <div className={styles.grid}>
          {WEEKDAYS.map((w, i) => (
            <span key={i} className={styles.weekday} aria-hidden>
              {w}
            </span>
          ))}
          {cells.map((d) => {
            const key = iso(d);
            const items = byDay.get(key) ?? [];
            const late = items.some((p) => p.status === 'overdue');
            const open = items.some((p) => p.status !== 'paid');
            return (
              <button
                key={key}
                type="button"
                className={styles.day}
                data-day={key}
                data-drop={drag.state?.over === key || undefined}
                data-from={drag.state && iso(drag.state.payment.due) === key ? true : undefined}
                data-outside={d.getMonth() !== m - 1 || undefined}
                data-today={key === todayIso || undefined}
                aria-pressed={key === shown}
                aria-label={`${d.toDateString()}, ${items.length} ${items.length === 1 ? 'payment' : 'payments'}`}
                onClick={() => setPicked(key)}
              >
                <span className={styles.num}>{d.getDate()}</span>
                <span className={styles.mark} data-tone={items.length ? (late ? 'late' : open ? 'open' : 'paid') : undefined} aria-hidden />
              </button>
            );
          })}
        </div>
      </div>

      {drag.state && (
        <p className={styles.dragNote} role="status">
          {drag.state.over && drag.state.over !== iso(drag.state.payment.due)
            ? `Moving ${drag.state.payment.name} to ${new Date(`${drag.state.over}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}. Let go to drop it there.`
            : `Moving ${drag.state.payment.name}. Drop it on another day.`}
        </p>
      )}
      {drag.state && (
        <span className={styles.dragChip} style={{ left: drag.state.x, top: drag.state.y }} aria-hidden>
          <span className={styles.dragDot} />
          {drag.state.payment.name}
          <strong>{amount(drag.state.payment.remaining)}</strong>
        </span>
      )}

      <div className={styles.dayHead}>
        <span className={styles.dayTitle}>{shownDate.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric' })}</span>
        <span className={styles.daySub}>{list.length ? `${list.length} ${list.length === 1 ? 'payment' : 'payments'}${due ? ` · ${amount(due)} to pay` : ' · all paid'}` : 'Nothing due'}</span>
      </div>
      {list.map((p) => (
        <button
          key={p.id}
          type="button"
          className={styles.item}
          data-tone={p.status === 'overdue' ? 'late' : p.status === 'paid' ? 'paid' : 'open'}
          data-dragging={drag.state?.payment.id === p.id || undefined}
          onClick={() => (drag.consumeClick() ? undefined : onOpen(p))}
          onPointerDown={onDrop && p.status !== 'paid' ? (e) => drag.start(e, p) : undefined}
          onContextMenu={onDrop ? (e) => e.preventDefault() : undefined}
        >
          <span className={styles.itemName}>{p.name}</span>
          <span className={styles.itemMeta}>
            {p.status === 'paid' ? `Paid · ${amount(p.paid)}` : `${p.status === 'overdue' ? 'Overdue · ' : ''}${amount(p.remaining)} to pay`} · {p.bucketName}
          </span>
          {p.movedFrom && <span className={styles.itemMoved}>{movedFromText(p.movedFrom)}</span>}
          {onDrop && p.status !== 'paid' && <span className={styles.itemHint}>Hold and drag to move</span>}
        </button>
      ))}
    </section>
  );
}

interface DragState {
  payment: MonthPayment;
  x: number;
  y: number;
  /** The day under the pointer (yyyy-MM-dd), or null. */
  over: string | null;
}

/** Long press (touch) or a short drag (mouse) on a payment, then drop on a day. */
function useDragPayment(onDrop?: (payment: MonthPayment, to: Date) => void) {
  const [state, setState] = useState<DragState | null>(null);
  const pending = useRef<{ payment: MonthPayment; x: number; y: number; timer: number | null; pointerId: number; mouse: boolean } | null>(null);
  const live = useRef<DragState | null>(null);
  const clicked = useRef(false);
  const beginRef = useRef<((x: number, y: number) => void) | null>(null);

  useEffect(() => {
    function dayAt(x: number, y: number): string | null {
      const el = document.elementFromPoint(x, y)?.closest('[data-day]');
      return el?.getAttribute('data-day') ?? null;
    }
    function begin(x: number, y: number) {
      const p = pending.current;
      if (!p) return;
      if (p.timer) window.clearTimeout(p.timer);
      live.current = { payment: p.payment, x, y, over: dayAt(x, y) };
      setState(live.current);
      navigator.vibrate?.(10);
    }
    function move(e: PointerEvent) {
      const p = pending.current;
      if (!p || e.pointerId !== p.pointerId) return;
      if (!live.current) {
        const far = Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8;
        if (far && p.mouse) begin(e.clientX, e.clientY);
        else if (far) cancel();
        return;
      }
      e.preventDefault();
      live.current = { ...live.current, x: e.clientX, y: e.clientY, over: dayAt(e.clientX, e.clientY) };
      setState(live.current);
    }
    function up(e: PointerEvent) {
      const p = pending.current;
      if (!p || e.pointerId !== p.pointerId) return;
      const s = live.current;
      if (s) {
        clicked.current = true;
        const from = `${s.payment.due.getFullYear()}-${String(s.payment.due.getMonth() + 1).padStart(2, '0')}-${String(s.payment.due.getDate()).padStart(2, '0')}`;
        if (s.over && s.over !== from) onDrop?.(s.payment, new Date(`${s.over}T00:00:00`));
      }
      cancel();
    }
    function cancel() {
      if (pending.current?.timer) window.clearTimeout(pending.current.timer);
      pending.current = null;
      live.current = null;
      setState(null);
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && live.current) cancel();
    }
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
    beginRef.current = begin;
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
    };
  }, [onDrop]);

  function start(e: ReactPointerEvent, payment: MonthPayment) {
    if (e.button !== 0) return;
    const mouse = e.pointerType === 'mouse';
    const x = e.clientX;
    const y = e.clientY;
    pending.current = { payment, x, y, pointerId: e.pointerId, mouse, timer: mouse ? null : window.setTimeout(() => beginRef.current?.(x, y), 450) };
  }

  return {
    state,
    start,
    /** A drop ends with a click on the row: swallow it. */
    consumeClick: () => {
      const was = clicked.current;
      clicked.current = false;
      return was;
    },
  };
}
