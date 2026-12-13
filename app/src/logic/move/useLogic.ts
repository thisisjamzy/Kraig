'use client';

// One month's move between two wallets (money planning brief, revision 4,
// 5.2 and 5.3): B2 Move money, B15 Record the move, B3 Paid another way.
// The month comes from ?month= (the Budget pages pass it), else this one.

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useMoneyMonth } from '@/src/shared/hooks/useMoneyMonth';
import { recordMove, resolveMove, saveLearnedRates, setPairWay, undoResolution } from '@/src/shared/firestore/moves';
import type { MoveResolutionHow } from '@/src/shared/firestore/types';
import { chargeHint, forecastCharge, learnedRates, learnQuestion, moveDetail, resolutionAmount, resolutionChoices } from '@/src/viewmodels/moveDetail';
import type { MoveWay } from '@/src/viewmodels/walletFees';
import { monthOf } from '@/src/viewmodels/planning';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const num = (v: string) => Number(v.replace(/[^\d.]/g, '')) || 0;

export function useMove(key: string) {
  const params = useSearchParams();
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month')! : monthOf(new Date());
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const live = useMoneyMonth(month);
  const byId = useMemo(() => new Map(live.accounts.map((a) => [a.id, a])), [live.accounts]);
  const ctx = useMemo(() => ({ input: live.input, month: live.month, fmt: formatMoney, walletName: live.walletName }), [live.input, live.month, live.walletName]);
  const detail = useMemo(
    () =>
      moveDetail(ctx, key, {
        wallet: (id) => live.input.wallets.find((w) => w.id === id),
        balance: (id) => {
          const a = byId.get(id);
          return a ? (a.currentBalance ?? 0) - (a.lockedAmount ?? 0) : null;
        },
        walletType: live.walletType,
      }),
    [ctx, key, live.input.wallets, byId, live.walletType]
  );
  const move = detail?.move ?? null;
  const fromW = move ? live.input.wallets.find((w) => w.id === move.fromWalletId) : null;
  const toW = move ? live.input.wallets.find((w) => w.id === move.toWalletId) : null;

  // The way: picked on B2, else the pair's chosen one.
  const [picked, setPicked] = useState<MoveWay | null>(null);
  const way = picked ?? detail?.chosen ?? 'direct';
  async function pickWay(w: MoveWay) {
    setPicked(w);
    if (!uid || !move) return;
    const cheapest = move.ways.find((x) => x.known)?.way ?? null;
    // Cheapest stays the default; anything else is kept for the pair.
    await setPairWay(uid, move.fromWalletId, move.toWalletId, w === cheapest ? 'cheapest' : w).catch(() => undefined);
  }

  // B15 Record the move.
  const [recording, setRecording] = useState(false);
  const [amount, setAmount] = useState('');
  const [recordWay, setRecordWay] = useState<MoveWay>('direct');
  const [date, setDate] = useState(isoDay(new Date()));
  const [charge, setCharge] = useState('');
  const [chargeTouched, setChargeTouched] = useState(false);
  const [forMonth, setForMonth] = useState(month);
  const [saving, setSaving] = useState(false);
  const amt = num(amount);
  const forecast = move ? forecastCharge(fromW, toW, amt, recordWay) : null;
  const dateMonth = date.slice(0, 7);

  function openRecord() {
    if (!move) return;
    const a = move.toGo > 0 ? move.toGo : move.total;
    setAmount(String(a));
    setRecordWay(way);
    setDate(isoDay(new Date()));
    const f = forecastCharge(fromW, toW, a, way);
    setCharge(f === null ? '' : String(f));
    setChargeTouched(false);
    setForMonth(month);
    setRecording(true);
  }
  function changeAmount(v: string) {
    setAmount(v.replace(/[^\d.]/g, ''));
    if (!chargeTouched) {
      const f = forecastCharge(fromW, toW, num(v), recordWay);
      setCharge(f === null ? '' : String(f));
    }
  }
  function changeWay(w: MoveWay) {
    setRecordWay(w);
    if (!chargeTouched) {
      const f = forecastCharge(fromW, toW, amt, w);
      setCharge(f === null ? '' : String(f));
    }
  }

  async function record() {
    if (!uid || !move || saving || !(amt > 0)) return;
    setSaving(true);
    const paid = num(charge);
    try {
      const names = move.shares.filter((s) => !s.savings).map((s) => s.name);
      await recordMove(uid, {
        fromWalletId: move.fromWalletId,
        toWalletId: move.toWalletId,
        amount: amt,
        charges: paid,
        date: new Date(`${date}T12:00:00`),
        month: dateMonth === month ? month : forMonth,
        note: names.length ? `For ${names.slice(0, 3).join(', ')}` : 'Money to move',
        savings: move.savingsOnly,
      });
      setRecording(false);
      const learned = learnedRates(fromW, toW, amt, paid, recordWay);
      const owner = learned ? (learned.kind === 'deposit' ? move.toWalletId : move.fromWalletId) : null;
      if (learned && owner) {
        showToast(learnQuestion(paid, live.walletName(owner), learned.kind, formatMoney), {
          duration: 12_000,
          action: { label: 'Use it', onClick: () => void saveLearnedRates(uid, owner, learned.rates).then(() => showToast('Rates saved')).catch(() => showToast('Could not save the rates')) },
        });
      } else showToast(`${formatMoney(amt)} moved to ${live.walletName(move.toWalletId)}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not record the move');
    } finally {
      setSaving(false);
    }
  }

  // B3 Paid another way.
  const [resolving, setResolving] = useState(false);
  const [how, setHow] = useState<MoveResolutionHow>('from_wallet');
  const [items, setItems] = useState<string[]>([]);
  const [resolveAmount, setResolveAmount] = useState('');
  const [via, setVia] = useState('');
  function openResolve() {
    if (!move) return;
    setHow('from_wallet');
    setItems([]);
    setResolveAmount(String(move.toGo));
    setVia('');
    setResolving(true);
  }
  function toggleItem(id: string) {
    if (!move) return;
    const next = items.includes(id) ? items.filter((x) => x !== id) : [...items, id];
    setItems(next);
    setResolveAmount(String(resolutionAmount(move, next)));
  }
  async function resolve() {
    const a = num(resolveAmount);
    if (!uid || !move || saving || !(a > 0)) return;
    if (how === 'other_wallet' && !via) {
      showToast('Choose the wallet the money came from.');
      return;
    }
    setSaving(true);
    try {
      const id = await resolveMove(uid, { fromWalletId: move.fromWalletId, toWalletId: move.toWalletId, month, how, amount: a, itemIds: items, viaWalletId: via || null });
      setResolving(false);
      showToast(`${formatMoney(a)} no longer needs moving`, { duration: 10_000, action: { label: 'Undo', onClick: () => void undoResolution(uid, id).catch(() => showToast('Could not undo that.')) } });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not save that');
    } finally {
      setSaving(false);
    }
  }

  const otherMonths = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const at = (k: number) => {
      const d = new Date(y, m - 1 + k, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };
    return [at(-1), month, at(1)];
  }, [month]);

  return {
    month,
    detail,
    loading: live.loading,
    way,
    pickWay,
    record: {
      open: recording,
      openRecord,
      close: () => setRecording(false),
      amount,
      setAmount: changeAmount,
      way: recordWay,
      setWay: changeWay,
      ways: detail?.ways ?? [],
      date,
      setDate,
      charge,
      setCharge: (v: string) => {
        setCharge(v.replace(/[^\d.]/g, ''));
        setChargeTouched(true);
      },
      hint: chargeHint(forecast, formatMoney),
      /** The date is in another month: which month it counts for. */
      askMonth: dateMonth !== month,
      forMonth,
      setForMonth,
      months: otherMonths,
      saving,
      submit: record,
    },
    resolve: {
      open: resolving,
      openResolve,
      close: () => setResolving(false),
      lead: detail?.lead ?? '',
      choices: move ? resolutionChoices(ctx, move, items) : [],
      how,
      setHow,
      shares: move?.shares.filter((s) => !s.savings).map((s) => ({ id: s.itemId, name: s.name, amount: s.amount })) ?? [],
      items,
      toggleItem,
      amount: resolveAmount,
      setAmount: (v: string) => setResolveAmount(v.replace(/[^\d.]/g, '')),
      via,
      setVia,
      wallets: live.accounts.filter((a) => !a.archived && a.id !== move?.fromWalletId && a.id !== move?.toWalletId).map((a) => ({ id: a.id, name: a.name })),
      currency: live.currency,
      saving,
      submit: resolve,
    },
  };
}
