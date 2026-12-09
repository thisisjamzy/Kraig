// The web and tablet data table (docs/screens/debts/README.md): header row
// on the canvas colour, 12 SemiBold muted; rows with a top divider;
// fixed column widths; amounts right aligned in mono. Optional
// highlighted row and a total row. A row with onClick is a button for the
// keyboard too, and shows a chevron when `chevron` is set.

import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import styles from './Debts.module.css';

export interface Column {
  key: string;
  label: string;
  /** A CSS grid track: "1fr", "140px". */
  width: string;
  align?: 'start' | 'end';
  /** Amount column: mono, right aligned. */
  amount?: boolean;
}

export interface Row {
  key: string;
  cells: Record<string, ReactNode>;
  highlight?: boolean;
  onClick?: () => void;
  /** A group row (a basket in "pays for"): no top divider above its items. */
  group?: boolean;
  /** Indented under the group row above it. */
  indent?: boolean;
}

export function DataTable({
  columns,
  rows,
  total,
  chevron = false,
  label,
  footer,
}: {
  columns: Column[];
  rows: Row[];
  /** The closing row on the canvas colour, in SemiBold. */
  total?: Record<string, ReactNode> | null;
  chevron?: boolean;
  label: string;
  /** Inside the card, under the last row (Closed debts on W1). */
  footer?: ReactNode;
}) {
  const template = columns.map((c) => c.width).join(' ') + (chevron ? ' 20px' : '');
  const cell = (c: Column, content: ReactNode) => (
    <span key={c.key} role="cell" className={styles.tableCell} data-align={c.amount ? 'end' : (c.align ?? 'start')} data-amount={c.amount || undefined}>
      {content}
    </span>
  );
  return (
    <div className={styles.table} role="table" aria-label={label}>
      <div className={styles.tableHead} role="row" style={{ gridTemplateColumns: template }}>
        {columns.map((c) => (
          <span key={c.key} role="columnheader" className={styles.tableCell} data-align={c.amount ? 'end' : (c.align ?? 'start')}>
            {c.label}
          </span>
        ))}
        {chevron && <span aria-hidden />}
      </div>
      {rows.map((r) => {
        const content = (
          <>
            {columns.map((c, i) => cell(c, i === 0 && r.indent ? <span className={styles.tableIndent}>{r.cells[c.key]}</span> : r.cells[c.key]))}
            {chevron && <span className={styles.tableChevron}>{r.onClick ? <ChevronRight size={16} aria-hidden /> : null}</span>}
          </>
        );
        const common = {
          className: styles.tableRow,
          'data-highlight': r.highlight || undefined,
          'data-group': r.group || undefined,
          'data-indent': r.indent || undefined,
          style: { gridTemplateColumns: template },
        };
        return r.onClick ? (
          <div key={r.key} role="row" tabIndex={0} {...common} data-clickable onClick={r.onClick} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), r.onClick?.())}>
            {content}
          </div>
        ) : (
          <div key={r.key} role="row" {...common}>
            {content}
          </div>
        );
      })}
      {total && (
        <div className={styles.tableTotal} role="row" style={{ gridTemplateColumns: template }}>
          {columns.map((c) => cell(c, total[c.key]))}
          {chevron && <span aria-hidden />}
        </div>
      )}
      {footer && <div className={styles.tableFooter}>{footer}</div>}
    </div>
  );
}
