'use client';

// New savings goal and Edit (money planning brief, revision 4, 4.3, B8).
// A goal lives in a savings wallet; its money comes from income lines, a
// fixed amount or whatever is left after the line's other uses.

import Link from 'next/link';
import { ChevronLeft, Plus, X } from 'lucide-react';
import { useGoalForm } from '@/src/logic/goal/useLogic';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

export function GoalForm({ goalId }: { goalId?: string }) {
  const f = useGoalForm(goalId ?? null);
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href={goalId ? `/budget/savings/${goalId}` : '/budget/savings'} className={styles.back} aria-label="Back">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>{f.editing ? 'Edit goal' : 'New savings goal'}</h1>
      </header>
      <ScreenState loading={f.loading} />
      {!f.loading && (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            void f.save();
          }}
        >
          <label className={styles.field}>
            <span className={styles.label}>Name</span>
            <span className={styles.input}>
              <input value={f.name} onChange={(e) => f.setName(e.target.value)} placeholder="School fees" autoComplete="off" />
            </span>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Target</span>
            <span className={styles.input}>
              <input inputMode="decimal" value={f.target} onChange={(e) => f.setTarget(e.target.value)} placeholder="0" />
              <span className={styles.unit}>{f.currency}</span>
            </span>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>By when</span>
            <span className={styles.input}>
              <input type="date" value={f.targetDate} onChange={(e) => f.setTargetDate(e.target.value)} />
            </span>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Kept in</span>
            <span className={styles.input}>
              <select value={f.walletId} onChange={(e) => f.setWalletId(e.target.value)}>
                <option value="">{f.savingsWallets.length ? 'Pick a savings wallet' : 'No savings wallet yet'}</option>
                {f.savingsWallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </span>
            <span className={styles.hint}>
              Money for this goal is moved into this savings wallet.{!f.savingsWallets.length && <> <Link href="/wallets/new">Create a savings wallet</Link>.</>}
            </span>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Already saved</span>
            <span className={styles.input}>
              <input inputMode="decimal" value={f.alreadySaved} onChange={(e) => f.setAlreadySaved(e.target.value)} placeholder="0" />
              <span className={styles.unit}>{f.currency}</span>
            </span>
            <span className={styles.hint}>What is already in {f.walletName ?? 'the wallet'} for this goal.</span>
          </label>

          <section className={styles.box} aria-label="Where the money comes from">
            <span className={styles.toggleRow}>
              <span>
                <strong>Where the money comes from</strong>
                <span className={styles.hint}>Pick any income. A fixed amount, or whatever is left after its other uses.</span>
              </span>
            </span>
            {f.sources.map((s, i) => (
              <div key={i} className={styles.sourceRow}>
                <select aria-label="Income" value={s.incomeLineId ?? ''} onChange={(e) => f.updateSource(i, { incomeLineId: e.target.value })}>
                  {f.lines.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <select aria-label="How much" value={s.mode ?? 'fixed'} onChange={(e) => f.updateSource(i, { mode: e.target.value as 'fixed' | 'left_over' })}>
                  <option value="fixed">A month</option>
                  <option value="left_over">Left over</option>
                </select>
                {(s.mode ?? 'fixed') === 'fixed' && <input aria-label="Amount a month" inputMode="decimal" value={s.amount ? String(s.amount) : ''} onChange={(e) => f.updateSource(i, { amount: Number(e.target.value.replace(/[^\d.]/g, '')) || 0 })} placeholder="0" />}
                <button type="button" className={styles.linkButton} onClick={() => f.removeSource(i)} aria-label="Remove this source">
                  <X size={18} strokeWidth={2} aria-hidden />
                </button>
              </div>
            ))}
            <button type="button" className={styles.linkButton} onClick={f.addSource} disabled={!f.lines.length}>
              <Plus size={16} strokeWidth={2.25} aria-hidden /> Add a source
            </button>
          </section>

          {f.line && <p className={f.line.tone === 'success' ? styles.returnLine : styles.errors}>{f.line.text}</p>}

          {f.errors.length > 0 && (
            <ul className={styles.errors} role="alert">
              {f.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <button type="submit" className={styles.submit} disabled={f.saving}>
            {f.saving ? 'Saving…' : f.editing ? 'Save' : 'Create goal'}
          </button>
        </form>
      )}
    </div>
  );
}
