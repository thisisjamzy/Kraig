'use client';

// Bringing the Money file back (brief 3 Dec 2026, data workflow, 4 to 6,
// Money): drop the file, match renamed columns, review a tab per sheet,
// check the counts on Ready to apply, apply, then Download report or Undo.
// The same parts as the Time flow, without the Week tab. Logic in
// src/logic/moneyExchange/useMoneyExchange.ts.

import { useMemo, useRef, useState } from 'react';
import type { MoneyImport } from '@/src/logic/moneyExchange/useMoneyExchange';
import { TAG_LABELS } from '@/src/shared/exchange/timeImport';
import { moneyTabCounts, type MoneyRow, type MoneySheetKey } from '@/src/shared/exchange/moneyImport';
import { moneySummaryText } from '@/src/shared/exchange/moneyApply';
import { monthLabel } from '@/src/shared/exchange/moneyExport';
import { dateText } from '@/src/shared/exchange/dateTime';
import { listWords, plural } from './parts';
import s from './TimeImport.module.css';

const SHEETS: { key: MoneySheetKey; label: string }[] = [
  { key: 'transactions', label: 'Transactions' },
  { key: 'items', label: 'Basket items' },
  { key: 'baskets', label: 'Baskets' },
  { key: 'categories', label: 'Categories' },
  { key: 'debts', label: 'Debts' },
];

export function MoneyImportFlow({ v, onCancel }: { v: MoneyImport; onCancel?: () => void }) {
  if (v.step === 'upload') return <Upload v={v} />;
  if (v.step === 'columns') return <Columns v={v} onCancel={onCancel} />;
  if (v.step === 'review') return <Review v={v} onCancel={onCancel} />;
  if (v.step === 'ready') return <Ready v={v} />;
  return <Progress v={v} />;
}

function Upload({ v }: { v: MoneyImport }) {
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
        <b>Drop the Money file here</b>
        <span>or choose it. The .xlsx your AI sent back, or one you filled in.</span>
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
      {v.loading && <p className={s.notes}>Loading your money…</p>}
      {v.error && (
        <p className={s.error} role="alert">
          {v.error}
        </p>
      )}
    </div>
  );
}

function Columns({ v, onCancel }: { v: MoneyImport; onCancel?: () => void }) {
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
      {(v.columnsProblem || v.error) && (
        <p className={s.error} role="alert">
          {v.columnsProblem ?? v.error}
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

function Review({ v, onCancel }: { v: MoneyImport; onCancel?: () => void }) {
  const review = v.review;
  const counts = useMemo(() => (review ? moneyTabCounts(review) : null), [review]);
  const first = SHEETS.find((x) => review?.rows.some((r) => r.sheet === x.key && r.kind !== 'unchanged'))?.key ?? SHEETS.find((x) => review?.rows.some((r) => r.sheet === x.key))?.key ?? 'transactions';
  const [tab, setTab] = useState<MoneySheetKey>(first);
  const [showUnchanged, setShowUnchanged] = useState(false);
  if (!review || !counts) return <p className={s.empty}>Reading the file…</p>;
  const sheets = SHEETS.filter((x) => review.rows.some((r) => r.sheet === x.key));
  const rows = review.rows.filter((r) => r.sheet === tab && (showUnchanged || r.kind !== 'unchanged'));
  const hidden = review.rows.filter((r) => r.sheet === tab && r.kind === 'unchanged').length;
  const ticked = review.rows.filter(v.isTicked).length;
  const range = review.from === review.to ? monthLabel(review.from) : `${monthLabel(review.from)} to ${monthLabel(review.to)}`;
  return (
    <div className={s.flow}>
      <p className={s.fileLine}>
        <b>{v.fileName}</b> · Money, {range} · plan changes from {monthLabel(review.appliesFrom)}
      </p>
      {review.notes.length > 0 && (
        <ul className={s.notes}>
          {review.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <div className={s.tabs} role="tablist" aria-label="Review">
        {sheets.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)}>
            {x.label}
            <span className={s.count}>{counts[x.key]}</span>
          </button>
        ))}
      </div>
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
            <Row key={r.key} r={r} v={v} />
          ))}
        </ul>
      ) : (
        <p className={s.empty}>Nothing changes on this sheet.</p>
      )}
      <div className={s.actions} data-end="true">
        {v.questions.length ? (
          <button type="button" className={s.link} onClick={() => v.setStep('columns')}>
            Back to columns
          </button>
        ) : (
          <button type="button" className={s.link} onClick={() => (v.actions.reset(), onCancel?.())}>
            Choose another file
          </button>
        )}
        <button type="button" className={s.button} data-primary disabled={!ticked} onClick={v.actions.goReady}>
          Review {plural(ticked, 'row')}
        </button>
      </div>
    </div>
  );
}

function Row({ r, v }: { r: MoneyRow; v: MoneyImport }) {
  const on = v.isTicked(r);
  const canTick = r.selectable && r.problems.length === 0;
  const dupChoice = v.choices.duplicates[r.key] ?? 'existing';
  const newValues = r.kind === 'new' ? Object.entries(r.values).filter(([, x]) => x !== '') : [];
  return (
    <li id={`row-${r.key}`} className={s.row}>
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
        {newValues.length > 0 && (
          <ul className={s.changes}>
            {newValues.map(([k, x]) => (
              <li key={k}>
                <span className={s.changeLabel}>{LABELS[k] ?? k}</span>
                {k === 'date' || k === 'due' ? dateText(x) : x}
              </li>
            ))}
          </ul>
        )}
        {r.problems.length > 0 && (
          <ul className={s.problems}>
            {r.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {r.notes.length > 0 && (
          <ul className={s.rowNotes}>
            {r.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        {r.duplicate && r.sheet === 'transactions' && (
          <p className={s.rowNotes}>
            Already in Dreda: {r.duplicate.name}
            {r.duplicate.ref ? ` (${r.duplicate.ref})` : ''}. Tick it to add it again.
          </p>
        )}
        {r.duplicate && r.sheet !== 'transactions' && (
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
      </div>
    </li>
  );
}

const LABELS: Record<string, string> = {
  name: 'Name', type: 'Type', kind: 'Kind', month: 'Month', amount: 'Amount', dueDay: 'Due day', note: 'Note', notes: 'Notes', date: 'Date', time: 'Time',
  description: 'Description', person: 'Person', direction: 'Direction', due: 'Due', status: 'Status',
};

function Ready({ v }: { v: MoneyImport }) {
  const r = v.ready;
  const review = v.review;
  if (!r || !review) return null;
  const c = r.summary;
  const notTicked = review.rows.filter((x) => x.kind !== 'unchanged' && !v.isTicked(x));
  const look = notTicked.filter((x) => x.kind === 'look').length;
  const dup = notTicked.filter((x) => x.kind !== 'look' && x.duplicate).length;
  const other = notTicked.length - look - dup;
  const money = r.steps.filter((x) => x.op.endsWith('Transaction') || x.op.endsWith('Transfer')).length;
  return (
    <div className={s.flow}>
      <div className={s.card}>
        <p className={s.cardTitle}>Ready to apply {v.fileName} (Money)</p>
        <dl className={s.counts}>
          <dt>Changes</dt>
          <dd>{moneySummaryText(c)}</dd>
          <dt>Money</dt>
          <dd>{money ? `${plural(money, 'transaction')}: wallet balances follow, as when you record one` : 'No transactions change'}</dd>
          <dt>Plans</dt>
          <dd>Basket item amounts change from {monthLabel(review.appliesFrom)} (or each row&rsquo;s Applies from)</dd>
          <dt>Database</dt>
          <dd>{plural(c.steps, 'step')}, one at a time</dd>
          <dt>Not applied</dt>
          <dd>{notTicked.length ? `${plural(notTicked.length, 'row')} (${listWords([look ? `${look} need a look` : '', dup ? plural(dup, 'duplicate') : '', other ? `${other} unticked` : ''])})` : 'Every row is applied'}</dd>
          {c.waiting.length > 0 && (
            <>
              <dt>Waiting</dt>
              <dd>{c.waiting.map((w) => `Row ${w.row} ${w.label}: ${w.reason}`).join('; ')}</dd>
            </>
          )}
        </dl>
        <div className={s.actions} data-end="true">
          <button type="button" className={s.button} onClick={() => v.setStep('review')}>
            Back
          </button>
          <button type="button" className={s.button} data-primary disabled={!r.steps.length} onClick={() => void v.actions.apply()}>
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}

function Progress({ v }: { v: MoneyImport }) {
  const run = v.run;
  const states = Object.values(run.state);
  const imported = states.filter((x) => x.status === 'imported').length;
  const failed = states.filter((x) => x.status === 'failed').length;
  const total = run.steps.length;
  const running = run.status === 'running' || run.status === 'stopping';
  const label = (status: string) => ({ waiting: 'Waiting', imported: 'Done', failed: 'Failed', removed: 'Undone', kept: 'Kept' })[status] ?? status;
  const pct = run.progress.total ? Math.round((run.progress.done / run.progress.total) * 100) : 100;
  return (
    <div className={s.flow}>
      <div className={s.card} aria-live="polite">
        <p className={s.cardTitle}>
          {running
            ? `Applying ${run.progress.done} of ${total}…`
            : run.status === 'rolling_back'
              ? `Undoing ${run.progress.done} of ${run.progress.total}…`
              : run.status === 'rolled_back'
                ? 'Undone'
                : run.status === 'failed'
                  ? 'The import could not start'
                  : run.status === 'stopped'
                    ? `Stopped: ${imported} of ${total} applied`
                    : `Applied ${imported} of ${total}${failed ? `, ${failed} failed` : ''}`}
        </p>
        {run.status !== 'rolled_back' && (
          <div className={s.bar} aria-hidden>
            <span style={{ width: `${pct}%` }} />
          </div>
        )}
        {v.error && (
          <p className={s.error} role="alert">
            {v.error}
          </p>
        )}
        {run.undo && (
          <ul className={s.rowNotes}>
            <li>{plural(run.undo.undone, 'step')} undone.</li>
            {run.undo.kept.map((k) => (
              <li key={`${k.row}${k.label}`}>
                Row {k.row} {k.label}: {k.reason}
              </li>
            ))}
          </ul>
        )}
        <ul className={s.itemList}>
          {run.steps.map((x) => {
            const st = run.state[x.key];
            return (
              <li key={x.key} data-status={st?.status ?? 'waiting'}>
                <span>
                  {x.label} · row {x.row}
                </span>
                <span>{st?.error ? `${label(st.status)}: ${st.error}` : label(st?.status ?? 'waiting')}</span>
              </li>
            );
          })}
        </ul>
        <div className={s.actions}>
          {running && (
            <button type="button" className={s.button} onClick={v.actions.stop}>
              Stop
            </button>
          )}
          {!running && run.status !== 'rolling_back' && (
            <>
              {run.status !== 'failed' && (
                <button type="button" className={s.button} onClick={() => void v.actions.downloadReport()}>
                  Download report
                </button>
              )}
              {failed > 0 && run.status !== 'rolled_back' && (
                <button type="button" className={s.button} onClick={() => void v.actions.retryFailed()}>
                  Retry failed
                </button>
              )}
              {run.status !== 'rolled_back' && imported > 0 && (
                <button type="button" className={s.link} onClick={() => void v.actions.undo()}>
                  Undo
                </button>
              )}
              {(run.status === 'rolled_back' || run.status === 'failed') && (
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
