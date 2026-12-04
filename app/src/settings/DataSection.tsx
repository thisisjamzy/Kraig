'use client';

// Settings > Data (brief 3 Dec 2026, data workflow, 8): a Time card and a
// Money card, each with Export, Import and Download template; then Full
// backup (every record, Excel, CSV or JSON) and Full restore. The old
// entity import and its template page are gone: Time and Money files
// replace them, and Full restore keeps the backup engine.

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLogic as useExport } from '@/src/logic/exportData/useLogic';
import { addMonths, MAX_MONTHS, monthOf, useMoneyExport } from '@/src/logic/moneyExchange/useMoneyExchange';
import { downloadMoneyTemplate, downloadTimeTemplate } from '@/src/logic/dataExchange/templates';
import { useCurrencyContext } from '@/src/shared/firestore/queries';
import { monthLabel } from '@/src/shared/exchange/moneyExport';
import { Group, Row } from './SettingsSections';
import styles from './Settings.module.css';

export function DataSection() {
  const ex = useExport();
  const busy = ex.exporting;
  const money = useMoneyExport();
  const { ctx } = useCurrencyContext();
  const thisMonth = monthOf(new Date(), money.timeZone);
  const months = useMemo(() => Array.from({ length: 36 }, (_, i) => addMonths(thisMonth, -i)), [thisMonth]);
  const [from, setFrom] = useState(() => addMonths(thisMonth, -1));
  const [to, setTo] = useState(thisMonth);
  const span = (Number(to.slice(0, 4)) * 12 + Number(to.slice(5))) - (Number(from.slice(0, 4)) * 12 + Number(from.slice(5))) + 1;
  const rangeProblem = span < 1 ? 'From is after To.' : span > MAX_MONTHS ? `At most ${MAX_MONTHS} months in one file.` : null;
  return (
    <>
      <Group title="Time">
        <Row label="Plan your week" description="Export a week of tasks and blocks for your AI, then import what it sends back.">
          <span className={styles.pair}>
            <Link className={styles.button} href="/projects/plan">
              Export
            </Link>
            <Link className={styles.button} href="/projects/plan?step=import">
              Import
            </Link>
          </span>
        </Row>
        <Row label="Time template" description="The Time workbook with no rows: Areas, Folders, Projects, Tasks, Recurring and Week priorities.">
          <button type="button" className={styles.link} onClick={() => void downloadTimeTemplate(money.timeZone, ctx.display)}>
            Download
          </button>
        </Row>
        <Row label="Task list" description="One list of tasks: each row says its area, folder and project, and anything new is created.">
          <Link className={styles.link} href="/settings/import">
            Import
          </Link>
        </Row>
      </Group>
      <Group title="Money">
        <Row stack label="Export months" description={rangeProblem ?? `Categories, baskets and items, transactions, debts and wallets for ${from === to ? monthLabel(from) : `${monthLabel(from)} to ${monthLabel(to)}`}. Plan changes in the file apply from ${monthLabel(addMonths(to, 1))}.`}>
          <span className={styles.pair}>
            <select className={styles.select} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From month">
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
            <select className={styles.select} value={to} onChange={(e) => setTo(e.target.value)} aria-label="To month">
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
            <button type="button" className={styles.button} disabled={money.busy || money.loading || Boolean(rangeProblem)} onClick={() => void money.exportMonths(from, to)}>
              {money.busy ? 'Exporting…' : 'Export'}
            </button>
          </span>
        </Row>
        <Row stack label="Other ways" description="Copy the instructions and every sheet for pasting into an AI chat, or download each sheet as a CSV in a .zip. The .xlsx file is still the way back in.">
          <span className={styles.pair}>
            <button type="button" className={styles.button} disabled={money.busy || money.loading || Boolean(rangeProblem)} onClick={() => void money.exportMonths(from, to, undefined, 'copy')}>
              Copy for AI
            </button>
            <button type="button" className={styles.button} disabled={money.busy || money.loading || Boolean(rangeProblem)} onClick={() => void money.exportMonths(from, to, undefined, 'csv')}>
              CSV (.zip)
            </button>
          </span>
        </Row>
        <Row label="Import a Money file" description="A Money file your AI returned, or one you filled in. You review every change before anything is written.">
          <Link className={styles.button} href="/settings/money-import">
            Import
          </Link>
        </Row>
        <Row label="Money template" description="The Money workbook with no rows: Categories, Baskets, Basket items, Transactions and Debts.">
          <button type="button" className={styles.link} onClick={() => void downloadMoneyTemplate(money.timeZone, ctx.display)}>
            Download
          </button>
        </Row>
      </Group>
      <Group title="Backup">
        <Row stack label="Full backup" description={ex.error ?? (ex.done ? 'Your backup downloaded.' : 'Every record, as a spreadsheet, CSV files or JSON.')}>
          <span className={styles.pair}>
            <button type="button" className={styles.button} disabled={busy} onClick={() => void ex.handleExport('xlsx')}>
              Excel
            </button>
            <button type="button" className={styles.button} disabled={busy} onClick={() => void ex.handleExport('csv')}>
              CSV
            </button>
            <button type="button" className={styles.button} disabled={busy} onClick={() => void ex.handleExport('json')}>
              JSON
            </button>
          </span>
        </Row>
        <Row label="Full restore" description="Bring back a Full backup (Excel or CSV) into this account.">
          <Link className={styles.link} href="/settings/import?mode=restore">
            Restore
          </Link>
        </Row>
      </Group>
    </>
  );
}
