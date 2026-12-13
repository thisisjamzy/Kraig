'use client';

// B17 New basket (money planning brief, revision 4, 5.4). Funded by shows
// each income line (and loan) with what is not planned on it, and the move
// Dreda adds when it lands in another wallet.

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { useBasketForm } from '@/src/logic/itemForms/useLogic';
import { formatMoney } from '@/src/widgets/Money/Money';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

const HOLDS = [
  { value: 'allowance' as const, title: 'Allowance', text: 'One amount you spend through the month, like fuel or taxis' },
  { value: 'payments' as const, title: 'Payments on dates', text: 'Bills with a due date, like rent or internet' },
];

export function BasketForm() {
  const f = useBasketForm();
  const amount = Number(f.amount) || 0;
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href="/budget/expenses" className={styles.back} aria-label="Back to Expenses">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>New basket</h1>
      </header>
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
            <input value={f.name} onChange={(e) => f.setName(e.target.value)} placeholder="Transport" autoComplete="off" />
          </span>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Kept in</span>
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
          <span className={styles.hint}>Items in this basket are paid from this wallet.</span>
        </label>
        <div className={styles.field} role="radiogroup" aria-label="What it holds">
          <span className={styles.label}>What it holds</span>
          {HOLDS.map((h) => (
            <button key={h.value} type="button" role="radio" aria-checked={f.holds === h.value} className={styles.option} onClick={() => f.setHolds(h.value)}>
              <span>
                <strong>{h.title}</strong>
                <span className={styles.hint}>{h.text}</span>
              </span>
            </button>
          ))}
        </div>
        {f.holds === 'allowance' && (
          <label className={styles.field}>
            <span className={styles.label}>Amount each month</span>
            <span className={styles.input}>
              <input inputMode="decimal" value={f.amount} onChange={(e) => f.setAmount(e.target.value)} placeholder="0" />
              <span className={styles.unit}>{f.currency}</span>
            </span>
            {f.weekly && <span className={styles.hint}>{f.weekly}</span>}
          </label>
        )}
        <div className={styles.field} role="radiogroup" aria-label="Funded by">
          <span className={styles.label}>Funded by</span>
          {f.sources.length === 0 && <span className={styles.hint}>No income lines this month yet.</span>}
          {f.sources.map((s) => (
            <button key={s.lineId} type="button" role="radio" aria-checked={f.lineId === s.lineId} className={styles.option} onClick={() => f.setLineId(f.lineId === s.lineId ? '' : s.lineId)}>
              <span>
                <strong>{s.name}</strong>
                <span className={styles.hint}>{s.line}</span>
              </span>
              {f.lineId === s.lineId && amount > 0 && <span className={styles.fee}>{formatMoney(amount)}</span>}
            </button>
          ))}
        </div>
        {f.errors.length > 0 && (
          <ul className={styles.errors} role="alert">
            {f.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <button type="submit" className={styles.submit} disabled={f.saving}>
          {f.saving ? 'Creating…' : 'Create basket'}
        </button>
      </form>
    </div>
  );
}
