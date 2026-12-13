'use client';

// Move money on a phone (money planning brief, revision 4, 5.2 and 5.3):
// B2 the move, B15 Record the move and B3 Paid another way as sheets. The
// hero is a white Budget card (decision 8).

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { useMove } from '@/src/logic/move/useLogic';
import { BudgetCard } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import type { MoveDetail } from '@/src/viewmodels/moveDetail';
import type { MoveWay } from '@/src/viewmodels/walletFees';
import styles from '@/src/phone/screens/MoneyDetail/MoneyDetail.module.css';

type Logic = ReturnType<typeof useMove>;
export type RecordState = Logic['record'];
export type ResolveState = Logic['resolve'];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthWords = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export function MoveScreen({ moveKey }: { moveKey: string }) {
  const m = useMove(moveKey);
  return <MoveLayout detail={m.detail} loading={m.loading} back={`/budget/transfers?month=${m.month}`} way={m.way} onWay={(w) => void m.pickWay(w)} record={m.record} resolve={m.resolve} />;
}

/** Presentational: the dev preview renders it with the sample month. */
export function MoveLayout({ detail: d, loading, back, way, onWay, record, resolve }: { detail: MoveDetail | null; loading: boolean; back: string; way: MoveWay; onWay: (w: MoveWay) => void; record: RecordState; resolve: ResolveState }) {
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Link href={back} className={styles.back} aria-label="Back to Transfers">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden />
        </Link>
        <h1 className={styles.title}>Move money</h1>
      </header>
      <ScreenState loading={loading} />
      {!loading && !d && <p className={styles.missing}>Nothing to move between these wallets this month.</p>}
      {!loading && d && (
        <>
          <BudgetCard label={d.hero.label} figure={formatMoney(d.hero.figure)} line={d.hero.line} tags={d.hero.pills} />
          {d.ways.length > 0 && (
            <div className={styles.field} role="radiogroup" aria-label="Ways to move it">
              <span className={styles.label}>Ways to move it</span>
              {d.ways.map((w) => (
                <button key={w.way} type="button" role="radio" aria-checked={way === w.way} className={styles.option} onClick={() => onWay(w.way)}>
                  <span>
                    <strong>
                      {w.title}
                      {w.cheapest && <span className={styles.tag}>Cheapest</span>}
                    </strong>
                    <span className={styles.hint}>{w.detail}</span>
                  </span>
                  <span className={styles.fee}>{w.fee === null ? 'Not set' : formatMoney(w.fee)}</span>
                </button>
              ))}
            </div>
          )}
          <div className={styles.card}>
            {[d.from, d.after].map((r) => (
              <div key={r.name} className={styles.use}>
                <span className={styles.useTop}>
                  <span className={styles.useText}>
                    <span className={styles.useName}>{r.name}</span>
                    <span className={styles.useDetail}>{r.detail}</span>
                  </span>
                  {r.amount !== null && <span className={styles.useAmount}>{formatMoney(r.amount)}</span>}
                </span>
              </div>
            ))}
          </div>
          {!d.done && (
            <div className={styles.actions}>
              <button type="button" className={styles.secondary} onClick={resolve.openResolve}>
                Paid another way
              </button>
              <button type="button" className={styles.primary} onClick={record.openRecord}>
                Record move
              </button>
            </div>
          )}
        </>
      )}
      {record.open && <RecordSheet r={record} />}
      {resolve.open && <ResolveSheet r={resolve} />}
    </div>
  );
}

function RecordSheet({ r }: { r: RecordState }) {
  return (
    <Modal sheet title="Record the move" onClose={r.close}>
      <form
        className={styles.sheet}
        onSubmit={(e) => {
          e.preventDefault();
          void r.submit();
        }}
      >
        <label className={styles.field}>
          <span className={styles.label}>Amount moved</span>
          <span className={styles.input}>
            <input inputMode="decimal" value={r.amount} onChange={(e) => r.setAmount(e.target.value)} placeholder="0" />
          </span>
        </label>
        {r.ways.length > 1 && (
          <label className={styles.field}>
            <span className={styles.label}>Way</span>
            <span className={styles.input}>
              <select value={r.way} onChange={(e) => r.setWay(e.target.value as MoveWay)}>
                {r.ways.map((w) => (
                  <option key={w.way} value={w.way}>
                    {w.title}
                  </option>
                ))}
              </select>
            </span>
          </label>
        )}
        <label className={styles.field}>
          <span className={styles.label}>Date</span>
          <span className={styles.input}>
            <input type="date" value={r.date} onChange={(e) => r.setDate(e.target.value)} />
          </span>
        </label>
        {r.askMonth && (
          <label className={styles.field}>
            <span className={styles.label}>It is for</span>
            <span className={styles.input}>
              <select value={r.forMonth} onChange={(e) => r.setForMonth(e.target.value)}>
                {r.months.map((m) => (
                  <option key={m} value={m}>
                    {monthWords(m)}
                  </option>
                ))}
              </select>
            </span>
            <span className={styles.hint}>The date is in another month. Pick the month this move counts for.</span>
          </label>
        )}
        <label className={styles.field}>
          <span className={styles.label}>Charge paid</span>
          <span className={styles.input}>
            <input inputMode="decimal" value={r.charge} onChange={(e) => r.setCharge(e.target.value)} placeholder="0" />
          </span>
          <span className={styles.hint}>{r.hint}</span>
        </label>
        <button type="submit" className={styles.submit} disabled={r.saving}>
          {r.saving ? 'Saving…' : 'Mark as moved'}
        </button>
      </form>
    </Modal>
  );
}

function ResolveSheet({ r }: { r: ResolveState }) {
  return (
    <Modal sheet title="Paid another way" onClose={r.close}>
      <form
        className={styles.sheet}
        onSubmit={(e) => {
          e.preventDefault();
          void r.submit();
        }}
      >
        <p className={styles.hint}>{r.lead} Tell Dreda what happened instead so the budget stays right.</p>
        {r.shares.length > 1 && (
          <div className={styles.chips} role="group" aria-label="Which payments">
            {r.shares.map((s) => (
              <button key={s.id} type="button" className={styles.chip} aria-pressed={r.items.includes(s.id)} onClick={() => r.toggleItem(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        )}
        <div className={styles.field} role="radiogroup" aria-label="What happened">
          {r.choices.map((c) => (
            <button key={c.how} type="button" role="radio" aria-checked={r.how === c.how} className={styles.option} onClick={() => r.setHow(c.how)}>
              <span>
                <strong>{c.title}</strong>
                <span className={styles.hint}>{c.detail}</span>
              </span>
            </button>
          ))}
        </div>
        {r.how === 'other_wallet' && (
          <label className={styles.field}>
            <span className={styles.label}>Came from</span>
            <span className={styles.input}>
              <select value={r.via} onChange={(e) => r.setVia(e.target.value)}>
                <option value="">Choose a wallet</option>
                {r.wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </span>
          </label>
        )}
        <label className={styles.field}>
          <span className={styles.label}>Amount</span>
          <span className={styles.input}>
            <input inputMode="decimal" value={r.amount} onChange={(e) => r.setAmount(e.target.value)} placeholder="0" />
            <span className={styles.unit}>{r.currency}</span>
          </span>
          <span className={styles.hint}>Change it if only part of the move was replaced.</span>
        </label>
        <button type="submit" className={styles.submit} disabled={r.saving}>
          {r.saving ? 'Saving…' : 'Save'}
        </button>
      </form>
    </Modal>
  );
}
