'use client';

// Bringing the Time file back (brief 3 Dec 2026, data workflow, 4 to 6.1):
// drop the file, review it (Week tab first, then a tab per sheet with
// counts), check the counts on Ready to apply, apply, then Open the week,
// Download report or Undo. Logic in src/logic/timeImport/useTimeImport.ts.

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { TimeImport } from '@/src/logic/timeImport/useTimeImport';
import { blockText, TAG_LABELS, tabCounts, type ReviewRow, type SheetKey } from '@/src/shared/exchange/timeImport';
import { weekLine } from '@/src/shared/exchange/applyPlan';
import { weekMonday } from '@/src/shared/exchange/dateTime';
import { tally } from '@/src/shared/import/importRunner';
import { ImportWeekReview } from './ImportWeekReview';
import { listWords, plural } from './parts';
import s from './TimeImport.module.css';

type Tab = 'week' | SheetKey;
const SHEETS: { key: SheetKey; label: string }[] = [
  { key: 'tasks', label: 'Tasks' },
  { key: 'projects', label: 'Projects' },
  { key: 'recurring', label: 'Recurring' },
  { key: 'priorities', label: 'Priorities' },
  { key: 'folders', label: 'Folders' },
  { key: 'areas', label: 'Areas' },
];

export function TimeImportFlow({ v, onCancel }: { v: TimeImport; onCancel?: () => void }) {
  if (v.step === 'upload') return <Upload v={v} />;
  if (v.step === 'columns') return <Columns v={v} onCancel={onCancel} />;
  if (v.step === 'review') return <Review v={v} onCancel={onCancel} />;
  if (v.step === 'ready') return <Ready v={v} />;
  return <Progress v={v} />;
}

function Upload({ v }: { v: TimeImport }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={s.flow}>
      <label
        className={s.drop}
        data-over={over}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) void v.actions.handleFile(f);
        }}
      >
        <b>Drop the returned file here</b>
        <span>or choose it. The .xlsx your AI sent back.</span>
        <input
          ref={input}
          className={s.srOnly}
          type="file"
          accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void v.actions.handleFile(f);
            e.target.value = '';
          }}
        />
      </label>
      {v.error && (
        <p className={s.error} role="alert">
          {v.error}
        </p>
      )}
    </div>
  );
}

/** Headers that match no column (as the 24 Nov import's columns step): pick each one's field, or Ignore. */
function Columns({ v, onCancel }: { v: TimeImport; onCancel?: () => void }) {
  const sheets = [...new Set(v.questions.map((q) => q.sheet))];
  return (
    <div className={s.flow}>
      <p className={s.fileLine}>
        <b>{v.fileName}</b>
      </p>
      <p className={s.notes}>Some columns are named differently from Dreda&rsquo;s. Which field does each one fill? Likely matches are chosen; your choices are remembered for next time.</p>
      {sheets.map((sheet) => (
        <div key={sheet} className={s.card}>
          <p className={s.cardTitle}>{sheet}</p>
          <ul className={s.columnList}>
            {v.questions.filter((q) => q.sheet === sheet).map((q) => {
              const value = v.columns[sheet]?.[q.header] ?? 'ignore';
              return (
                <li key={q.header} className={s.columnRow}>
                  <span className={s.columnText}>
                    <b>{q.header}</b>
                    <span>{q.samples.join(' · ') || 'Empty'}</span>
                  </span>
                  <select className={s.select} value={value} onChange={(e) => v.actions.chooseColumn(sheet, q.header, e.target.value)} aria-label={`Field for ${q.header}`}>
                    <option value="ignore">Ignore</option>
                    {q.options.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label}
                        {o.key === q.suggested ? ' (suggested)' : ''}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {v.columnsProblem && (
        <p className={s.error} role="alert">
          {v.columnsProblem}
        </p>
      )}
      {v.error && (
        <p className={s.error} role="alert">
          {v.error}
        </p>
      )}
      <div className={s.actions} data-end="true">
        <button type="button" className={s.link} onClick={() => (v.actions.reset(), onCancel?.())}>
          Choose another file
        </button>
        <button type="button" className={s.button} data-primary disabled={Boolean(v.columnsProblem)} onClick={() => void v.actions.confirmColumns()}>
          Continue
        </button>
      </div>
    </div>
  );
}

function Review({ v, onCancel }: { v: TimeImport; onCancel?: () => void }) {
  const review = v.review;
  const hasWeek = Boolean(review?.rows.some((r) => r.sheet === 'tasks' && r.block?.date));
  const [tab, setTab] = useState<Tab>(hasWeek ? 'week' : 'tasks');
  const [showUnchanged, setShowUnchanged] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const counts = useMemo(() => (review ? tabCounts(review) : null), [review]);
  if (!review || !counts) return <p className={s.empty}>Reading the file…</p>;
  const sheets = SHEETS.filter((x) => review.rows.some((r) => r.sheet === x.key));
  const open = (key: string) => {
    const row = review.rows.find((r) => r.key === key);
    if (!row) return;
    setShowUnchanged(true);
    setTab(row.sheet);
    setFocus(key);
    requestAnimationFrame(() => document.getElementById(`row-${key}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };
  const rows = review.rows.filter((r) => tab !== 'week' && r.sheet === tab && (showUnchanged || r.kind !== 'unchanged'));
  const hidden = review.rows.filter((r) => tab !== 'week' && r.sheet === tab && r.kind === 'unchanged').length;
  const ticked = review.rows.filter(v.isTicked).length;
  return (
    <div className={s.flow}>
      <p className={s.fileLine}>
        <b>{v.fileName}</b> · Time, week {Number(review.week.slice(6))}
      </p>
      {review.notes.length > 0 && (
        <ul className={s.notes}>
          {review.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <div className={s.tabs} role="tablist" aria-label="Review">
        {hasWeek && (
          <button type="button" role="tab" aria-selected={tab === 'week'} onClick={() => setTab('week')}>
            Week
          </button>
        )}
        {sheets.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)}>
            {x.label}
            <span className={s.count}>{counts[x.key]}</span>
          </button>
        ))}
      </div>
      {tab === 'week' ? (
        <ImportWeekReview review={review} isTicked={v.isTicked} onOpen={open} onMove={(key, block) => v.actions.moveBlock(key, block)} />
      ) : (
        <>
          <div className={s.toolbar}>
            <label>
              <input type="checkbox" checked={showUnchanged} onChange={(e) => setShowUnchanged(e.target.checked)} />
              Show unchanged{hidden ? ` (${hidden})` : ''}
            </label>
            {rows.some((r) => r.selectable && !r.problems.length) && (
              <span>
                <button type="button" className={s.link} onClick={() => v.actions.tick(rows.filter((r) => r.selectable).map((r) => r.key), true)}>
                  Tick all
                </button>{' '}
                <button type="button" className={s.link} onClick={() => v.actions.tick(rows.filter((r) => r.selectable).map((r) => r.key), false)}>
                  Untick all
                </button>
              </span>
            )}
          </div>
          {rows.length ? (
            <ul className={s.rows}>
              {rows.map((r) => (
                <Row key={r.key} r={r} v={v} focused={focus === r.key} />
              ))}
            </ul>
          ) : (
            <p className={s.empty}>Nothing changes on this sheet.</p>
          )}
        </>
      )}
      <div className={s.actions} data-end="true">
        {v.questions.length ? (
          <button type="button" className={s.link} onClick={() => v.setStep('columns')}>
            Back to columns
          </button>
        ) : onCancel ? (
          <button type="button" className={s.link} onClick={() => (v.actions.reset(), onCancel())}>
            Choose another file
          </button>
        ) : (
          <span />
        )}
        <button type="button" className={s.button} data-primary disabled={!ticked} onClick={v.actions.goReady}>
          Review {plural(ticked, 'row')}
        </button>
      </div>
    </div>
  );
}

function Row({ r, v, focused }: { r: ReviewRow; v: TimeImport; focused: boolean }) {
  const on = v.isTicked(r);
  const canTick = r.selectable && r.problems.length === 0;
  const clashChoice = v.applyChoices.clash[r.key] ?? 'keep';
  const dupChoice = v.choices.duplicates[r.key] ?? 'existing';
  return (
    <li id={`row-${r.key}`} className={s.row} data-focus={focused}>
      <input type="checkbox" checked={on} disabled={!canTick} onChange={(e) => v.actions.tick([r.key], e.target.checked)} aria-label={`Apply ${r.label}`} />
      <div className={s.rowMain}>
        <div className={s.rowHead}>
          <p className={s.rowTitle}>{r.label}</p>
          <span className={s.rowMeta}>
            {r.ref ?? 'new'} · row {r.rowNumber}
            {r.action ? ` · ${r.action}` : ''}
          </span>
        </div>
        <div className={s.tags}>
          {r.tags.map((t) => (
            <span key={t} className={s.tag} data-tag={t}>
              {TAG_LABELS[t]}
            </span>
          ))}
        </div>
        {r.changes.length > 0 && (
          <ul className={s.changes}>
            {r.changes.map((c) => (
              <li key={c.key}>
                <span className={s.changeLabel}>{c.label}</span>
                <s>{c.from}</s>
                {c.to}
              </li>
            ))}
          </ul>
        )}
        {r.kind === 'new' && r.sheet === 'tasks' && r.block?.date && (
          <ul className={s.changes}>
            <li>
              <span className={s.changeLabel}>Time</span>
              {blockText(r.block)}
            </li>
          </ul>
        )}
        {r.problems.length > 0 && (
          <ul className={s.problems}>
            {r.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {r.softLook && <p className={s.problems}>{r.softLook} Tick it to keep.</p>}
        {r.notes.length > 0 && (
          <ul className={s.rowNotes}>
            {r.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        {r.duplicate && (
          <div className={s.choice} role="radiogroup" aria-label="Duplicate">
            <span>
              Did you mean {r.duplicate.name}
              {r.duplicate.ref ? ` (${r.duplicate.ref})` : ''}?
            </span>
            <label>
              <input type="radio" name={`dup-${r.key}`} checked={dupChoice === 'existing'} onChange={() => v.actions.chooseDuplicate(r.key, 'existing')} />
              Use existing
            </label>
            <label>
              <input type="radio" name={`dup-${r.key}`} checked={dupChoice === 'new'} onChange={() => v.actions.chooseDuplicate(r.key, 'new')} />
              Create new
            </label>
          </div>
        )}
        {r.conflicts.length > 0 && on && (
          <div className={s.conflictTable}>
            <b>Changed in Dreda since the export</b>
            <span>In Dreda</span>
            <span>In the file</span>
            {r.conflicts.map((c) => {
              const pick = v.applyChoices.conflictPick[r.key]?.[c.key] ?? 'file';
              return [
                <span key={`${c.key}l`}>{c.label}</span>,
                <label key={`${c.key}d`}>
                  <input type="radio" name={`cf-${r.key}-${c.key}`} checked={pick === 'dreda'} onChange={() => v.actions.pickConflict(r.key, c.key, 'dreda')} />
                  {c.dreda}
                </label>,
                <label key={`${c.key}f`}>
                  <input type="radio" name={`cf-${r.key}-${c.key}`} checked={pick === 'file'} onChange={() => v.actions.pickConflict(r.key, c.key, 'file')} />
                  {c.file}
                </label>,
              ];
            })}
          </div>
        )}
        {r.tags.includes('clash') && on && (
          <div className={s.choice} role="radiogroup" aria-label="Time clash">
            <label>
              <input type="radio" name={`clash-${r.key}`} checked={clashChoice === 'keep'} onChange={() => v.actions.chooseClash(r.key, 'keep')} />
              Keep the clash
            </label>
            <label>
              <input type="radio" name={`clash-${r.key}`} checked={clashChoice === 'dropTime'} onChange={() => v.actions.chooseClash(r.key, 'dropTime')} />
              Drop the time
            </label>
          </div>
        )}
        {r.sheet === 'tasks' && r.block?.date && (r.tags.includes('clash') || r.tags.includes('look') || r.tags.includes('outside')) && <TimeFix r={r} v={v} />}
      </div>
    </li>
  );
}

/** Fix a block in place: its day and times (in the review only). */
function TimeFix({ r, v }: { r: ReviewRow; v: TimeImport }) {
  const [date, setDate] = useState(r.block?.date ?? '');
  const [start, setStart] = useState(r.block?.start ?? '');
  const [end, setEnd] = useState(r.block?.end ?? '');
  return (
    <div className={s.timeEdit}>
      <input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} />
      <input type="time" aria-label="Start" value={start} onChange={(e) => setStart(e.target.value)} />
      <span>to</span>
      <input type="time" aria-label="End" value={end} onChange={(e) => setEnd(e.target.value)} />
      <button type="button" className={s.link} onClick={() => v.actions.moveBlock(r.key, { date: date || null, start: start || null, end: end || null })}>
        Use this time
      </button>
    </div>
  );
}

function Ready({ v }: { v: TimeImport }) {
  const r = v.ready;
  const review = v.review;
  if (!r || !review) return null;
  const c = r.summary;
  const n = c.notApplied;
  const tasksNew = c.newTasks ? `${plural(c.newTasks, 'task')}${c.newBlocked ? ` (${c.newBlocked} time blocked)` : ''}` : '';
  const newLine = listWords([tasksNew, c.newRecurring ? plural(c.newRecurring, 'repeating task') : '', c.newProjects ? plural(c.newProjects, 'project') : '', c.newFolders ? plural(c.newFolders, 'folder') : '', c.newAreas ? plural(c.newAreas, 'area') : '', c.newPriorities ? plural(c.newPriorities, 'priority', 'priorities') : '']);
  const blocks = listWords([c.blocksMoved ? plural(c.blocksMoved, 'block') + ' moved' : '', c.blocksCleared ? `${c.blocksCleared} cleared` : '']);
  const changedLine = listWords([c.changedTasks ? `${plural(c.changedTasks, 'task')}${blocks ? ` (${blocks})` : ''}` : '', c.changedRecurring ? plural(c.changedRecurring, 'repeating task') : '', c.changedOther ? plural(c.changedOther, 'other record') : '']);
  const left = n.unchanged + n.clashes + n.look + n.duplicates + n.conflicts + n.unticked;
  const leftLine = listWords([n.unchanged ? `${n.unchanged} unchanged hidden` : '', n.clashes ? plural(n.clashes, 'clash', 'clashes') : '', n.look ? `${n.look} need a look` : '', n.duplicates ? plural(n.duplicates, 'duplicate') : '', n.conflicts ? plural(n.conflicts, 'conflict') : '', n.unticked ? `${n.unticked} unticked` : '']);
  return (
    <div className={s.flow}>
      <div className={s.card}>
        <p className={s.cardTitle}>
          Ready to apply {v.fileName} (Time, week {Number(review.week.slice(6))})
        </p>
        <dl className={s.counts}>
          <dt>New</dt>
          <dd>{newLine || 'Nothing new'}</dd>
          <dt>Changed</dt>
          <dd>{changedLine || 'Nothing changed'}</dd>
          {c.doneTasks + c.deleted + c.dropped > 0 && (
            <>
              <dt>Done</dt>
              <dd>{listWords([c.doneTasks ? plural(c.doneTasks, 'task') : '', c.deleted ? `${c.deleted} deleted` : '', c.dropped ? `${plural(c.dropped, 'priority', 'priorities')} dropped` : ''])}</dd>
            </>
          )}
          <dt>Week</dt>
          <dd>{weekLine(c, c.clashesKept)}</dd>
          <dt>Database</dt>
          <dd>
            {plural(c.writes, 'write')} in {plural(c.chunks, 'chunk')} of 20
          </dd>
          <dt>Not applied</dt>
          <dd>{left ? `${plural(left, 'row')} (${leftLine})` : 'Every row is applied'}</dd>
        </dl>
        <div className={s.actions} data-end="true">
          <button type="button" className={s.button} onClick={() => v.setStep('review')}>
            Back
          </button>
          <button type="button" className={s.button} data-primary disabled={!r.plan.items.length} onClick={() => void v.actions.apply()}>
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}

function Progress({ v }: { v: TimeImport }) {
  const run = v.run;
  const t = tally(run.items);
  const total = run.items.length;
  const done = t.imported + t.failed;
  const week = v.review?.week;
  const running = run.status === 'running' || run.status === 'stopping';
  const label = (status: string) => ({ waiting: 'Waiting', writing: 'Saving', imported: 'Done', failed: 'Failed', removed: 'Undone' })[status] ?? status;
  return (
    <div className={s.flow}>
      <div className={s.card} aria-live="polite">
        <p className={s.cardTitle}>
          {running
            ? `Applying ${done} of ${total}…`
            : run.status === 'rolling_back'
              ? `Undoing ${run.undoing?.done ?? 0} of ${run.undoing?.total ?? 0}…`
              : run.status === 'rolled_back'
                ? 'Undone'
                : run.status === 'failed'
                  ? 'The import could not start'
                  : run.status === 'stopped'
                    ? `Stopped: ${t.imported} of ${total} applied`
                    : `Applied ${t.imported} of ${total}${t.failed ? `, ${t.failed} failed` : ''}`}
        </p>
        {run.status !== 'rolled_back' && <div className={s.bar} aria-hidden>
          <span style={{ width: `${total ? Math.round(((run.status === 'rolling_back' ? run.undoing?.done ?? 0 : done) / (run.status === 'rolling_back' ? run.undoing?.total || 1 : total)) * 100) : 100}%` }} />
        </div>}
        {v.error && (
          <p className={s.error} role="alert">
            {v.error}
          </p>
        )}
        {run.undo && (
          <ul className={s.rowNotes}>
            <li>
              {plural(run.undo.removed, 'record')} removed, {plural(run.undo.restored, 'record')} put back.
            </li>
            {run.undo.leftAsIs.length > 0 && <li>Changed in Dreda since the import, so left as they are: {run.undo.leftAsIs.map((x) => x.label).join(', ')}.</li>}
            {run.undo.kept.length > 0 && <li>Kept because something else is in them now: {run.undo.kept.map((x) => x.name).join(', ')}.</li>}
          </ul>
        )}
        <ul className={s.itemList}>
          {run.items.map((i) => (
            <li key={i.id} data-status={i.status}>
              <span>{i.label}</span>
              <span>{i.error ? `${label(i.status)}: ${i.error}` : label(i.status)}</span>
            </li>
          ))}
        </ul>
        <div className={s.actions}>
          {running && (
            <button type="button" className={s.button} onClick={() => void v.actions.stop()}>
              Stop
            </button>
          )}
          {!running && run.status !== 'rolling_back' && (
            <>
              {week && run.status !== 'rolled_back' && t.imported > 0 && (
                <Link className={s.button} data-primary href={`/projects/calendar?date=${weekMonday(week) ?? ''}`} style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
                  Open the week
                </Link>
              )}
              {run.status !== 'failed' && (
                <button type="button" className={s.button} onClick={v.actions.downloadReport}>
                  Download report
                </button>
              )}
              {run.status === 'failed' && (
                <button type="button" className={s.link} onClick={v.actions.reset}>
                  Start the import again
                </button>
              )}
              {t.failed > 0 && (
                <button type="button" className={s.button} onClick={() => void v.actions.retryFailed()}>
                  Retry failed
                </button>
              )}
              {run.status !== 'rolled_back' && t.imported > 0 && (
                <button type="button" className={s.link} onClick={() => void v.actions.undo()}>
                  Undo
                </button>
              )}
              {run.status === 'rolled_back' && (
                <button type="button" className={s.link} onClick={v.actions.reset}>
                  Import a file again
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
