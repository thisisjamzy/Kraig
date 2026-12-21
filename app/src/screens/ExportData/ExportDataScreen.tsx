'use client';

import { ChevronLeft } from 'lucide-react';
import { useLogic } from '@/src/logic/exportData/useLogic';
import { useDreddaTransfer } from '@/src/logic/exportData/useDreddaTransfer';
import { EntityPicker } from '@/src/widgets/EntityPicker/EntityPicker';
import { ScreenHeader } from '@/src/widgets/ScreenHeader/ScreenHeader';
import styles from './ExportDataScreen.module.css';

export function ExportDataScreen() {
  const { selected, setSelected, exporting, error, done, handleExport, goBack } = useLogic();
  const transfer = useDreddaTransfer();

  return (
    <div className={styles.page}>
      <ScreenHeader
        left={
          <button type="button" className={styles.backButton} onClick={goBack} aria-label="Back">
            <ChevronLeft size={18} strokeWidth={2} />
          </button>
        }
        title="Export data"
      />

      <p className={styles.helperText}>
        Choose what to include. Everything you pick downloads as one Excel file, one sheet per entity.
      </p>

      <EntityPicker selected={selected} onChange={setSelected} />

      {error && <p className={styles.errorText}>{error}</p>}
      {done && !error && <p className={styles.successText}>Your export downloaded.</p>}

      <button
        type="button"
        className={styles.primaryButton}
        disabled={selected.size === 0 || exporting}
        onClick={() => void handleExport()}
      >
        {exporting ? 'Exporting…' : 'Export'}
      </button>

      <section className={styles.section} aria-labelledby="move-to-dredda">
        <h2 id="move-to-dredda" className={styles.sectionTitle}>
          Move to Dredda
        </h2>
        <p className={styles.helperText}>
          Every money record you have, from the start, archived and paid off ones too, in one zip file that Dredda reads.
        </p>

        {transfer.progress && (
          <div className={styles.progress} role="status">
            <div className={styles.progressTrack}>
              <div className={styles.progressFill} style={{ width: `${Math.round((transfer.progress.done / Math.max(1, transfer.progress.total)) * 100)}%` }} />
            </div>
            <p className={styles.helperText}>
              Reading {transfer.progress.label}, {transfer.progress.done} of {transfer.progress.total}
            </p>
          </div>
        )}
        {transfer.error && <p className={styles.errorText}>{transfer.error}</p>}
        {transfer.result && (
          <div className={styles.result}>
            <p className={styles.successText}>
              {transfer.result.fileName} downloaded: {transfer.result.records.toLocaleString('en-GB')} records.
            </p>
            <ul className={styles.countList}>
              {transfer.result.files.map((f) => (
                <li key={f.path} className={styles.countRow}>
                  <span>{f.collection}</span>
                  <span className={styles.countValue}>{f.count.toLocaleString('en-GB')}</span>
                </li>
              ))}
            </ul>
            {transfer.result.warnings > 0 && (
              <p className={styles.helperText}>
                {transfer.result.warnings} {transfer.result.warnings === 1 ? 'thing needs' : 'things need'} a look. They are listed under warnings in manifest.json; nothing was left out or changed.
              </p>
            )}
          </div>
        )}

        <button type="button" className={styles.secondaryButton} disabled={transfer.busy} onClick={() => void transfer.run()}>
          {transfer.busy ? 'Reading your records…' : 'Download for Dredda'}
        </button>
      </section>
    </div>
  );
}
