'use client';

// B16 New item (money planning brief, revision 4, 5.4).

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { useItemForm } from '@/src/logic/itemForms/useLogic';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

export function ItemForm() {
  const f = useItemForm();
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href={f.back} className={styles.back} aria-label="Back">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>New item</h1>
      </header>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          void f.save();
        }}
      >
        <label className={styles.field}>
          <span className={styles.label}>In basket</span>
          <span className={styles.input}>
            <select value={f.basketId} onChange={(e) => f.setBasketId(e.target.value)}>
              <option value="">Pick a basket</option>
              {f.baskets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </span>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Name</span>
          <span className={styles.input}>
            <input value={f.name} onChange={(e) => f.setName(e.target.value)} placeholder="Internet" autoComplete="off" />
          </span>
        </label>
        <div className={styles.field}>
          <span className={styles.label}>What kind</span>
          <span className={styles.chips} role="group" aria-label="What kind">
            <button type="button" className={styles.chip} aria-pressed={f.kind === 'payment'} onClick={() => f.setKind('payment')}>
              Payment, on a date
            </button>
            <button type="button" className={styles.chip} aria-pressed={f.kind === 'allowance'} onClick={() => f.setKind('allowance')}>
              Allowance, over the month
            </button>
          </span>
        </div>
        <label className={styles.field}>
          <span className={styles.label}>Amount</span>
          <span className={styles.input}>
            <input inputMode="decimal" value={f.amount} onChange={(e) => f.setAmount(e.target.value)} placeholder="0" />
            <span className={styles.unit}>{f.currency}</span>
          </span>
        </label>
        {f.kind === 'payment' && (
          <div className={styles.field}>
            <span className={styles.label}>When</span>
            <span className={styles.chips} role="group" aria-label="Repeats">
              <button type="button" className={styles.chip} aria-pressed={f.repeats} onClick={() => f.setRepeats(true)}>
                Every month
              </button>
              <button type="button" className={styles.chip} aria-pressed={!f.repeats} onClick={() => f.setRepeats(false)}>
                Once
              </button>
            </span>
            {f.repeats ? (
              <span className={styles.input}>
                <input inputMode="numeric" aria-label="Day of the month" value={f.day} onChange={(e) => f.setDay(e.target.value)} />
                <span className={styles.unit}>day of the month</span>
              </span>
            ) : (
              <span className={styles.input}>
                <input type="date" aria-label="Date" value={f.date} onChange={(e) => f.setDate(e.target.value)} />
              </span>
            )}
            <span className={styles.hint}>{f.when}</span>
          </div>
        )}
        <label className={styles.field}>
          <span className={styles.label}>Paid from</span>
          <span className={styles.input}>
            <select value={f.paidFrom} onChange={(e) => f.setWalletId(e.target.value)}>
              <option value="">Pick a wallet</option>
              {f.wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </span>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Paid for by</span>
          <span className={styles.input}>
            <select value={f.fundedBy} onChange={(e) => f.setLineId(e.target.value)}>
              <option value="">Not linked</option>
              <optgroup label="Income">
                {f.sources
                  .filter((s) => !s.loan)
                  .map((s) => (
                    <option key={s.lineId} value={s.lineId}>
                      {s.name}
                    </option>
                  ))}
              </optgroup>
              {f.sources.some((s) => s.loan) && (
                <optgroup label="Loans">
                  {f.sources
                    .filter((s) => s.loan)
                    .map((s) => (
                      <option key={s.lineId} value={s.lineId}>
                        {s.name}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </span>
          {f.paidForHint && <span className={styles.hint}>{f.paidForHint}</span>}
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Category</span>
          <span className={styles.input}>
            <select value={f.categoryId} onChange={(e) => f.setCategoryId(e.target.value)}>
              <option value="">No category</option>
              {f.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </span>
        </label>
        {f.errors.length > 0 && (
          <ul className={styles.errors} role="alert">
            {f.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <button type="submit" className={styles.submit} disabled={f.saving}>
          {f.saving ? 'Adding…' : 'Add item'}
        </button>
      </form>
    </div>
  );
}
