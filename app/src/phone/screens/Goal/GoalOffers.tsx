'use client';

// Savings baskets offered as goals (money planning brief, revision 4,
// 4.1). Each is converted only on the owner's yes; Not now keeps it a
// basket and stops asking.

import { useState } from 'react';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { useGoalOffers } from '@/src/logic/goal/useLogic';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import type { GoalOffer } from '@/src/viewmodels/goalOffer';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

export function GoalOffers() {
  const o = useGoalOffers();
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href="/budget/savings" className={styles.back} aria-label="Back to Savings">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>Turn into goals</h1>
      </header>
      <ScreenState loading={o.loading} />
      {!o.loading && o.offers.length === 0 && <p className={styles.missing}>No savings baskets to turn into goals.</p>}
      {o.offers.map((offer) => (
        <OfferCard key={offer.basketId} offer={offer} wallets={o.savingsWallets} busy={o.busy === offer.basketId} onConvert={o.convert} onDismiss={o.dismiss} />
      ))}
    </div>
  );
}

function OfferCard({ offer, wallets, busy, onConvert, onDismiss }: { offer: GoalOffer; wallets: { id: string; name: string }[]; busy: boolean; onConvert: (o: GoalOffer, walletId: string, alreadySaved: number) => void; onDismiss: (o: GoalOffer) => void }) {
  const [walletId, setWalletId] = useState(offer.walletId ?? '');
  const [saved, setSaved] = useState('');
  const by = offer.targetDate.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  const monthly = offer.sources.reduce((s, x) => s + (x.amount ?? 0), 0);
  return (
    <section className={styles.box} aria-label={offer.name}>
      <span className={styles.toggleRow}>
        <span>
          <strong>{offer.name}</strong>
          <span className={styles.hint}>
            {formatMoney(offer.target)} by {by}. {monthly > 0 ? `Its items plan ${formatMoney(monthly)} a month; that becomes the goal's monthly saving.` : 'No income is planned for it yet.'}
            {offer.unfunded.length > 0 && ` ${offer.unfunded.join(', ')} ${offer.unfunded.length === 1 ? 'has' : 'have'} no income behind ${offer.unfunded.length === 1 ? 'it' : 'them'} and ${offer.unfunded.length === 1 ? 'is' : 'are'} not carried over.`}
          </span>
        </span>
      </span>
      <label className={styles.field}>
        <span className={styles.label}>Kept in</span>
        <span className={styles.input}>
          <select value={walletId} onChange={(e) => setWalletId(e.target.value)}>
            <option value="">{wallets.length ? 'Pick a savings wallet' : 'No savings wallet yet'}</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </span>
        {!offer.walletId && <span className={styles.hint}>Goals live in a savings wallet. Pick one or create one.</span>}
      </label>
      <label className={styles.field}>
        <span className={styles.label}>Already saved for it</span>
        <span className={styles.input}>
          <input inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" />
        </span>
      </label>
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={() => onDismiss(offer)}>
          Not now
        </button>
        <button type="button" className={styles.primary} disabled={busy || !walletId} onClick={() => onConvert(offer, walletId, Number(saved) || 0)}>
          {busy ? 'Making it…' : 'Make it a goal'}
        </button>
      </div>
    </section>
  );
}
