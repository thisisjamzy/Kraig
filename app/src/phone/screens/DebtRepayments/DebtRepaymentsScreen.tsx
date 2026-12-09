'use client';

// All repayments on a phone (docs/screens/debts/phone D08, D08R, D08x):
// what was repaid and how it split, newest first by month, with runs of
// equal payments folded under "Earlier". A repayment opens a sheet: Open
// the transaction, Edit note, Delete repayment (asks first).

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { useLogic } from '@/src/logic/debtRepayments/useLogic';
import type { RepaymentLike } from '@/src/viewmodels/debtRepayments';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';
import { Field, formStyles as fs } from '@/src/phone/screens/Debts/FormParts';

export function DebtRepaymentsScreen({ debtId, openId = null }: { debtId: string; openId?: string | null }) {
  const router = useRouter();
  const v = useLogic(debtId);
  const back = `/debts/${encodeURIComponent(debtId)}`;
  const title = v.owed ? 'Money received' : 'All repayments';

  if (v.loading || v.error || !v.debt) {
    return (
      <div className={styles.page}>
        <TopBar title={title} fallback={back} />
        <ScreenState loading={v.loading} error={v.error ?? (!v.loading ? 'This debt could not be found.' : null)} onRetry={() => router.refresh()} />
      </div>
    );
  }
  return <DebtRepaymentsView debtId={debtId} openId={openId} v={v} />;
}

type RepaymentsLogic = Pick<ReturnType<typeof useLogic>, 'owed' | 'page' | 'find' | 'words' | 'remove' | 'saveNote'>;

/** The page from its model (also on /dev/debts/phone with sample data). */
export function DebtRepaymentsView({ debtId, openId = null, v }: { debtId: string; openId?: string | null; v: RepaymentsLogic }) {
  const [openKey, setOpenKey] = useState<string | null>(openId);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [editing, setEditing] = useState<RepaymentLike | null>(null);
  const [deleting, setDeleting] = useState<RepaymentLike | null>(null);
  const back = `/debts/${encodeURIComponent(debtId)}`;
  const title = v.owed ? 'Money received' : 'All repayments';
  const open = openKey ? v.find(openKey) : null;
  const words = open ? v.words(open) : null;

  return (
    <div className={styles.page}>
      <TopBar title={title} fallback={back} />
      {v.page.groups.length === 0 ? (
        <p className={`${styles.label} ${styles.inset}`}>Nothing {v.owed ? 'received' : 'repaid'} yet.</p>
      ) : (
        <p className={styles.inset} style={{ margin: 0, fontSize: 'var(--font-size-sm)' }}>
          {v.page.summary}
        </p>
      )}
      <div>
        {v.page.groups.map((g) => (
          <section key={g.key} aria-label={g.label}>
            <h2 className={styles.monthHead} style={{ padding: 'var(--space-md)', margin: 0, fontSize: 'var(--font-size-md)', color: 'var(--color-text-primary)', borderTop: '1px solid var(--color-border-default)' }}>
              <span>{g.label}</span>
              <span>{formatMoney(g.total)}</span>
            </h2>
            <div className={styles.band}>
              {g.rows.flatMap((r) =>
                r.ids.length > 1 && expanded.includes(r.key)
                  ? r.ids.map((id) => {
                      const x = v.find(id)!;
                      return { key: id, date: x.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).replace('Sept', 'Sep'), line: v.words(x).sub.split('.')[0], amount: x.amount, ids: [id] };
                    })
                  : [r]
              ).map((r) => (
                <button key={r.key} type="button" className={styles.row} onClick={() => (r.ids.length > 1 ? setExpanded((x) => [...x, r.key]) : setOpenKey(r.ids[0]))}>
                  <span className={styles.rowText}>
                    <span className={styles.rowName}>{r.date}</span>
                    <span className={styles.rowLine} style={{ whiteSpace: 'normal' }}>
                      {r.line}
                    </span>
                  </span>
                  <span className={styles.rowAmount}>{formatMoney(r.amount)}</span>
                  <ChevronRight size={18} className={styles.chevron} />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {open && words && (
        <Modal sheet title={words.title} onClose={() => setOpenKey(null)}>
          <div className={fs.sheetBody}>
            <p className={fs.lead} style={{ margin: 0 }}>
              {words.sub}
            </p>
            <div className={styles.menu} style={{ padding: 0 }}>
              {open.transactionId && (
                <Link className={styles.menuRow} href={`/transactions/${encodeURIComponent(open.transactionId)}`}>
                  <span className={styles.rowText}>
                    <span className={styles.rowName}>Open the transaction</span>
                    <span className={styles.rowLine}>
                      The {v.owed ? 'income' : 'expense'} in {open.wallet}
                    </span>
                  </span>
                  <ChevronRight size={18} className={styles.chevron} />
                </Link>
              )}
              <button
                type="button"
                className={styles.menuRow}
                onClick={() => {
                  setEditing(open);
                  setOpenKey(null);
                }}
              >
                <span className={styles.rowText}>
                  <span className={styles.rowName}>{open.note ? 'Edit note' : 'Add a note'}</span>
                </span>
                <ChevronRight size={18} className={styles.chevron} />
              </button>
              <button
                type="button"
                className={styles.menuRow}
                style={{ borderBottom: 'none' }}
                onClick={() => {
                  setDeleting(open);
                  setOpenKey(null);
                }}
              >
                <span className={styles.rowText}>
                  <span className={styles.rowName} style={{ color: 'var(--color-status-danger-fg)' }}>
                    Delete repayment
                  </span>
                  <span className={styles.rowLine}>The balance goes back up by {formatMoney(open.amount)}</span>
                </span>
              </button>
            </div>
            <button type="button" className={fs.tonal} onClick={() => setOpenKey(null)}>
              Close
            </button>
          </div>
        </Modal>
      )}

      {editing && <NoteSheet initial={editing.note} onSave={(note) => v.saveNote(editing, note)} onClose={() => setEditing(null)} />}

      {deleting && (
        <ConfirmDialog
          title="Delete this repayment?"
          message={v.words(deleting).deleteLine}
          confirmLabel="Delete"
          cancelLabel="Keep it"
          tone="danger"
          onConfirm={async () => {
            const r = deleting;
            setDeleting(null);
            await v.remove(r);
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function NoteSheet({ initial, onSave, onClose }: { initial: string; onSave: (note: string) => Promise<void>; onClose: () => void }) {
  const [note, setNote] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <Modal sheet title="Note" onClose={onClose}>
      <div className={fs.sheetBody}>
        <Field label="Note">
          <label className={fs.box}>
            <textarea className={fs.textarea} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note" aria-label="Note" autoFocus />
          </label>
        </Field>
        <button
          type="button"
          className={fs.primary}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onSave(note);
            onClose();
          }}
        >
          {busy ? 'Saving…' : 'Save note'}
        </button>
        <button type="button" className={fs.tonal} onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
