'use client';

// Pieces the phone debt forms share (D04, D04E, D04P): the frame with its
// stepper and footer, stacked fields, chips, choice cards, the interest
// fields, the wallet and "Paid from" sheets, and "Discard this debt?".

import { useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { Modal } from '@/src/widgets/Modal/Modal';
import { COMPOUNDINGS, METHODS, RATE_PERIODS, fromIso, type InterestFields } from '@/src/logic/debtForm/interestFields';
import { ukDate } from '@/src/viewmodels/debtsPage';
import { useFormHost } from '@/src/shared/debt/formHost';
import styles from './DebtForm.module.css';

export const formStyles = styles;
export const dayWords = (iso: string) => (iso ? ukDate(fromIso(iso), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** "Today, 8 Dec 2026" or "28 Dec 2026". */
const dateText = (iso: string) => (iso === todayIso() ? `Today, ${dayWords(iso)}` : dayWords(iso));

/**
 * The frame: close (asks first when anything is filled in), the title,
 * the stepper when there are steps, the body, and Back with Continue (or
 * one button) fixed at the bottom.
 */
export function FormFrame({
  title,
  steps,
  dirty,
  discardTitle = 'Discard this debt?',
  onClose,
  onBack,
  primary,
  error,
  children,
  back = false,
}: {
  /** A back arrow instead of the close button (D06 Payment plan). */
  back?: boolean;
  title: string;
  steps?: { at: number; total: number; name: string; names?: string[] };
  dirty: boolean;
  discardTitle?: string;
  onClose: () => void;
  onBack?: () => void;
  primary: { label: string; busy?: boolean; busyLabel?: string; onClick: () => void };
  error?: string | null;
  children: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const host = useFormHost();
  const confirm = asking && (
    <ConfirmDialog
      title={discardTitle}
      message="What you filled in will be lost."
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      tone="danger"
      onConfirm={() => {
        setAsking(false);
        onClose();
      }}
      onCancel={() => setAsking(false)}
    />
  );
  // From 768px up: the web page's dialog or side sheet draws the frame.
  if (host) return host({ title, steps, close: () => (dirty ? setAsking(true) : onClose()), onBack, primary, error, body: children, confirm });
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <button type="button" className={styles.close} onClick={() => (dirty ? setAsking(true) : onClose())} aria-label={back ? 'Back' : 'Close'}>
          {back ? <ChevronLeft size={20} /> : <X size={20} />}
        </button>
        <h1 className={styles.title}>{title}</h1>
        <span />
      </header>
      {steps && (
        <div className={styles.stepper}>
          <p className={styles.stepWords}>
            Step {steps.at} of {steps.total} · {steps.name}
          </p>
          <div className={styles.bars} aria-hidden>
            {Array.from({ length: steps.total }, (_, i) => (
              <span key={i} className={styles.bar} data-done={i < steps.at || undefined} />
            ))}
          </div>
        </div>
      )}
      <form
        className={styles.body}
        autoComplete="off"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          primary.onClick();
        }}
      >
        {children}
        {error && (
          <p className={styles.saveError} role="alert">
            {error}
          </p>
        )}
        <div className={styles.foot} data-one={onBack ? undefined : true}>
          {onBack && (
            <button type="button" className={styles.tonal} onClick={onBack}>
              Back
            </button>
          )}
          <button type="submit" className={styles.primary} disabled={primary.busy}>
            {primary.busy ? (primary.busyLabel ?? 'Saving…') : primary.label}
          </button>
        </div>
      </form>
      {confirm}
    </div>
  );
}

export function Field({ label, hint, error, id, children }: { label: string; hint?: string | null; error?: string; id?: string; children: ReactNode }) {
  return (
    <div className={styles.field} data-field={id}>
      <span className={styles.label}>{label}</span>
      {children}
      {error ? <p className={styles.error}>{error}</p> : hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}

export function TextBox({ value, onChange, placeholder, error, suffix, numeric, autoFocus, label }: { value: string; onChange: (v: string) => void; placeholder?: string; error?: boolean; suffix?: string; numeric?: boolean; autoFocus?: boolean; label: string }) {
  // Amounts read with thousands separators; what is stored stays plain.
  const shown = numeric && value ? Number(value.split('.')[0]).toLocaleString('en-US') + (value.includes('.') ? `.${value.split('.')[1]}` : '') : value;
  return (
    <label className={styles.box} data-error={error || undefined}>
      <input
        className={styles.input}
        value={shown}
        onChange={(e) => onChange(numeric ? e.target.value.replace(/[^0-9.]/g, '') : e.target.value)}
        placeholder={placeholder}
        inputMode={numeric ? 'decimal' : undefined}
        autoFocus={autoFocus}
        aria-label={label}
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
      />
      {suffix && <span className={styles.suffix}>{suffix}</span>}
    </label>
  );
}

export function DateBox({ value, onChange, label, placeholder = 'Choose a date', error }: { value: string; onChange: (iso: string) => void; label: string; placeholder?: string; error?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className={styles.box} data-error={error || undefined}>
      <span className={styles.value} data-empty={!value || undefined}>
        {value ? dateText(value) : placeholder}
      </span>
      <span className={styles.change}>Change</span>
      <input
        ref={ref}
        type="date"
        className={styles.dateInput}
        value={value}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        onClick={() => ref.current?.showPicker?.()}
        aria-label={label}
      />
    </div>
  );
}

export function PickBox({ value, placeholder, onClick, error }: { value: string | null; placeholder: string; onClick: () => void; error?: boolean }) {
  return (
    <button type="button" className={styles.pick} onClick={onClick} data-error={error || undefined}>
      <span className={styles.value} data-empty={!value || undefined}>
        {value ?? placeholder}
      </span>
      <span className={styles.change}>Change</span>
    </button>
  );
}

export function Chips<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className={styles.chips} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={styles.chip} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Choice({ checked, title, sub, onClick }: { checked: boolean; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={checked} className={styles.choice} onClick={onClick}>
      <span className={styles.radio} aria-hidden />
      <span className={styles.choiceText}>
        <strong>{title}</strong>
        <span>{sub}</span>
      </span>
    </button>
  );
}

export function Toggle({ label, sub, on, onChange }: { label: string; /** A line under the label (D09D). */ sub?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={styles.toggleRow} data-sub={sub ? true : undefined} onClick={() => onChange(!on)}>
      {sub ? (
        <span className={styles.choiceText}>
          <strong>{label}</strong>
          <span>{sub}</span>
        </span>
      ) : (
        <span>{label}</span>
      )}
      <span className={styles.switch} aria-hidden />
    </button>
  );
}

/**
 * The interest fields (D04-3, D04P-3, Edit debt's sheet). Planned debts
 * start interest the day the money arrives, so their start is fixed.
 */
export function InterestFieldsBlock({ f, error, line, planned = false, toggle = true, defaultStart = '' }: { f: InterestFields; error?: string; line: string | null; planned?: boolean; toggle?: boolean; /** Shown until changed: the date taken. */ defaultStart?: string }) {
  return (
    <>
      {toggle && <Toggle label="This debt has interest" on={f.on} onChange={f.setOn} />}
      {(f.on || !toggle) && (
        <>
          <div className={styles.rateRow}>
            <Field label="Rate" error={error} id="rate">
              <TextBox label="Rate" value={f.rate} onChange={f.setRate} numeric suffix="%" error={Boolean(error)} placeholder="0" />
            </Field>
            <Field label="Per">
              <Chips label="Per" options={RATE_PERIODS} value={f.per} onChange={f.setPer} />
            </Field>
          </div>
          <Field label="How it is worked out" hint={METHODS.find((m) => m.value === f.method)?.hint}>
            <Chips label="How it is worked out" options={METHODS} value={f.method} onChange={f.setMethod} />
          </Field>
          {f.method === 'compound' && (
            <Field label="Compounds">
              <Chips label="Compounds" options={COMPOUNDINGS} value={f.compounding} onChange={f.setCompounding} />
            </Field>
          )}
          <Field label="Interest starts">
            {planned ? (
              <div className={styles.box}>
                <span className={styles.value}>When it arrives</span>
              </div>
            ) : (
              <DateBox label="Interest starts" value={f.startIso || defaultStart} onChange={f.setStartIso} placeholder="The date taken" />
            )}
          </Field>
          {line && <p className={styles.info}>{line}</p>}
        </>
      )}
    </>
  );
}

export function OptionSheet({ title, options, value, onPick, onClose }: { title: string; options: { value: string; label: string }[]; value: string; onPick: (v: string) => void; onClose: () => void }) {
  return (
    <Modal sheet title={title} onClose={onClose}>
      <div className={styles.sheetList}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={styles.sheetOption}
            aria-pressed={o.value === value}
            onClick={() => {
              onPick(o.value);
              onClose();
            }}
          >
            {o.label}
          </button>
        ))}
        {options.length === 0 && <p className={styles.hint}>Nothing to choose yet.</p>}
      </div>
    </Modal>
  );
}

/** Errors move the page to the first field with one (Continue stays enabled). */
export function scrollToFirstError(errors: Record<string, string | undefined>) {
  const first = Object.keys(errors).find((k) => errors[k]);
  if (!first) return;
  document.querySelector(`[data-field="${first}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
