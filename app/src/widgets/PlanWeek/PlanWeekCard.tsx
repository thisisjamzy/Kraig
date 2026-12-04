'use client';

// Plan your week (brief 3 Dec 2026, data workflow, 6.1): the guided card at
// the top of the time plan, steps in the owner's order. Logic in
// src/logic/planWeek/usePlanWeek.ts; this only draws it.

import { DAY_SHORT, type DayHours } from '@/src/shared/exchange/workingHours';
import { INCLUDE_LABELS, type TimeInclude } from '@/src/shared/exchange/timeExport';
import { formatWeekHours } from '@/src/shared/exchange/workingHours';
import type { PlanWeekLogic } from '@/src/logic/planWeek/usePlanWeek';
import { useTimeImport, type TimeImport } from '@/src/logic/timeImport/useTimeImport';
import { TimeImportFlow } from '@/src/widgets/ImportFlow/TimeImportFlow';
import s from './PlanWeekCard.module.css';

const STEPS = ['Export', 'Ask your AI', 'Import'];

export function PlanWeekCard({ logic }: { logic: PlanWeekLogic }) {
  // The import keeps step 3 open while it runs and after it finishes
  // (Open the week, Download report, Undo), though the export is then marked
  // imported.
  const timeImport = useTimeImport();
  if (logic.loading) return null;
  const importing = timeImport.step !== 'upload';
  const current = importing ? 2 : logic.step === 'export' ? 0 : logic.step === 'prompt' ? 1 : 2;
  return (
    <section className={s.card} aria-labelledby="plan-week-title">
      <div className={s.head}>
        <div>
          <h2 id="plan-week-title" className={s.title}>
            Plan your week
          </h2>
          <p className={s.sub}>
            Export your week as a Time file, plan it with your AI chat, then bring the file back. Tasks, time blocks and priorities come back into Dreda after you check them.
          </p>
        </div>
        <ol className={s.steps} aria-label="Steps">
          {STEPS.map((label, i) => (
            <li key={label} aria-current={i === current ? 'step' : undefined}>
              <span className={s.dot} aria-hidden>
                {i + 1}
              </span>
              {label}
            </li>
          ))}
        </ol>
      </div>
      {current === 0 && <ExportStep logic={logic} />}
      {current === 1 && <PromptStep logic={logic} />}
      {current === 2 && <ImportStep logic={logic} timeImport={timeImport} />}
    </section>
  );
}

function ExportStep({ logic }: { logic: PlanWeekLogic }) {
  const { form, actions, weeks, busy } = logic;
  const chosen = new Set(form.areaIds ?? form.areas.map((a) => a.id));
  const setDay = (i: number, value: DayHours) => actions.setHours(form.hours.map((d, k) => (k === i ? value : d)));
  return (
    <>
      <div className={s.section}>
        <p className={s.label}>Week</p>
        <div className={s.seg} role="group" aria-label="Week">
          {weeks.map((w) => (
            <button key={w.week} type="button" aria-pressed={form.week === w.week} onClick={() => actions.setWeek(w.week)}>
              {w.label}
            </button>
          ))}
        </div>
      </div>

      <details className={s.details}>
        <summary>What to include</summary>
        <div className={s.checks}>
          {(Object.keys(INCLUDE_LABELS) as (keyof TimeInclude)[]).map((key) => (
            <label key={key} className={s.check}>
              <input type="checkbox" checked={form.include[key]} onChange={() => actions.toggleInclude(key)} />
              {INCLUDE_LABELS[key]}
            </label>
          ))}
        </div>
        {form.areas.length > 1 && (
          <div className={s.section}>
            <p className={s.label}>Areas</p>
            <div className={s.chips} role="group" aria-label="Areas">
              {form.areas.map((a) => (
                <button key={a.id} type="button" className={s.chip} aria-pressed={chosen.has(a.id)} onClick={() => actions.toggleArea(a.id)}>
                  {a.emoji ? `${a.emoji} ` : ''}
                  {a.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </details>

      <details className={s.details}>
        <summary>Working hours: {formatWeekHours(form.hours)}</summary>
        <p className={s.summary}>For this export only. Your AI keeps every block inside these hours.</p>
        <div className={s.hours}>
          {DAY_SHORT.map((day, i) => {
            const h = form.hours[i];
            return (
              <div key={day} className={s.day}>
                <label>
                  <input type="checkbox" checked={h !== null} onChange={() => setDay(i, h ? null : { start: '08:00', end: '18:00' })} />
                  {day}
                </label>
                {h ? (
                  <>
                    <input type="time" aria-label={`${day} from`} value={h.start} onChange={(e) => e.target.value && setDay(i, { ...h, start: e.target.value })} />
                    <span>to</span>
                    <input type="time" aria-label={`${day} to`} value={h.end} onChange={(e) => e.target.value && setDay(i, { ...h, end: e.target.value })} />
                  </>
                ) : (
                  <span className={s.off}>Off</span>
                )}
              </div>
            );
          })}
        </div>
        <button type="button" className={s.link} onClick={actions.resetHours}>
          Use my usual hours
        </button>
      </details>

      {logic.blocked ? (
        <div className={s.blocked} role="alert">
          <p>{logic.blocked}</p>
          <button type="button" className={s.button} disabled={busy} onClick={() => actions.exportWeek()}>
            {busy ? 'Checking…' : 'Try again'}
          </button>
        </div>
      ) : (
        <div className={s.actions}>
          <button type="button" className={s.button} data-primary disabled={busy} onClick={() => actions.exportWeek()}>
            {busy ? 'Preparing the file…' : 'Download the Time file'}
          </button>
          <button type="button" className={s.button} disabled={busy} onClick={() => actions.exportWeek('copy')}>
            Copy for AI
          </button>
          <button type="button" className={s.link} disabled={busy} onClick={() => actions.exportWeek('csv')}>
            CSV files (.zip)
          </button>
        </div>
      )}
    </>
  );
}

function PromptStep({ logic }: { logic: PlanWeekLogic }) {
  return (
    <>
      <p className={s.summary}>
        <b>{logic.exportedWeekLabel}</b> is exported. Open your AI chat, attach the file, paste the prompt, then tell it everything on your mind for the week. Ask it to return the file.
      </p>
      <pre className={s.prompt} tabIndex={0} aria-label="Prompt for your AI chat">
        {logic.prompt}
      </pre>
      <div className={s.actions}>
        <button type="button" className={s.button} data-primary onClick={logic.actions.copyPrompt}>
          Copy prompt
        </button>
        <button type="button" className={s.button} disabled={logic.busy} onClick={() => logic.actions.exportWeek()}>
          Download again
        </button>
        <button type="button" className={s.link} onClick={logic.actions.startAgain}>
          Start again
        </button>
      </div>
    </>
  );
}

function ImportStep({ logic, timeImport }: { logic: PlanWeekLogic; timeImport: TimeImport }) {
  if (timeImport.step !== 'upload') return <TimeImportFlow v={timeImport} onCancel={() => undefined} />;
  return (
    <>
      <p className={s.summary}>
        Waiting for your AI to return the file for <b>{logic.exportedWeekLabel}</b>. You can close Dreda; this step is kept until you come back.
      </p>
      <TimeImportFlow v={timeImport} />
      <div className={s.actions}>
        <button type="button" className={s.button} onClick={logic.actions.showPrompt}>
          Show the prompt
        </button>
        <button type="button" className={s.link} onClick={logic.actions.startAgain}>
          Start again
        </button>
      </div>
    </>
  );
}
