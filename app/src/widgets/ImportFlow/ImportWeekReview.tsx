'use client';

// The Week tab of a Time file's review (brief 3 Dec 2026, data workflow, 4):
// the planned week as a calendar. Calendar events are greyed and fixed;
// Dreda's blocks the file doesn't touch are at reduced strength; new blocks
// have a dashed outline and a New tag; a moved block leaves a faint ghost at
// its old place and a cleared one is struck through there; clashes have an
// error outline. Date-only tasks sit in each day's all-day row. Clicking a
// block opens its row; dragging one moves it in the review only (nothing is
// written until Apply). Each day's header shows blocked hours against
// working hours. On phone it is one day with a day strip, clashes marked.

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { ReviewRow, TimeReview } from '@/src/shared/exchange/timeImport';
import { addDaysTo, minutesOf, timeOf } from '@/src/shared/exchange/dateTime';
import { hoursText } from '@/src/shared/exchange/blockChecks';
import { DAY_SHORT } from '@/src/shared/exchange/workingHours';
import { useNarrow } from './parts';
import s from './TimeImport.module.css';

const HOUR = 44;
const STEP = 5;

interface Props {
  review: TimeReview;
  isTicked: (r: ReviewRow) => boolean;
  onOpen: (rowKey: string) => void;
  onMove: (rowKey: string, block: { date: string; start: string; end: string }) => void;
}

export function ImportWeekReview({ review, isTicked, onOpen, onMove }: Props) {
  const narrow = useNarrow();
  const days = review.weekView.days;
  const taskRows = useMemo(() => review.rows.filter((r) => r.sheet === 'tasks' && r.action !== 'Delete'), [review.rows]);
  // On phone, open on the first day the file changes.
  const [day, setDay] = useState(() => Math.max(0, days.findIndex((d) => taskRows.some((r) => r.kind !== 'unchanged' && (r.block?.date === d || r.oldBlock?.date === d)))));

  // The hours shown: working hours and everything planned, to the hour.
  const { from, to } = useMemo(() => {
    let lo = 24 * 60;
    let hi = 0;
    for (const h of review.hours) if (h) {
      lo = Math.min(lo, minutesOf(h.start));
      hi = Math.max(hi, minutesOf(h.end));
    }
    const spans = [
      ...taskRows.flatMap((r) => [r.block, r.oldBlock]).filter((b) => b?.start && b?.end).map((b) => [b!.start!, b!.end!]),
      ...review.weekView.events.filter((e) => e.start && e.end).map((e) => [e.start!, e.end!]),
      ...review.weekView.others.map((o) => [o.start, o.end]),
    ];
    for (const [a, b] of spans) {
      lo = Math.min(lo, minutesOf(a));
      hi = Math.max(hi, minutesOf(b) || 24 * 60);
    }
    if (lo >= hi) [lo, hi] = [8 * 60, 18 * 60];
    return { from: Math.floor(lo / 60) * 60, to: Math.min(24 * 60, Math.ceil(hi / 60) * 60) };
  }, [review, taskRows]);

  const y = (time: string) => ((minutesOf(time) - from) / 60) * HOUR;
  const height = ((to - from) / 60) * HOUR;
  const shown = narrow ? [days[day]] : days;
  const clashOn = (date: string) => taskRows.some((r) => r.block?.date === date && r.tags.includes('clash'));

  return (
    <div className={s.flow}>
      {narrow && (
        <div className={s.strip} role="group" aria-label="Day">
          {days.map((d, i) => (
            <button key={d} type="button" aria-pressed={i === day} onClick={() => setDay(i)}>
              {DAY_SHORT[i]}
              <b>{Number(d.slice(8))}</b>
              {clashOn(d) && <span className={s.stripClash} aria-label="Time clash" />}
            </button>
          ))}
        </div>
      )}
      <div className={narrow ? s.dayView : s.week} style={{ ['--hour' as string]: `${HOUR}px` }}>
        <div className={s.corner} />
        {shown.map((d) => {
          const i = days.indexOf(d);
          const load = review.days[i];
          return (
            <div key={d} className={s.dayHead}>
              {DAY_SHORT[i]} <b>{Number(d.slice(8))}</b>
              {load && (
                <span className={s.dayLoad} data-over={load.blockedMinutes > load.workingMinutes} title={load.note ?? undefined}>
                  {hoursText(load.blockedMinutes)} of {hoursText(load.workingMinutes)}
                </span>
              )}
            </div>
          );
        })}
        <div className={s.corner}>All day</div>
        {shown.map((d) => (
          <div key={d} className={s.allDay}>
            {review.weekView.events.filter((e) => e.allDay && e.date === d).map((e, k) => (
              <span key={k} className={s.chip} data-fixed="true">
                {e.title}
              </span>
            ))}
            {taskRows.filter((r) => r.block?.date === d && !r.block.start).map((r) => (
              <button key={r.key} type="button" className={s.chip} onClick={() => onOpen(r.key)} style={{ opacity: isTicked(r) || r.kind === 'unchanged' ? 1 : 0.6 }}>
                {r.label}
              </button>
            ))}
          </div>
        ))}
        <div className={s.hoursCol} style={{ height }}>
          {Array.from({ length: (to - from) / 60 + 1 }, (_, k) => (
            <span key={k} className={s.hourLabel} style={{ top: k * HOUR }}>
              {timeOf(from + k * 60)}
            </span>
          ))}
        </div>
        {shown.map((d) => (
          <DayColumn key={d} date={d} index={days.indexOf(d)} review={review} rows={taskRows} height={height} y={y} isTicked={isTicked} onOpen={onOpen} onMove={onMove} days={days} />
        ))}
      </div>
      <p className={s.legend}>
        <span>Dashed: new</span>
        <span>Faint outline: where a moved task was</span>
        <span>Grey: calendar events (fixed)</span>
        <span>Drag a block to move it here; nothing is saved until Apply.</span>
      </p>
    </div>
  );
}

function DayColumn({
  date,
  index,
  review,
  rows,
  height,
  y,
  isTicked,
  onOpen,
  onMove,
  days,
}: {
  date: string;
  index: number;
  review: TimeReview;
  rows: ReviewRow[];
  height: number;
  y: (t: string) => number;
  isTicked: (r: ReviewRow) => boolean;
  onOpen: (key: string) => void;
  onMove: Props['onMove'];
  days: string[];
}) {
  const hours = review.hours[index];
  const col = useRef<HTMLDivElement>(null);
  const drag = useRef<{ key: string; x: number; y: number; moved: boolean; start: number; length: number; date: string } | null>(null);
  const [preview, setPreview] = useState<{ key: string; date: string; start: number } | null>(null);

  function begin(e: PointerEvent<HTMLButtonElement>, r: ReviewRow) {
    if (!r.block?.start || !r.block.end) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { key: r.key, x: e.clientX, y: e.clientY, moved: false, start: minutesOf(r.block.start), length: minutesOf(r.block.end) - minutesOf(r.block.start), date: r.block.date! };
  }
  function moveTo(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dy) < 4 && Math.abs(dx) < 4) return;
    d.moved = true;
    const width = col.current?.offsetWidth ?? 100;
    const shiftDays = Math.round(dx / width);
    const at = Math.max(0, Math.min(24 * 60 - d.length, Math.round((d.start + (dy / HOUR) * 60) / STEP) * STEP));
    const dayIndex = Math.max(0, Math.min(6, days.indexOf(d.date) + shiftDays));
    setPreview({ key: d.key, date: days[dayIndex] ?? d.date, start: at });
  }
  function finish(r: ReviewRow) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved || !preview) {
      setPreview(null);
      onOpen(r.key);
      return;
    }
    onMove(r.key, { date: preview.date, start: timeOf(preview.start), end: timeOf(preview.start + d.length) });
    setPreview(null);
  }
  function keys(e: KeyboardEvent<HTMLButtonElement>, r: ReviewRow) {
    if (!r.block?.start || !r.block.end || !r.block.date) return;
    const start = minutesOf(r.block.start);
    const length = minutesOf(r.block.end) - start;
    let next = start;
    let date = r.block.date;
    if (e.key === 'ArrowUp') next = Math.max(0, start - 15);
    else if (e.key === 'ArrowDown') next = Math.min(24 * 60 - length, start + 15);
    else if (e.key === 'ArrowLeft') date = addDaysTo(date, -1);
    else if (e.key === 'ArrowRight') date = addDaysTo(date, 1);
    else return;
    e.preventDefault();
    onMove(r.key, { date, start: timeOf(next), end: timeOf(next + length) });
  }

  // Blocks that overlap sit side by side, so a clash can be read.
  const placed = rows
    .filter((r) => r.block?.start && r.block.end && (preview?.key === r.key ? preview.date : r.block.date) === date)
    .map((r) => {
      const p = preview?.key === r.key ? preview : null;
      const a = p ? p.start : minutesOf(r.block!.start!);
      return { r, p, a, b: a + minutesOf(r.block!.end!) - minutesOf(r.block!.start!) };
    })
    .sort((x, z) => x.a - z.a || z.b - x.b);
  const lanes = new Map<string, { lane: number; of: number }>();
  for (let i = 0; i < placed.length; ) {
    // A cluster: blocks linked by overlap.
    let end = placed[i].b;
    let j = i + 1;
    while (j < placed.length && placed[j].a < end) end = Math.max(end, placed[j++].b);
    const laneEnds: number[] = [];
    const cluster = placed.slice(i, j).map((x) => {
      let lane = laneEnds.findIndex((e) => e <= x.a);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = x.b;
      return { key: x.r.key, lane };
    });
    for (const c of cluster) lanes.set(c.key, { lane: c.lane, of: laneEnds.length });
    i = j;
  }
  const top = (t: string) => Math.max(0, y(t));
  const tall = (a: string, b: string) => Math.max(14, y(b) - y(a));
  return (
    <div ref={col} className={s.dayCol} style={{ height }}>
      {!hours ? (
        <div className={s.off} style={{ top: 0, height }} />
      ) : (
        <>
          <div className={s.off} style={{ top: 0, height: Math.max(0, y(hours.start)) }} />
          <div className={s.off} style={{ top: y(hours.end), height: Math.max(0, height - y(hours.end)) }} />
        </>
      )}
      {review.weekView.events.filter((e) => !e.allDay && e.date === date && e.start && e.end).map((e, k) => (
        <div key={`e${k}`} className={s.fixed} style={{ top: top(e.start!), height: tall(e.start!, e.end!) }}>
          {e.title}
        </div>
      ))}
      {review.weekView.others.filter((o) => o.date === date).map((o, k) => (
        <div key={`o${k}`} className={s.fixed} data-kind="other" style={{ top: top(o.start), height: tall(o.start, o.end) }}>
          {o.title}
        </div>
      ))}
      {rows.filter((r) => r.oldBlock?.date === date && r.oldBlock.start && r.oldBlock.end && r.values.block).map((r) => {
        const cleared = !r.block?.start;
        return (
          <div key={`g${r.key}`} className={s.ghost} data-cleared={cleared} style={{ top: top(r.oldBlock!.start!), height: tall(r.oldBlock!.start!, r.oldBlock!.end!) }} aria-hidden>
            {cleared ? r.label : null}
          </div>
        );
      })}
      {placed.map(({ r, p, a, b }) => {
        const start = timeOf(a);
        const end = timeOf(b);
        const lane = lanes.get(r.key) ?? { lane: 0, of: 1 };
        const unchanged = r.kind === 'unchanged';
        return (
          <button
            key={r.key}
            type="button"
            className={s.block}
            data-new={r.kind === 'new'}
            data-clash={r.tags.includes('clash')}
            data-dragging={Boolean(p)}
            style={{ top: top(start), height: tall(start, end), left: `calc(${(lane.lane / lane.of) * 100}% + 3px)`, width: `calc(${100 / lane.of}% - 6px)`, right: 'auto', opacity: unchanged ? 0.5 : isTicked(r) ? 1 : 0.65 }}
            aria-label={`${r.label}, ${start} to ${end}${r.tags.includes('clash') ? ', time clash' : ''}. Arrow keys move it.`}
            onPointerDown={(e) => begin(e, r)}
            onPointerMove={moveTo}
            onPointerUp={() => finish(r)}
            onPointerCancel={() => {
              drag.current = null;
              setPreview(null);
            }}
            onKeyDown={(e) => keys(e, r)}
          >
            {r.kind === 'new' && <span className={s.blockNew}>New</span>}
            {r.label}
            {tall(start, end) >= 30 && (
              <>
                <br />
                {start} to {end}
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
