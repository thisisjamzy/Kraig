'use client';

// A planned debt on a phone (docs/screens/debts/phone D09 to D12):
//   - D09: the dashed ring with the expected date, "500,000 planned", It
//     came in, Partly, It did not happen, Change the date; three tiles;
//     "When it comes in, it pays for" (one split bar by basket, each
//     basket with its items, Not assigned yet); planned repayments;
//     Details.
//   - D09A add items (the item selector sheet), D09D change the date,
//     D09M the menu (Edit plan, Export as PDF in Phase 7, Delete plan).
//   - D10 It came in (sheet); D11 partly (a sheet, then "What does it
//     cover?"); D12 did not happen (confirm, then the items that depended
//     on it with one choice for all).
// The data and the writes are src/logic/plannedDebtDetail.

import { loadReceiptAssets } from '@/src/logic/planningBucket/receiptPdf';
import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Download, MoreHorizontal, Pencil, Trash2, X } from 'lucide-react';
import { useLogic, SAVE_ERROR, type Funded } from '@/src/logic/plannedDebtDetail/useLogic';
import { useInterestFields } from '@/src/logic/debtForm/interestFields';
import { isoDay, fromIso } from '@/src/logic/debtForm/interestFields';
import { cameInLine, coverLabel, coverView, restChoices, sameForAll, type RestChoice } from '@/src/viewmodels/plannedDebtPage';
import { CONFIDENCE_LABEL } from '@/src/viewmodels/plannedDebt';
import type { PlannedDebtConfidence } from '@/src/shared/firestore/types';
import { DebtRing } from '@/src/widgets/Debts/DebtRing';
import { ItemSelector } from '@/src/widgets/Debts/ItemSelector';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { formatMoney } from '@/src/widgets/Money/Money';
import { MenuRow, TopBar, phoneStyles as styles } from '@/src/phone/screens/Debts/parts';
import { Choice, DateBox, Field, FormFrame, InterestFieldsBlock, OptionSheet, PickBox, TextBox, Toggle, formStyles as fs } from '@/src/phone/screens/Debts/FormParts';
import ps from './PlannedDebt.module.css';

export type Logic = ReturnType<typeof useLogic>;
type Sheet = 'menu' | 'items' | 'transfer' | 'date' | 'cameIn' | 'partly' | 'not' | 'edit' | 'delete' | null;
export type Received = { amount: number; date: Date; accountId: string };

export function PlannedDebtScreen({ debtId }: { debtId: string }) {
  const v = useLogic(debtId);
  if (v.loading || v.error || !v.debt || !v.page) {
    return (
      <div className={styles.page}>
        <TopBar title="Planned debt" fallback="/debts" />
        <ScreenState loading={v.loading} error={v.error ?? (!v.loading ? 'This debt could not be found.' : null)} />
      </div>
    );
  }
  return <PlannedDebtView v={v} />;
}

/** The page from the logic (also on /dev/debts/phone with sample data). */
export function PlannedDebtView({ v, initialSheet = null, initialStep = null }: { v: Logic; initialSheet?: Sheet; initialStep?: 'cover' | 'unfunded' | null }) {
  const debt = v.debt!;
  const page = v.page!;
  const [sheet, setSheet] = useState<Sheet>(initialSheet);
  const [step, setStep] = useState<'cover' | 'unfunded' | null>(initialStep);
  const [received, setReceived] = useState<Received | null>(initialStep === 'cover' ? { amount: Math.round(v.amount * 0.6), date: v.expected ?? new Date(), accountId: v.walletId ?? '' } : null);
  const [details, setDetails] = useState(false);
  const { hero, paysFor } = page;

  if (step === 'cover' && received) {
    return <CoverStep v={v} received={received} onBack={() => (setStep(null), setSheet('partly'))} onDone={() => setStep(null)} />;
  }
  if (step === 'unfunded') return <UnfundedStep v={v} onBack={() => setStep(null)} />;

  const more = (
    <button
      type="button"
      className={styles.circle}
      aria-label="More"
      onClick={() => {
        setSheet('menu');
        void loadReceiptAssets().catch(() => undefined);
      }}
    >
      <MoreHorizontal size={20} />
    </button>
  );

  return (
    <div className={styles.page}>
      <TopBar title={debt.name} fallback="/debts" right={more} />

      <section className={styles.hero} aria-label="Planned">
        <DebtRing size={168} share={0} state="planned" label={`${hero.day} ${hero.dayWord}`}>
          <span className={styles.heroPercent}>{hero.day}</span>
          <span className={styles.heroCentre}>{hero.dayWord}</span>
        </DebtRing>
        <p className={styles.heroHeadline}>{hero.amount}</p>
        {hero.from && <p className={styles.heroSub}>{hero.from}</p>}
        {v.planned ? (
          <>
            <div className={styles.buttons}>
              <button type="button" className={styles.primary} onClick={() => setSheet('cameIn')}>
                It came in
              </button>
              <button type="button" className={styles.tonal} onClick={() => setSheet('partly')}>
                Partly
              </button>
            </div>
            <div className={ps.links}>
              <button type="button" className={ps.plainLink} onClick={() => setSheet('not')}>
                It did not happen
              </button>
              <button type="button" className={styles.link} onClick={() => setSheet('date')}>
                Change the date
              </button>
            </div>
          </>
        ) : (
          v.funded.length > 0 && (
            <div className={styles.buttons} data-one>
              <button type="button" className={styles.tonal} onClick={() => setStep('unfunded')}>
                Choose what happens to {v.funded.length === 1 ? 'its item' : `its ${v.funded.length} items`}
              </button>
            </div>
          )
        )}
      </section>

      <div className={styles.tiles}>
        {hero.tiles.map((t) => (
          <div key={t.label} className={styles.tile}>
            <span className={styles.tileLabel}>{t.label}</span>
            <span className={styles.tileValue}>{t.value}</span>
            <span className={styles.tileSub}>{t.sub}</span>
          </div>
        ))}
      </div>

      <section aria-label="When it comes in, it pays for">
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>When it comes in, it pays for</h2>
          {v.planned && (
            <span className={ps.headLinks}>
              <button type="button" className={styles.link} onClick={() => setSheet('transfer')}>
                Plan a transfer
              </button>
              {paysFor.notAssigned > 0 && (
                <button type="button" className={styles.link} onClick={() => setSheet('items')}>
                  Add items
                </button>
              )}
            </span>
          )}
        </div>
        <div className={ps.paysFor}>
          <div className={ps.assigned}>
            <span>{paysFor.line}</span>
            <span>{paysFor.percent}</span>
          </div>
          <div className={ps.bar} aria-hidden>
            {paysFor.segments.map((s) => (
              <span key={s.bucketId} data-tone={s.tone} style={{ width: `${s.share * 100}%` }} />
            ))}
          </div>
          {paysFor.groups.map((g) => (
            <div key={g.bucketId} className={ps.group}>
              <div className={ps.groupHead}>
                <span className={ps.dot} data-tone={g.tone} aria-hidden />
                <span>{g.name}</span>
                <span className={ps.amount}>{formatMoney(g.total)}</span>
              </div>
              {g.items.map((i) => {
                const item = v.planned ? v.funded.find((f) => `${f.bucketId}/${f.itemId}` === i.key) : undefined;
                return (
                  <div key={i.key} className={ps.item}>
                    <span>{i.label}</span>
                    <span className={ps.amountLight}>{formatMoney(i.amount)}</span>
                    {item && (
                      <button type="button" className={ps.remove} aria-label={`Remove ${item.name} from this loan`} disabled={v.busy} onClick={() => void v.removeItem(item)}>
                        <X size={16} aria-hidden />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {paysFor.notAssigned > 0 && (
            <div className={ps.groupHead} data-free>
              <span className={ps.dot} data-tone="none" aria-hidden />
              <span>Not assigned yet</span>
              <span className={ps.amount}>{formatMoney(paysFor.notAssigned)}</span>
            </div>
          )}
        </div>
      </section>

      {page.repayments.length > 0 && (
        <section aria-label="Planned repayments">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>Planned repayments</h2>
            {v.planned && (
              <button type="button" className={styles.link} onClick={() => setSheet('edit')}>
                Edit
              </button>
            )}
          </div>
          <div className={styles.band} style={{ marginTop: 'var(--space-md)' }}>
            {page.repayments.map((r) => (
              <div key={r.key} className={styles.row}>
                <span className={styles.rowText}>
                  <span className={styles.rowName}>{r.date}</span>
                  <span className={styles.rowLine}>{r.sub}</span>
                </span>
                <span className={styles.rowAmount}>{formatMoney(r.amount)}</span>
                <ChevronRight size={18} className={styles.chevron} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className={styles.details}>
        <button type="button" className={styles.detailsHead} aria-expanded={details} onClick={() => setDetails((x) => !x)}>
          <span>
            <strong>Details</strong>
            {!details && <span className={styles.label}>Lender, wallet, dates, notes</span>}
          </span>
          <ChevronDown size={20} style={{ transform: details ? 'rotate(180deg)' : undefined }} />
        </button>
        {details &&
          [
            { label: 'Lender', value: debt.lender || 'Not set' },
            { label: 'Arrives in', value: v.wallet ?? 'Not chosen' },
            { label: 'Expected', value: v.expected ? v.expected.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date' },
            { label: 'How sure', value: CONFIDENCE_LABEL[debt.confidence ?? 'likely'] },
            ...(debt.notes ? [{ label: 'Notes', value: debt.notes }] : []),
          ].map((d) => (
            <div key={d.label} className={styles.detailRow}>
              <span>{d.label}</span>
              <span>{d.value}</span>
            </div>
          ))}
      </section>

      {sheet === 'menu' && (
        <Modal sheet title={debt.name} onClose={() => setSheet(null)}>
          <div className={styles.menu}>
            {v.planned && <MenuRow icon={<Pencil size={18} />} tone="purple" title="Edit plan" sub="Amount, date, wallet, how sure, interest" onClick={() => setSheet('edit')} />}
            <MenuRow
              icon={<Download size={18} />}
              tone="blue"
              title="Export as PDF"
              sub="The plan and what it pays for"
              onClick={() => {
                setSheet(null);
                void v.exportPdf();
              }}
            />
            <MenuRow icon={<Trash2 size={18} />} tone="grey" title="Delete plan" sub="Removes the plan and its income line" onClick={() => setSheet('delete')} />
            <button type="button" className={styles.cancel} onClick={() => setSheet(null)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}

      {sheet === 'items' && (
        <ItemSelector
          presentation="sheet"
          title="Add items it pays for"
          description={`${formatMoney(paysFor.notAssigned)} of ${debt.name} is not assigned yet. Pick items from your baskets.`}
          items={v.selectable}
          amount={paysFor.notAssigned}
          dueFrom={v.expected}
          format={formatMoney}
          confirmLabel={(n, used) => (n === 0 ? 'Add items' : `Add ${n} ${n === 1 ? 'item' : 'items'}, ${formatMoney(used)}`)}
          onConfirm={async (ids) => {
            if (await v.addItems(ids)) setSheet(null);
          }}
          onCancel={() => setSheet(null)}
        />
      )}

      {sheet === 'transfer' && <TransferSheet v={v} onClose={() => setSheet(null)} />}
      {sheet === 'date' && <DateSheet v={v} onClose={() => setSheet(null)} />}

      {(sheet === 'cameIn' || sheet === 'partly') && (
        <ReceivedSheet
          v={v}
          partly={sheet === 'partly'}
          initial={received}
          onClose={() => setSheet(null)}
          onContinue={(r) => {
            setReceived(r);
            setSheet(null);
            setStep('cover');
          }}
        />
      )}

      {sheet === 'not' && (
        <ConfirmDialog
          title="Mark as did not happen?"
          message={`${debt.name} moves to Did not happen and stops counting in your forecast. Its history is kept.`}
          confirmLabel={v.busy ? 'Saving…' : 'Continue'}
          cancelLabel="Keep planned"
          tone="neutral"
          onCancel={() => setSheet(null)}
          onConfirm={async () => {
            if (await v.notHappened()) {
              setSheet(null);
              if (v.funded.length) setStep('unfunded');
            }
          }}
        />
      )}

      {sheet === 'edit' && <EditSheet v={v} onClose={() => setSheet(null)} />}

      {sheet === 'delete' && (
        <ConfirmDialog
          title={`Delete ${debt.name}?`}
          message="The plan and its income line are removed. The items it paid for stay in their baskets, unfunded."
          confirmLabel={v.busy ? 'Deleting…' : 'Delete plan'}
          cancelLabel="Keep it"
          tone="danger"
          onCancel={() => setSheet(null)}
          onConfirm={async () => {
            if (await v.deletePlan()) setSheet(null);
          }}
        />
      )}
    </div>
  );
}

/** D10 It came in, and step 1 of D11 It came in partly. */
/** Plan a transfer: part of the loan moves to another wallet (savings, say) when it comes in. */
export function TransferSheet({ v, onClose }: { v: Logic; onClose: () => void }) {
  const free = v.page!.paysFor.notAssigned;
  const others = v.wallets.filter((w) => w.id !== v.walletId);
  const [amount, setAmount] = useState(free > 0 ? String(Math.round(free)) : '');
  const [date, setDate] = useState(isoDay(v.expected ?? new Date()));
  const [toId, setToId] = useState(others.find((w) => /saving/i.test(w.name))?.id ?? '');
  const [walletSheet, setWalletSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const value = Number(amount) || 0;
  const toName = others.find((w) => w.id === toId)?.name ?? null;

  async function submit() {
    if (!(value > 0)) return setError('Enter the amount');
    if (!toId) return setError('Choose the wallet it moves to');
    setError(null);
    setSaveError(null);
    if (await v.addTransfer({ amount: value, toAccountId: toId, date: fromIso(date), name: `Move to ${toName ?? 'savings'}` }, setSaveError)) onClose();
  }

  return (
    <Modal sheet title="Plan a transfer" onClose={onClose}>
      <div className={fs.sheetBody}>
        <Field label="Amount" hint={free > 0 ? `${formatMoney(free)} of the loan is not assigned yet` : null} error={error === 'Enter the amount' ? error : undefined}>
          <TextBox label="Amount" value={amount} onChange={setAmount} numeric suffix={v.currency} placeholder="0" error={error === 'Enter the amount'} />
        </Field>
        <Field label="Moves to" error={error && error !== 'Enter the amount' ? error : undefined}>
          <PickBox value={toName} placeholder="Choose a wallet, such as savings" onClick={() => setWalletSheet(true)} />
        </Field>
        <Field label="Date">
          <DateBox label="Date" value={date} onChange={setDate} />
        </Field>
        <p className={fs.info}>
          {v.wallet
            ? `It moves from ${v.wallet} once the loan comes in, and shows in your budget as a planned transfer paid for by this loan.`
            : 'Choose the wallet the loan lands in first (Edit plan), so the transfer knows where it comes from.'}
        </p>
        {saveError && <p className={fs.saveError}>{saveError}</p>}
        <button type="button" className={fs.primary} disabled={v.busy || !v.walletId} onClick={() => void submit()}>
          {v.busy ? 'Saving…' : 'Plan transfer'}
        </button>
        {walletSheet && <OptionSheet title="Moves to" options={others.map((w) => ({ value: w.id, label: w.name }))} value={toId} onPick={setToId} onClose={() => setWalletSheet(false)} />}
      </div>
    </Modal>
  );
}

export function ReceivedSheet({ v, partly, initial, onClose, onContinue }: { v: Logic; partly: boolean; initial: Received | null; onClose: () => void; onContinue: (r: Received) => void }) {
  const [amount, setAmount] = useState(initial ? String(initial.amount) : partly ? '' : String(v.amount));
  const [date, setDate] = useState(isoDay(initial?.date ?? (v.expected && v.expected < new Date() ? v.expected : new Date())));
  const [accountId, setAccountId] = useState(initial?.accountId || v.walletId || v.wallets[0]?.id || '');
  const [walletSheet, setWalletSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const value = Number(amount) || 0;
  const walletName = v.wallets.find((w) => w.id === accountId)?.name ?? null;
  const baskets = v.page!.paysFor.groups.map((g) => g.name);

  async function submit() {
    if (!(value > 0)) return setError('Enter the amount');
    if (!accountId) return setError('Choose the wallet it came into');
    setError(null);
    setSaveError(null);
    const r = { amount: value, date: fromIso(date), accountId };
    // Partly with items to cover: choose what it covers first.
    if (partly && value < v.amount - 0.005 && v.funded.length) return onContinue(r);
    if (await v.cameIn(r, setSaveError)) onClose();
  }

  return (
    <Modal sheet title={partly ? 'It came in partly' : 'It came in'} onClose={onClose}>
      <div className={fs.sheetBody}>
        <Field label="Amount received" hint={partly ? `${formatMoney(v.amount)} was expected` : null} error={error === 'Enter the amount' ? error : undefined}>
          <TextBox label="Amount received" value={amount} onChange={setAmount} numeric suffix={v.currency} placeholder="0" autoFocus={partly} error={error === 'Enter the amount'} />
        </Field>
        <Field label="Date">
          <DateBox label="Date" value={date} onChange={setDate} />
        </Field>
        <Field label="Into" error={error && error !== 'Enter the amount' ? error : undefined}>
          <PickBox value={walletName} placeholder="Choose a wallet" onClick={() => setWalletSheet(true)} />
        </Field>
        <p className={fs.info}>{partly ? 'Next you choose which planned uses this covers. Nothing changes until you confirm.' : cameInLine({ amount: value, wallet: walletName, baskets }, formatMoney)}</p>
        {saveError && <p className={fs.saveError}>{saveError}</p>}
        <button type="button" className={fs.primary} disabled={v.busy} onClick={() => void submit()}>
          {v.busy ? 'Saving…' : partly ? 'Continue' : 'Confirm'}
        </button>
        {walletSheet && <OptionSheet title="Into" options={v.wallets.map((w) => ({ value: w.id, label: w.name }))} value={accountId} onPick={setAccountId} onClose={() => setWalletSheet(false)} />}
      </div>
    </Modal>
  );
}

/** The other income line choice, under "Pay from another income line". */
function useOtherLine(v: Logic) {
  const [lineId, setLineId] = useState<string | null>(v.otherLines[0]?.lineId ?? null);
  const [open, setOpen] = useState(false);
  const name = v.otherLines.find((l) => l.lineId === lineId)?.name ?? null;
  const sheet = open ? <OptionSheet title="Pay from" options={v.otherLines.map((l) => ({ value: l.lineId, label: l.name }))} value={lineId ?? ''} onPick={setLineId} onClose={() => setOpen(false)} /> : null;
  return { lineId, name, open: () => setOpen(true), sheet };
}

/** D11-2: what the money covers, in priority order, and what happens to the rest. */
export function CoverStep({ v, received, onBack, onDone }: { v: Logic; received: Received; onBack: () => void; onDone: () => void }) {
  // Ticked in priority order while what came in covers them.
  const [ticked, setTicked] = useState<Set<string>>(() => {
    const s = new Set<string>();
    let left = received.amount;
    for (const i of v.funded) {
      if (i.amount <= left + 0.005) {
        s.add(i.itemId);
        left -= i.amount;
      }
    }
    return s;
  });
  const [choice, setChoice] = useState<RestChoice>('postpone');
  const [saveError, setSaveError] = useState<string | null>(null);
  const other = useOtherLine(v);
  const c = coverView(v.funded, ticked, received.amount, formatMoney);
  const options = restChoices(c.restItems, v.expected ?? new Date(), other.name, false);

  return (
    <FormFrame
      back
      title="It came in partly"
      dirty={false}
      onClose={onBack}
      primary={{
        label: 'Confirm',
        busy: v.busy,
        onClick: async () => {
          if (choice === 'move' && !other.lineId) return setSaveError('Choose the income line that pays for them.');
          if (await v.cameInPartly(received, c.restItems as Funded[], choice, other.lineId, setSaveError)) onDone();
        },
      }}
      error={saveError}
    >
      <h2 className={fs.heading}>{c.title}</h2>
      <p className={fs.lead}>{c.sub}</p>
      <div className={ps.coverList}>
        {v.funded.map((i) => {
          const on = ticked.has(i.itemId);
          return (
            <button
              key={i.itemId}
              type="button"
              role="checkbox"
              aria-checked={on}
              className={ps.coverRow}
              onClick={() =>
                setTicked((t) => {
                  const n = new Set(t);
                  if (on) n.delete(i.itemId);
                  else n.add(i.itemId);
                  return n;
                })
              }
            >
              <span className={fs.check} aria-hidden>
                {on && <Check size={14} strokeWidth={3} />}
              </span>
              <span className={ps.coverName}>{coverLabel(i)}</span>
              <span className={ps.amount}>{formatMoney(i.amount)}</span>
            </button>
          );
        })}
      </div>
      {c.restItems.length > 0 && (
        <>
          <p className={ps.question}>{c.question}</p>
          {options.map((o) => (
            <Choice key={o.value} checked={choice === o.value} title={o.title} sub={o.value === 'move' && other.name ? `Choose ${other.name} or another line` : o.sub} onClick={() => (setChoice(o.value), o.value === 'move' && v.otherLines.length > 1 && other.open())} />
          ))}
        </>
      )}
      {other.sheet}
    </FormFrame>
  );
}

/** D12-2: the items that depended on it, and one choice for all of them. */
export function UnfundedStep({ v, onBack }: { v: Logic; onBack: () => void }) {
  const [choice, setChoice] = useState<RestChoice>('move');
  const [saveError, setSaveError] = useState<string | null>(null);
  const other = useOtherLine(v);
  const options = restChoices(v.funded, v.expected ?? new Date(), other.name, true);
  const order: RestChoice[] = ['move', 'postpone', 'retire'];
  return (
    <FormFrame
      back
      title="It did not happen"
      dirty={false}
      onClose={onBack}
      primary={{
        label: 'Done',
        busy: v.busy,
        onClick: () => {
          if (choice === 'move' && !other.lineId) return setSaveError('Choose the income line that pays for them.');
          void v.resolveAll(choice, other.lineId, setSaveError);
        },
      }}
      error={saveError}
    >
      <h2 className={fs.heading}>These depended on {v.debt!.name}</h2>
      <p className={fs.lead}>They are now unfunded. Nothing is dropped unless you choose it.</p>
      <div className={ps.coverList}>
        {v.funded.map((i) => (
          <div key={i.itemId} className={ps.coverRow}>
            <span className={ps.dot} data-tone="unfunded" aria-hidden />
            <span className={ps.coverName}>{coverLabel(i)}</span>
            <span className={ps.amount}>{formatMoney(i.amount)}</span>
          </div>
        ))}
      </div>
      <p className={ps.question}>{v.funded.length > 1 ? sameForAll(v.funded.length) : 'What happens to it?'}</p>
      {order.map((value) => {
        const o = options.find((x) => x.value === value)!;
        return <Choice key={value} checked={choice === value} title={o.title} sub={o.sub} onClick={() => (setChoice(value), value === 'move' && v.otherLines.length > 1 && other.open())} />;
      })}
      {other.sheet}
    </FormFrame>
  );
}

/** D09D: new expected date; what it pays for moves too (on). */
export function DateSheet({ v, onClose }: { v: Logic; onClose: () => void }) {
  const was = v.expected ?? new Date();
  const [date, setDate] = useState(isoDay(was));
  const [move, setMove] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const baskets = v.page!.paysFor.groups.map((g) => g.name);
  return (
    <Modal sheet title="Change the date" onClose={onClose}>
      <div className={fs.sheetBody}>
        <Field label="New expected date" hint={`Was ${was.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).replace('Sept', 'Sep')}`}>
          <DateBox label="New expected date" value={date} onChange={setDate} />
        </Field>
        {baskets.length > 0 && (
          <Toggle label="Move what it pays for too" sub={`${baskets.length === 1 ? `${baskets[0]} moves` : `${baskets.slice(0, -1).join(', ')} and ${baskets[baskets.length - 1]} move`} to the new date's month`} on={move} onChange={setMove} />
        )}
        {saveError && <p className={fs.saveError}>{saveError}</p>}
        <button
          type="button"
          className={fs.primary}
          disabled={v.busy || !date}
          onClick={async () => {
            if (await v.changeDate(fromIso(date), move, setSaveError)) onClose();
          }}
        >
          {v.busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Modal>
  );
}

const SURE: PlannedDebtConfidence[] = ['confirmed', 'likely', 'uncertain'];

/** D09M Edit plan: name, lender, amount, wallet, how sure, interest. */
export function EditSheet({ v, onClose }: { v: Logic; onClose: () => void }) {
  const debt = v.debt!;
  const [name, setName] = useState(debt.name);
  const [lender, setLender] = useState(debt.lender ?? '');
  const [amount, setAmount] = useState(String(debt.expectedAmount ?? ''));
  const [walletId, setWalletId] = useState(debt.expectedWalletId ?? '');
  const [sure, setSure] = useState<PlannedDebtConfidence>(debt.confidence ?? 'likely');
  const interest = useInterestFields();
  const [seeded, setSeeded] = useState(false);
  if (!seeded) {
    setSeeded(true);
    interest.seed(debt.interest);
  }
  const [walletSheet, setWalletSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  return (
    <Modal sheet title="Edit plan" onClose={onClose}>
      <div className={fs.sheetBody}>
        <Field label="Name it" error={error === 'name' ? 'Enter a name' : undefined}>
          <TextBox label="Name it" value={name} onChange={setName} error={error === 'name'} />
        </Field>
        <Field label="Who it is from">
          <TextBox label="Who it is from" value={lender} onChange={setLender} />
        </Field>
        <Field label="Expected amount" error={error === 'amount' ? 'Enter the amount' : undefined}>
          <TextBox label="Expected amount" value={amount} onChange={setAmount} numeric suffix={v.currency} error={error === 'amount'} />
        </Field>
        <Field label="It should arrive in">
          <PickBox value={v.wallets.find((w) => w.id === walletId)?.name ?? null} placeholder="Choose a wallet" onClick={() => setWalletSheet(true)} />
        </Field>
        <Field label="How sure">
          <div className={ps.sure}>
            {SURE.map((s) => (
              <button key={s} type="button" className={ps.sureChip} aria-pressed={sure === s} onClick={() => setSure(s)}>
                {CONFIDENCE_LABEL[s]}
              </button>
            ))}
          </div>
        </Field>
        <InterestFieldsBlock f={interest} line={null} planned />
        {saveError && <p className={fs.saveError}>{saveError}</p>}
        <button
          type="button"
          className={fs.primary}
          disabled={v.busy}
          onClick={async () => {
            if (!name.trim()) return setError('name');
            if (!(Number(amount) > 0)) return setError('amount');
            setError(null);
            const ok = await v.saveEdit(
              { name: name.trim(), lender: lender.trim(), expectedAmount: Number(amount), expectedWalletId: walletId || null, confidence: sure },
              interest.value(v.expected ?? new Date()),
              (m) => setSaveError(m || SAVE_ERROR)
            );
            if (ok) onClose();
          }}
        >
          {v.busy ? 'Saving…' : 'Save plan'}
        </button>
        {walletSheet && <OptionSheet title="It should arrive in" options={v.wallets.map((w) => ({ value: w.id, label: w.name }))} value={walletId} onPick={setWalletId} onClose={() => setWalletSheet(false)} />}
      </div>
    </Modal>
  );
}
