'use client';

// Savings goals (money planning brief, revision 4, 4.3): one goal's page
// (B7 Plan, B7b History, with the view in the URL as ?view=history), Add
// money (B14), and New goal / Edit (B8).

import { planFor } from '@/src/shared/budget/itemLife';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getDoc, query, updateDoc, where } from 'firebase/firestore';
import { useBucketLineItemsByBucket } from '@/src/shared/hooks/useBucketLineItemsByBucket';
import { archiveBucket } from '@/src/shared/firestore/aggregation';
import { goalOffer, isOffered, type GoalOffer, type OfferItem } from '@/src/viewmodels/goalOffer';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useMoneyMonth } from '@/src/shared/hooks/useMoneyMonth';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { bucketRef, bucketsRef, debtsRef, savingsGoalRef, transfersRef } from '@/src/shared/firestore/refs';
import { useAccounts, useCurrencyContext } from '@/src/shared/firestore/queries';
import { addMoneyToGoal, archiveGoal, createGoal, saveGoal } from '@/src/shared/firestore/savingsGoals';
import type { FirestoreBucket, FirestoreDebt, FirestoreTransfer, GoalSource } from '@/src/shared/firestore/types';
import { addMoneyHint, addMoneyOptions, goalDetail, newGoalLine } from '@/src/viewmodels/goalDetail';
import { goalWalletError } from '@/src/viewmodels/goals';
import { isSavingsAccount } from '@/src/viewmodels/wallets';
import { monthOf } from '@/src/viewmodels/planning';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';

export type GoalView = 'plan' | 'history';

function useDebtNames(uid: string | undefined) {
  const { data } = useFirestoreCollection<FirestoreDebt>(useMemo(() => (uid ? query(debtsRef(uid), where('archivedAt', '==', null)) : null), [uid]));
  return data;
}

/** B7, B7b and B14: one goal. */
export function useGoal(goalId: string) {
  const router = useRouter();
  const params = useSearchParams();
  const month = monthOf(new Date());
  const view: GoalView = params.get('view') === 'history' ? 'history' : 'plan';
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const live = useMoneyMonth(month);
  const { data: accounts } = useAccounts();
  const debts = useDebtNames(uid);
  const moves = useFirestoreCollection<FirestoreTransfer>(useMemo(() => (uid ? query(transfersRef(uid), where('goalId', '==', goalId)) : null), [uid, goalId]));
  const goal = live.input.goals.find((g) => g.id === goalId) ?? null;

  const detail = useMemo(() => {
    if (!goal) return null;
    const names = new Map(debts.map((d) => [d.id, d.name]));
    return goalDetail({
      goal,
      moves: moves.data.map((t) => ({ id: t.id, amount: t.amount, date: t.date.toDate(), fromWalletId: t.fromAccountId, debtId: t.debtId ?? null })),
      incomeLines: live.input.incomeLines,
      today: new Date(),
      currency: live.currency,
      fmt: formatMoney,
      walletName: live.walletName,
      debtName: (id) => names.get(id) ?? 'a loan',
    });
  }, [goal, moves.data, debts, live.input.incomeLines, live.currency, live.walletName]);

  function setView(next: GoalView) {
    const q = new URLSearchParams(window.location.search);
    if (next === 'history') q.set('view', 'history');
    else q.delete('view');
    const s = q.toString();
    router.replace(`${window.location.pathname}${s ? `?${s}` : ''}`, { scroll: false });
  }

  // B14 Add money.
  const [adding, setAdding] = useState(false);
  const [amount, setAmount] = useState('');
  const [choice, setChoice] = useState<string | null>(null);
  const [loanId, setLoanId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const n = Number(amount) || 0;
  const options = useMemo(
    () =>
      goal
        ? addMoneyOptions({
            amount: n,
            goalWalletId: goal.walletId,
            wallets: accounts.map((a) => ({ ...a, id: a.id, name: a.name, type: a.type, balance: (a.currentBalance ?? 0) - (a.lockedAmount ?? 0) })),
            fmt: formatMoney,
            walletName: live.walletName,
          })
        : [],
    [goal, n, accounts, live.walletName]
  );
  const loans = useMemo(() => debts.filter((d) => d.status === 'active' && d.accountId && (d.direction ?? 'owe') === 'owe').map((d) => ({ id: d.id, name: d.name, walletId: d.accountId! })), [debts]);
  const picked = options.find((o) => o.key === choice) ?? options.find((o) => o.cheapest) ?? options[0] ?? null;

  function openAdd() {
    setAmount(detail && detail.stillThisMonth > 0 ? String(detail.stillThisMonth) : '');
    setChoice(null);
    setLoanId(null);
    setAdding(true);
  }

  async function add() {
    if (!uid || !goal || !picked || saving || !(n > 0)) return;
    const loan = picked.key === 'loan' ? loans.find((l) => l.id === loanId) : null;
    if (picked.key === 'loan' && !loan) {
      showToast('Pick the loan the money came from.');
      return;
    }
    const from = loan ? loan.walletId : picked.walletId;
    if (!from) return;
    setSaving(true);
    try {
      await addMoneyToGoal(uid, { goalId, goalName: goal.name, goalWalletId: goal.walletId, fromWalletId: from, amount: n, charges: loan ? 0 : (picked.fee ?? 0), month, debtId: loan?.id ?? null });
      showToast(`${formatMoney(n)} added to ${goal.name}`);
      setAdding(false);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not add the money');
    } finally {
      setSaving(false);
    }
  }

  async function archive() {
    if (!uid || !goal) return;
    await archiveGoal(uid, goalId);
    showToast(`${goal.name} archived`);
    router.push('/budget/savings');
  }

  return {
    detail,
    loading: live.loading || moves.loading,
    view,
    setView,
    archive,
    add: {
      open: adding,
      openAdd,
      close: () => setAdding(false),
      amount,
      setAmount: (v: string) => setAmount(v.replace(/[^\d.]/g, '')),
      hint: detail ? addMoneyHint(n, detail.stillThisMonth, detail.plan.planned, formatMoney) : null,
      options,
      picked: (picked?.key ?? null) as string | null,
      setChoice,
      loans,
      loanId,
      setLoanId,
      saving,
      submit: add,
      label: n > 0 ? `Add ${formatMoney(n)}` : 'Add money',
    },
  };
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** B8: New savings goal, or Edit when `goalId` is given. */
export function useGoalForm(goalId: string | null) {
  const router = useRouter();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const live = useMoneyMonth(monthOf(new Date()));
  const { data: accounts } = useAccounts();
  const { ctx } = useCurrencyContext();
  const [loading, setLoading] = useState(Boolean(goalId));
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [walletId, setWalletId] = useState('');
  const [alreadySaved, setAlreadySaved] = useState('');
  const [sources, setSources] = useState<GoalSource[]>([]);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!uid || !goalId) return;
    let on = true;
    void getDoc(savingsGoalRef(uid, goalId)).then((snap) => {
      if (!on) return;
      setLoading(false);
      const g = snap.data();
      if (!g) return;
      setName(g.name);
      setTarget(String(g.target));
      setTargetDate(isoDay(g.targetDate.toDate()));
      setWalletId(g.walletId);
      setAlreadySaved(g.alreadySaved ? String(g.alreadySaved) : '');
      setSources(g.sources ?? []);
    });
    return () => {
      on = false;
    };
  }, [uid, goalId]);

  const savingsWallets = accounts.filter((a) => isSavingsAccount(a)).map((a) => ({ id: a.id, name: a.name }));
  const lines = live.input.incomeLines.filter((l) => !l.archived).map((l) => ({ id: l.id, name: l.name }));
  const lineName = (id: string) => lines.find((l) => l.id === id)?.name ?? 'An income';
  const date = targetDate ? new Date(`${targetDate}T12:00:00`) : null;
  const wallet = accounts.find((a) => a.id === walletId) ?? null;
  const errors: string[] = [];
  if (!name.trim()) errors.push('Give the goal a name.');
  if (!(Number(target) > 0)) errors.push('Enter the target.');
  if (!date) errors.push('Pick the date to reach it by.');
  const walletError = walletId ? goalWalletError(wallet) : 'Pick the savings wallet it is kept in.';
  if (walletError) errors.push(walletError);

  const line = newGoalLine({ target: Number(target) || 0, targetDate: date, sources, lineName, today: new Date(), currency: wallet?.currency ?? ctx.display, alreadySaved: Number(alreadySaved) || 0, fmt: formatMoney });

  function addSource() {
    const unused = lines.find((l) => !sources.some((s) => s.incomeLineId === l.id));
    if (!unused) {
      showToast('Every income line is already a source.');
      return;
    }
    setSources((s) => [...s, { type: 'income', incomeLineId: unused.id, amount: 0, mode: 'fixed' }]);
  }
  function updateSource(i: number, patch: Partial<GoalSource>) {
    setSources((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  }
  function removeSource(i: number) {
    setSources((s) => s.filter((_, j) => j !== i));
  }

  async function save() {
    setTried(true);
    if (!uid || errors.length || saving || !date) return;
    setSaving(true);
    const fields = { name, target: Number(target), targetDate: date, walletId, alreadySaved: Number(alreadySaved) || 0, sources };
    try {
      if (goalId) {
        await saveGoal(uid, goalId, fields);
        showToast('Goal saved');
        router.push(`/budget/savings/${goalId}`);
      } else {
        const id = await createGoal(uid, fields);
        showToast(`${name.trim()} created`);
        router.push(`/budget/savings/${id}`);
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not save the goal');
      setSaving(false);
    }
  }

  return {
    editing: Boolean(goalId),
    loading,
    name,
    setName,
    target,
    setTarget: (v: string) => setTarget(v.replace(/[^\d.]/g, '')),
    targetDate,
    setTargetDate,
    walletId,
    setWalletId,
    alreadySaved,
    setAlreadySaved: (v: string) => setAlreadySaved(v.replace(/[^\d.]/g, '')),
    savingsWallets,
    walletName: wallet?.name ?? null,
    currency: wallet?.currency ?? ctx.display,
    lines,
    sources,
    addSource,
    updateSource,
    removeSource,
    line,
    errors: tried ? errors : [],
    saving,
    save,
  };
}

/** Savings baskets offered as goals (4.1): the list, Convert and Not now. */
export function useGoalOffers() {
  const router = useRouter();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const { data: buckets, loading } = useFirestoreCollection<FirestoreBucket>(useMemo(() => (uid ? query(bucketsRef(uid), where('type', '==', 'Savings')) : null), [uid]));
  const { itemsByBucket } = useBucketLineItemsByBucket(buckets);
  const { data: accounts } = useAccounts();
  const savingsIds = useMemo(() => new Set(accounts.filter((a) => isSavingsAccount(a)).map((a) => a.id)), [accounts]);
  const offers = useMemo(
    () =>
      buckets
        .map((b) => ({ ...b, type: b.type ?? '', deadline: b.deadline?.toDate() ?? null }))
        .filter(isOffered)
        .map((b) => goalOffer(b, (itemsByBucket[b.id] ?? []).map((i) => ({ id: i.id, name: i.name, amount: planFor(i, monthOf(new Date())).amount, funding: i.funding as OfferItem['funding'] })), (id) => savingsIds.has(id))),
    [buckets, itemsByBucket, savingsIds]
  );
  const [busy, setBusy] = useState<string | null>(null);

  async function convert(offer: GoalOffer, walletId: string, alreadySaved: number) {
    if (!uid || busy) return;
    const error = goalWalletError(accounts.find((a) => a.id === walletId));
    if (error) {
      showToast(error);
      return;
    }
    setBusy(offer.basketId);
    try {
      const id = await createGoal(uid, { name: offer.name, target: offer.target, targetDate: offer.targetDate, walletId, alreadySaved, sources: offer.sources, legacyBucketId: offer.basketId });
      // Its items stop being planned spending: the basket is archived (hidden, not deleted).
      await archiveBucket(uid, offer.basketId);
      showToast(`${offer.name} is now a goal`);
      router.push(`/budget/savings/${id}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not make the goal');
      setBusy(null);
    }
  }

  async function dismiss(offer: GoalOffer) {
    if (!uid) return;
    await updateDoc(bucketRef(uid, offer.basketId), { goalOfferDismissed: true });
    showToast(`${offer.name} stays a basket`);
  }

  return { offers, loading, busy, convert, dismiss, savingsWallets: accounts.filter((a) => isSavingsAccount(a)).map((a) => ({ id: a.id, name: a.name })) };
}
