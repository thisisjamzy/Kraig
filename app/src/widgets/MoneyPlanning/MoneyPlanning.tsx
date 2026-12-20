'use client';

// Shared pieces of the money planning screens (brief, revision 4, 1.4 to
// 1.6 and 1.2), for phone and web: the white Budget card with its split
// bar, the Money row with its ring, the Callout, and the segmented
// control that switches a detail page's two views. They take figures
// already worked out and formatted; the maths is in viewmodels/budgetCard.

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight, X } from 'lucide-react';
import type { SplitPart } from '@/src/viewmodels/budgetCard';
import styles from './MoneyPlanning.module.css';

export type RingTone = 'primary' | 'good' | 'warning';

/** Progress ring: clockwise from 12 o'clock; dashed when nothing has started. */
export function MoneyRing({ size = 36, share, tone = 'primary', dashed = false, label }: { size?: number; share: number; tone?: RingTone; dashed?: boolean; label?: string }) {
  const outer = size / 2;
  const inner = outer * 0.72;
  const stroke = outer - inner;
  const r = (outer + inner) / 2;
  const length = 2 * Math.PI * r;
  const fill = Math.max(0, Math.min(1, share));
  return (
    <span className={styles.ring} style={{ width: size, height: size }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {dashed ? (
          <circle className={styles.ringDashed} data-tone={tone} cx={outer} cy={outer} r={outer - 1} fill="none" strokeWidth={1.5} strokeDasharray="4 4" />
        ) : (
          <>
            <circle className={styles.ringTrack} cx={outer} cy={outer} r={r} fill="none" strokeWidth={stroke} />
            {fill > 0 && (
              <circle
                className={styles.ringFill}
                data-tone={tone}
                cx={outer}
                cy={outer}
                r={r}
                fill="none"
                strokeWidth={stroke}
                strokeDasharray={`${fill * length} ${length}`}
                transform={`rotate(-90 ${outer} ${outer})`}
              />
            )}
          </>
        )}
      </svg>
    </span>
  );
}

export interface BudgetCardStat {
  label: string;
  value: string;
}

/** The white Budget card (1.4): label and pill, figure, one line, split bar, key, three tiles. */
export function BudgetCard({
  label,
  pill,
  figure,
  line,
  parts,
  format,
  stats,
  compact = false,
  selected = false,
  tags,
}: {
  label: string;
  /** The page's one percentage, "52% paid". */
  pill?: string | null;
  figure: string;
  line?: string | null;
  parts?: SplitPart[];
  format?: (n: number) => string;
  stats?: BudgetCardStat[];
  /** Web's tab cards: no key and no tiles. */
  compact?: boolean;
  selected?: boolean;
  /** Detail pages' status tags under the line ("Received", "80,000 not planned"). */
  tags?: string[];
}) {
  return (
    <section className={styles.card} data-compact={compact || undefined} data-selected={selected || undefined} aria-label={label}>
      <div className={styles.cardTop}>
        <span className={styles.cardLabel}>{label}</span>
        {pill && <span className={styles.pill}>{pill}</span>}
      </div>
      <div className={styles.cardFigure}>
        <span className={styles.figure}>{figure}</span>
        {line && <span className={styles.cardLine}>{line}</span>}
      </div>
      {tags && tags.length > 0 && (
        <ul className={styles.tags}>
          {tags.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      {parts && parts.length > 0 && (
        <>
          <div className={styles.bar} aria-hidden>
            {parts.map((p) => (
              <span key={p.key} className={styles.barPart} data-tone={p.tone} style={{ flexGrow: p.share }} />
            ))}
          </div>
          {!compact && format && (
            <ul className={styles.key}>
              {parts.map((p) => (
                <li key={p.key}>
                  <span className={styles.keyDot} data-tone={p.tone} aria-hidden />
                  <span className={styles.keyName}>{p.name}</span>
                  <span className={styles.keyAmount}>{format(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {!compact && stats && stats.length > 0 && (
        <dl className={styles.stats}>
          {stats.slice(0, 3).map((s) => (
            <div key={s.label} className={styles.stat}>
              <dt>{s.label}</dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export type CaptionTone = 'muted' | 'good' | 'warning' | 'link';

/** One row of a money list (1.5): ring, name and detail, amount and caption. */
export function MoneyRow({
  name,
  detail,
  amount,
  caption,
  captionTone = 'muted',
  ring,
  href,
  onClick,
  muted = false,
  chevron = false,
}: {
  name: string;
  detail?: ReactNode;
  amount: string;
  /** Not planned in the month in view: the amount in text/tertiary. */
  muted?: boolean;
  /** A chevron at the end: the row opens something (brief 19 Dec 2026, basket edit). */
  chevron?: boolean;
  caption?: ReactNode;
  captionTone?: CaptionTone;
  ring?: { share: number; tone?: RingTone; dashed?: boolean; label?: string } | null;
  href?: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      {ring && <MoneyRing share={ring.share} tone={ring.tone} dashed={ring.dashed} label={ring.label} />}
      <span className={styles.rowText}>
        <span className={styles.rowName}>{name}</span>
        {detail && <span className={styles.rowDetail}>{detail}</span>}
      </span>
      <span className={styles.rowRight}>
        <span className={styles.rowAmount} data-muted={muted ? '' : undefined}>
          {amount}
        </span>
        {caption && (
          <span className={styles.rowCaption} data-tone={captionTone}>
            {caption}
          </span>
        )}
      </span>
      {chevron && <ChevronRight size={18} strokeWidth={2} className={styles.rowChevron} aria-hidden />}
    </>
  );
  if (href)
    return (
      <Link href={href} className={styles.row} onClick={onClick}>
        {body}
      </Link>
    );
  if (onClick)
    return (
      <button type="button" className={styles.row} onClick={onClick}>
        {body}
      </button>
    );
  return <div className={styles.row}>{body}</div>;
}

/** A list of money rows: full-bleed on phone, a rounded card on web; "See all N" when it overflows. */
export function MoneyList({ children, seeAll, seeAllHref }: { children: ReactNode; seeAll?: number | null; seeAllHref?: string }) {
  return (
    <div className={styles.list}>
      {children}
      {seeAll && seeAllHref && (
        <Link href={seeAllHref} className={styles.seeAll}>
          See all {seeAll}
        </Link>
      )}
    </div>
  );
}

export type CalloutTone = 'warning' | 'success' | 'info';

/** A callout (1.6): title, one sentence, and always an action. */
export function Callout({ tone, title, text, action }: { tone: CalloutTone; title: string; text: string; action: { label: string; href?: string; onClick?: () => void } }) {
  return (
    <aside className={styles.callout} data-tone={tone}>
      <div className={styles.calloutText}>
        <strong>{title}</strong>
        <span>{text}</span>
      </div>
      {action.href ? (
        <Link href={action.href} className={styles.calloutButton}>
          {action.label}
        </Link>
      ) : (
        <button type="button" className={styles.calloutButton} onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </aside>
  );
}

export interface MovesBannerView {
  title: string;
  detail: string;
  href: string;
  onHide: () => void;
}

/** Transfers on Budget: one quiet line that opens the list, easy to hide. Hidden, a plain link stays. */
export function MovesBanner({ banner, href }: { banner: MovesBannerView | null; href: string }) {
  if (!banner)
    return (
      <Link href={href} className={styles.movesLink}>
        Transfers
      </Link>
    );
  return (
    <aside className={styles.moves} aria-label="Transfers">
      <Link href={href} className={styles.movesOpen}>
        <span className={styles.movesText}>
          <span>{banner.title}</span>
          <span className={styles.movesDetail}>{banner.detail}</span>
        </span>
        <ChevronRight size={18} strokeWidth={2} aria-hidden />
      </Link>
      <button type="button" className={styles.movesHide} aria-label="Hide transfers for this month" onClick={banner.onHide}>
        <X size={16} strokeWidth={2} aria-hidden />
      </button>
    </aside>
  );
}

/** Two views of one detail page (Plan and History, Items and Activity), at the top of its content. */
export function SegmentedControl<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className={styles.segmented} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          tabIndex={value === o.value ? 0 : -1}
          className={styles.segment}
          data-on={value === o.value || undefined}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            const i = options.findIndex((x) => x.value === value);
            const n = (i + (e.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length;
            onChange(options[n].value);
            (e.currentTarget.parentElement?.children[n] as HTMLElement | undefined)?.focus();
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A thin bar for one share (B11's uses, B13's pace). */
export function ShareBar({ share, tone = 'primary', label }: { share: number; tone?: 'primary' | 'info' | 'warning' | 'good'; label?: string }) {
  return (
    <span className={styles.useBar} data-tone={tone} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span style={{ width: `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%` }} />
    </span>
  );
}
