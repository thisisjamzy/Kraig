'use client';

// New income and Edit (money planning brief, revision 4, 3.2, B6). Loans
// are never income: the kind list says so and points to Debts.

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { INCOME_KINDS, useIncomeLineForm } from '@/src/logic/incomeLine/useLogic';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

export function IncomeLineForm({ lineId }: { lineId?: string }) {
  const f = useIncomeLineForm(lineId ?? null);
  const backHref = lineId ? `/budget/income/${lineId}` : '/budget/income';
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href={backHref} className={styles.back} aria-label="Back">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>{f.editing ? 'Edit income' : 'New income'}</h1>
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
              <input value={f.name} onChange={(e) => f.setName(e.target.value)} placeholder="Salary, Shop sales" autoComplete="off" />
            </span>
          </label>

          <div className={styles.field} role="group" aria-label="What kind of income">
            <span className={styles.label}>What kind of income</span>
            <span className={styles.chips}>
              {INCOME_KINDS.map((k) => (
                <button key={k.value} type="button" className={styles.chip} aria-pressed={f.kind === k.value} onClick={() => f.setKind(k.value)}>
                  {k.label}
                </button>
              ))}
            </span>
            <p className={styles.hint}>
              Borrowed money is not income. Add loans in <Link href="/debts">Debts</Link>.
            </p>
          </div>

          <label className={styles.field}>
            <span className={styles.label}>{f.mode === 'trickle' ? 'Amount you expect a month' : 'Amount you expect'}</span>
            <span className={styles.input}>
              <input inputMode="decimal" value={f.amount} onChange={(e) => f.setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" />
              <span className={styles.unit}>{f.currency}</span>
            </span>
          </label>

          <div className={styles.field} role="group" aria-label="How it comes">
            <span className={styles.label}>How it comes</span>
            <span className={styles.chips}>
              <button type="button" className={styles.chip} aria-pressed={f.once} onClick={() => f.setOnce(true)}>
                Once
              </button>
              <button type="button" className={styles.chip} aria-pressed={!f.once} onClick={() => f.setOnce(false)}>
                Repeats
              </button>
            </span>
          </div>

          <div className={styles.field} role="group" aria-label="All at once or bit by bit">
            <span className={styles.label}>All at once or bit by bit</span>
            <span className={styles.chips}>
              <button type="button" className={styles.chip} aria-pressed={f.mode === 'lump_sum'} onClick={() => f.setMode('lump_sum')}>
                All at once
              </button>
              <button type="button" className={styles.chip} aria-pressed={f.mode === 'trickle'} onClick={() => f.setMode('trickle')}>
                Bit by bit, daily or weekly
              </button>
            </span>
          </div>

          {f.mode === 'trickle' && (
            <div className={styles.field}>
              <span className={styles.chips} role="group" aria-label="How often">
                <button type="button" className={styles.chip} aria-pressed={f.trickleEvery === 'day'} onClick={() => f.setTrickleEvery('day')}>
                  Every day
                </button>
                <button type="button" className={styles.chip} aria-pressed={f.trickleEvery === 'week'} onClick={() => f.setTrickleEvery('week')}>
                  Every week
                </button>
              </span>
              <label className={styles.field}>
                <span className={styles.label}>How much {f.trickleEvery === 'day' ? 'a day' : 'a week'}</span>
                <span className={styles.input}>
                  <input inputMode="decimal" value={f.trickleAmount} onChange={(e) => f.setTrickleAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" />
                  <span className={styles.unit}>{f.currency}</span>
                </span>
              </label>
            </div>
          )}

          {f.mode === 'lump_sum' && (
            <label className={styles.field}>
              <span className={styles.label}>Expected on</span>
              <span className={styles.input}>
                <input type="date" value={f.expectedOn} onChange={(e) => f.setExpectedOn(e.target.value)} />
              </span>
            </label>
          )}

          <label className={styles.field}>
            <span className={styles.label}>Lands in</span>
            <span className={styles.input}>
              <select value={f.walletId} onChange={(e) => f.setWalletId(e.target.value)}>
                <option value="">Pick a wallet</option>
                {f.wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </span>
          </label>

          {f.kind === 'investment_return' && (
            <section className={styles.box} aria-label="Comes back from an expense">
              <label className={styles.toggleRow}>
                <span>
                  <strong>Comes back from an expense</strong>
                  <span className={styles.hint}>Link the money you spent to earn this, to see the return.</span>
                </span>
                <input type="checkbox" role="switch" checked={f.linksExpense} onChange={(e) => f.setLinksExpense(e.target.checked)} />
              </label>
              {f.linksExpense && (
                <>
                  {f.expenses.length === 0 && <p className={styles.hint}>No expenses recorded lately.</p>}
                  <div role="radiogroup" aria-label="One I already recorded" className={styles.field}>
                    {f.expenses.slice(0, 5).map((e) => (
                      <button key={e.id} type="button" role="radio" aria-checked={f.linkedExpenseId === e.id} className={styles.option} onClick={() => f.setLinkedExpenseId(e.id)}>
                        <span>
                          <strong>{e.label}</strong>
                          <span className={styles.hint}>{e.detail}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <Link href={f.recordExpenseHref} className={styles.option}>
                    <span>
                      <strong>Record the expense now</strong>
                      <span className={styles.hint}>Add what you spent, then come back and pick it here.</span>
                    </span>
                  </Link>
                  {f.returnLine && <p className={styles.returnLine}>{f.returnLine}</p>}
                </>
              )}
            </section>
          )}

          {f.errors.length > 0 && (
            <ul className={styles.errors} role="alert">
              {f.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}

          <button type="submit" className={styles.submit} disabled={f.saving}>
            {f.saving ? 'Saving…' : f.editing ? 'Save' : 'Add income'}
          </button>
        </form>
      )}
    </div>
  );
}
