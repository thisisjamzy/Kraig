'use client';

// Transactions as a real table — expanded and large screens only
// (HistoryView keeps the phone's card list below that). Columns: date,
// name, bucket, category, payment method, amount. The sortable headers
// drive the same sort as the toolbar's sort menu (the shared list query),
// so the two never disagree. The header row sticks under the top bar;
// a row opens the transaction.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ArrowDown, ArrowUp, Maximize2, Pencil, Trash2 } from 'lucide-react';
import { ContextMenu, MenuTrigger, useRowMenu, type ContextMenuItem } from '@/src/widgets/ContextMenu/ContextMenu';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import type { HistoryRow } from '@/src/logic/planning/rows';
import { isSelectable, type RecordSelection } from '@/src/logic/planning/useRecordSelection';
import type { FieldDef, ListQuery } from '@/src/shared/listQuery/engine';
import { money } from '@/src/viewmodels/planning';
import styles from './HistoryTable.module.css';

const COLUMNS: { field: string; label: string; numeric?: boolean }[] = [
  { field: 'date', label: 'Date' },
  { field: 'name', label: 'Name' },
  { field: 'bucket', label: 'Basket' },
  { field: 'category', label: 'Category' },
  { field: 'method', label: 'Payment method' },
  { field: 'amount', label: 'Amount', numeric: true },
];

function optionLabel(fields: FieldDef<HistoryRow>[], field: string, value: string | null) {
  if (!value) return '';
  return fields.find((f) => f.id === field)?.options?.find((o) => o.value === value)?.label ?? '';
}

export function HistoryTable({
  rows,
  fields,
  query,
  setQuery,
  currency,
  selection,
  editHref,
  onDelete,
}: {
  rows: HistoryRow[];
  fields: FieldDef<HistoryRow>[];
  query: ListQuery;
  setQuery: (next: (q: ListQuery) => ListQuery) => void;
  currency: string;
  /** While selecting: a tick box column first. */
  selection?: RecordSelection | null;
  /** A last column with Edit and Delete (the card list swipes for these). */
  editHref?: (row: HistoryRow) => string | null;
  onDelete?: (row: HistoryRow) => Promise<void>;
}) {
  const actions = Boolean(editHref || onDelete) && !selection;
  const primary = query.sorts[0];
  // Right-click a row (or its "..."): a classic context menu, Open, Edit, Delete.
  const router = useRouter();
  const rowMenu = useRowMenu<HistoryRow>();
  const [deleting, setDeleting] = useState<HistoryRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  function menuItems(r: HistoryRow): ContextMenuItem[] {
    const edit = editHref?.(r) ?? null;
    return [
      { id: 'open', label: 'Open', icon: Maximize2, run: () => router.push(r.href) },
      ...(edit ? [{ id: 'edit', label: 'Edit', icon: Pencil, run: () => router.push(edit) }] : []),
      ...(onDelete ? [{ id: 'delete', label: 'Delete', icon: Trash2, danger: true, run: () => (setDeleteError(null), setDeleting(r)) }] : []),
    ];
  }

  function sortBy(field: string) {
    setQuery((q) => {
      const current = q.sorts[0];
      const dir: 'asc' | 'desc' = current?.field === field ? (current.dir === 'asc' ? 'desc' : 'asc') : field === 'date' || field === 'amount' ? 'desc' : 'asc';
      return { ...q, sorts: [{ id: `table-${field}`, field, dir }, ...q.sorts.filter((s) => s.field !== field).slice(0, 2)] };
    });
  }

  return (
    <div className={styles.scroller}>
      <table className={styles.table}>
        <thead>
          <tr>
            {selection && (
              <th scope="col" className={styles.pick}>
                <input
                  type="checkbox"
                  aria-label="Select all shown"
                  checked={rows.some(isSelectable) && rows.filter(isSelectable).every(selection.isSelected)}
                  onChange={() => selection.toggleAll(rows)}
                />
              </th>
            )}
            {COLUMNS.map((c) => {
              const sorted = primary?.field === c.field ? primary.dir : null;
              const sortable = fields.find((f) => f.id === c.field)?.sortable !== false;
              return (
                <th
                  key={c.field}
                  scope="col"
                  data-numeric={c.numeric || undefined}
                  aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                >
                  {sortable ? (
                    <button type="button" className={styles.sort} onClick={() => sortBy(c.field)}>
                      {c.label}
                      {sorted === 'asc' && <ArrowUp size={13} strokeWidth={2.5} aria-hidden />}
                      {sorted === 'desc' && <ArrowDown size={13} strokeWidth={2.5} aria-hidden />}
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
            {actions && (
              <th scope="col" className={styles.actionsHead}>
                <span className={styles.srOnly}>Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={`${r.kind}-${r.id}`}
              className={styles.row}
              data-selected={selection?.isSelected(r) || undefined}
              data-menu-open={rowMenu.menu?.row === r || undefined}
              onContextMenu={actions && isSelectable(r) ? rowMenu.onContextMenu(r) : undefined}
            >
              {selection && (
                <td className={styles.pick}>
                  <input type="checkbox" aria-label={`Select ${r.name}`} disabled={!isSelectable(r)} checked={selection.isSelected(r)} onChange={() => selection.toggle(r)} />
                </td>
              )}
              <td className={styles.date}>
                {r.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                {r.timeKnown !== false && (
                  <span className={styles.time}>{r.date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                )}
              </td>
              <td className={styles.name}>
                {/* The whole row is clickable through this link's ::after. */}
                <Link href={r.href} className={styles.rowLink}>
                  {r.name}
                </Link>
                {r.note && r.note !== r.name && <span className={styles.note}>{r.note}</span>}
              </td>
              <td>{r.bucketName ? <span className={styles.chip}>{r.bucketName}</span> : <span className={styles.none}></span>}</td>
              <td>{optionLabel(fields, 'category', r.categoryId) || <span className={styles.none}></span>}</td>
              <td>{r.method || <span className={styles.none}></span>}</td>
              <td className={styles.amount} data-numeric data-flow={r.flow}>
                {r.kind === 'transaction' && r.amount > 0 ? '+' : r.kind === 'transaction' ? '−' : ''}
                {money(Math.abs(r.amount))} <span className={styles.currency}>{currency}</span>
              </td>
              {actions && (
                <td className={styles.actions}>
                  {isSelectable(r) && <MenuTrigger label={`Actions for ${r.name}`} open={rowMenu.menu?.row === r} onOpen={(at) => rowMenu.openAt(r, at)} />}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {rowMenu.menu && <ContextMenu at={rowMenu.menu.at} label="Actions" onClose={rowMenu.close} items={menuItems(rowMenu.menu.row)} />}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          message={deleteError ?? 'It goes from your records and its wallet balance is put back. This cannot be undone.'}
          confirmLabel={busy ? 'Deleting…' : 'Delete'}
          cancelLabel="Keep it"
          onCancel={() => !busy && setDeleting(null)}
          onConfirm={async () => {
            if (!onDelete || busy) return;
            setBusy(true);
            try {
              await onDelete(deleting);
              setDeleting(null);
            } catch (err) {
              setDeleteError(err instanceof Error ? err.message : 'Could not delete it.');
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}
