'use client';

// Development only: every Debts shared component in its states, on the
// design's sample data. No Firestore.

import { useState } from 'react';
import '@/src/styles/base/globals.css';
import { DebtRing } from '@/src/widgets/Debts/DebtRing';
import { DateTile } from '@/src/widgets/Debts/DateTile';
import { ListTabs, PageTabs } from '@/src/widgets/Debts/Tabs';
import { DataTable } from '@/src/widgets/Debts/DataTable';
import { ItemSelector } from '@/src/widgets/Debts/ItemSelector';
import { SideSheet, StepDialog } from '@/src/widgets/Debts/Overlays';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import type { SelectableItem } from '@/src/viewmodels/itemSelector';
import styles from './DebtsPreview.module.css';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

const ITEMS: SelectableItem[] = [
  { id: 'fuel', bucketId: 't', bucketName: 'Transport', name: 'Fuel for deliveries', dueDate: d(2027, 1, 20), amount: 30_000 },
  { id: 'taxi', bucketId: 't', bucketName: 'Transport', name: 'Taxi to the market', dueDate: d(2027, 1, 31), amount: 20_000 },
  { id: 'elec', bucketId: 'u', bucketName: 'Utilities', name: 'Electricity', dueDate: d(2027, 1, 20), amount: 25_000 },
  { id: 'third', bucketId: 's', bucketName: 'Shop stock', name: 'Third order', dueDate: d(2027, 2, 9), amount: 150_000 },
  { id: 'second', bucketId: 's', bucketName: 'Shop stock', name: 'Second order', dueDate: d(2027, 1, 26), amount: 150_000, onThisLoan: true },
];

const SCHEDULE = [
  ['28 Dec 2026', 6_400, 68_600, 571_400, 75_000],
  ['28 Jan 2027', 5_700, 69_300, 502_100, 75_000],
  ['28 Feb 2027', 5_000, 70_000, 432_100, 75_000],
  ['28 Aug 2027', 700, 71_600, 0, 72_300],
] as const;

type Open = null | 'popover' | 'sheet' | 'dialog' | 'side' | 'confirm';

export function DebtsPreview() {
  const [tab, setTab] = useState<'owe' | 'owed' | 'planned'>('owe');
  const [page, setPage] = useState<'overview' | 'schedule' | 'repayments'>('schedule');
  const [open, setOpen] = useState<Open>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [step, setStep] = useState(2);
  const [picked, setPicked] = useState<string[]>([]);

  return (
    <main className={styles.page}>
      <h1>Debts components</h1>

      <section>
        <h2>DebtRing</h2>
        <div className={styles.row}>
          <DebtRing size={36} share={0.36} state="active" label="36% paid" />
          <DebtRing size={36} share={0.25} state="owed" />
          <DebtRing size={36} share={0.35} state="overdue" />
          <DebtRing size={36} share={1} state="paidOff" />
          <DebtRing size={36} share={0.6} state="settled" />
          <DebtRing size={36} share={0} state="planned" />
        </div>
        <div className={styles.row}>
          <DebtRing size={64} share={0.38} state="active"><span className={styles.ringText}>38%</span></DebtRing>
          <DebtRing size={64} share={0.25} state="owed"><span className={styles.ringText}>25%</span></DebtRing>
          <DebtRing size={64} share={0} state="planned"><span className={styles.ringMono}>10 Jan</span></DebtRing>
        </div>
        <div className={styles.row}>
          <DebtRing size={160} share={0.36} state="active"><span className={styles.heroPct}>36%</span><span className={styles.heroSub}>of the loan paid</span></DebtRing>
          <DebtRing size={160} share={1} state="paidOff"><span className={styles.heroPct}>Paid</span></DebtRing>
          <DebtRing size={160} share={0.6} state="settled"><span className={styles.heroPct}>60%</span></DebtRing>
          <DebtRing size={160} share={0} state="planned"><span className={styles.heroPct}>10 Jan</span><span className={styles.heroSub}>expected</span></DebtRing>
        </div>
      </section>

      <section>
        <h2>Date tile</h2>
        <div className={styles.row}>
          <DateTile date={d(2026, 12, 28)} />
          <DateTile date={d(2026, 12, 15)} tone="in" />
          <DateTile date={d(2026, 12, 1)} tone="overdue" />
        </div>
      </section>

      <section>
        <h2>Tabs</h2>
        <div className={styles.row}>
          <strong>Your debts</strong>
          <ListTabs variant="phone" label="Your debts" value={tab} onChange={setTab} options={[{ value: 'owe', label: 'Owe' }, { value: 'owed', label: 'Owed' }, { value: 'planned', label: 'Planned' }]} />
        </div>
        <div className={styles.row}>
          <ListTabs variant="web" label="Your debts" value={tab} onChange={setTab} options={[{ value: 'owe', label: 'You owe' }, { value: 'owed', label: 'Owed to you' }, { value: 'planned', label: 'Planned' }]} />
        </div>
        <PageTabs label="Debt" value={page} onChange={setPage} options={[{ value: 'overview', label: 'Overview' }, { value: 'schedule', label: 'Schedule' }, { value: 'repayments', label: 'Repayments' }]} />
      </section>

      <section>
        <h2>Data table</h2>
        <DataTable
          label="Schedule"
          chevron
          columns={[
            { key: 'due', label: 'Due', width: '1fr' },
            { key: 'interest', label: 'To interest', width: '140px', amount: true },
            { key: 'loan', label: 'Off the loan', width: '140px', amount: true },
            { key: 'after', label: 'Left after', width: '140px', amount: true },
            { key: 'pay', label: 'Payment', width: '140px', amount: true },
          ]}
          rows={SCHEDULE.map(([due, i, l, a, p], n) => ({
            key: due,
            highlight: n === 0,
            onClick: () => undefined,
            cells: { due, interest: fmt(i), loan: fmt(l), after: fmt(a), pay: <strong>{fmt(p)}</strong> },
          }))}
          total={{ due: 'Still to pay', interest: '32,300', loan: '640,000', after: '', pay: '672,300' }}
        />
      </section>

      <section>
        <h2>Overlays</h2>
        <div className={styles.row}>
          <button type="button" ref={setAnchor} onClick={() => setOpen('popover')}>Assign (popover)</button>
          <button type="button" onClick={() => setOpen('sheet')}>Add items (sheet)</button>
          <button type="button" onClick={() => setOpen('dialog')}>Stepped dialog</button>
          <button type="button" onClick={() => setOpen('side')}>Side sheet</button>
          <button type="button" onClick={() => setOpen('confirm')}>Confirm</button>
          <span>Picked: {picked.join(', ') || 'none'}</span>
        </div>
      </section>

      {(open === 'popover' || open === 'sheet') && (
        <ItemSelector
          presentation={open}
          anchor={open === 'popover' ? anchor : null}
          title={open === 'popover' ? 'Assign 50,000 to basket items' : 'Add items it pays for'}
          description={open === 'popover' ? 'Only items due on or after 10 Jan are shown, so the money is there in time.' : '50,000 of Loan from SGC is not assigned yet. Pick items from your baskets.'}
          items={ITEMS}
          amount={50_000}
          dueFrom={d(2027, 1, 10)}
          format={fmt}
          confirmLabel={(n, used) => (open === 'popover' ? `Assign ${n} ${n === 1 ? 'item' : 'items'}` : `Add ${n} ${n === 1 ? 'item' : 'items'}, ${fmt(used)}`)}
          onConfirm={(ids) => {
            setPicked(ids);
            setOpen(null);
          }}
          onCancel={() => setOpen(null)}
        />
      )}
      {open === 'dialog' && (
        <StepDialog
          title="New debt"
          steps={['The basics', 'The money', 'Interest', 'Paying it back']}
          step={step}
          onClose={() => setOpen(null)}
          footer={
            <>
              <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))}>Back</button>
              <button type="button" onClick={() => setStep((s) => Math.min(3, s + 1))}>Continue</button>
            </>
          }
        >
          <p>Step {step + 1} content.</p>
        </StepDialog>
      )}
      {open === 'side' && (
        <SideSheet title="Record a repayment" onClose={() => setOpen(null)} footer={<button type="button" onClick={() => setOpen(null)}>Record repayment</button>}>
          <p>The form goes here.</p>
        </SideSheet>
      )}
      {open === 'confirm' && (
        <ConfirmDialog
          title="Delete this repayment?"
          message="The balance goes back up by 75,000 and the wallet transaction is removed."
          confirmLabel="Delete repayment"
          cancelLabel="Cancel"
          onConfirm={() => setOpen(null)}
          onCancel={() => setOpen(null)}
        />
      )}
    </main>
  );
}
