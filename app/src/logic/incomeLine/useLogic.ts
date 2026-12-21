'use client';

// Income lines (money planning brief, revision 4, 3.2): one line's page
// (B11 to B13) and the New income / Edit form (B6). The page reads the
// month in the URL (?month=), the same money month every Budget page uses.

import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { limit, orderBy, query, where } from 'firebase/firestore';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useMoneyMonth } from '@/src/shared/hooks/useMoneyMonth';
import { useFirestoreCollection, useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { transactionRef, transactionsRef } from '@/src/shared/firestore/refs';
import { useAccounts, useCurrencyContext } from '@/src/shared/firestore/queries';
import { archiveIncomeLine, createIncomeLine, getIncomeLine, saveIncomeLine } from '@/src/shared/firestore/incomeLines';
import type { FirestoreTransaction, IncomeLineKind } from '@/src/shared/firestore/types';
import { expectedReturn, incomeFormErrors, incomeLineDetail, INCOME_KIND_LABEL } from '@/src/viewmodels/incomeLineDetail';
import type { IncomeLineView } from '@/src/viewmodels/incomeLines';
import { monthOf } from '@/src/viewmodels/planning';
import { formatMoney } from '@/src/widgets/Money/Money';
import { toDisplay } from '@/src/shared/firestore/currency';
import { showToast } from '@/src/widgets/Toast/Toast';

function useMonthParam() {
  const p = useSearchParams().get('month');
  return p && /^\d{4}-\d{2}$/.test(p) ? p : monthOf(new Date());
}

/** B11, B12, B13: one income line for the month. */
export function useIncomeLine(lineId: string) {
  const month = useMonthParam();
  const router = useRouter();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const live = useMoneyMonth(month);
  const line = live.input.incomeLines.find((l) => l.id === lineId) ?? null;

  // Every receipt on the line, any month (B12's history).
  const own = useFirestoreCollection<FirestoreTransaction>(useMemo(() => (uid ? query(transactionsRef(uid), where('incomeLineId', '==', lineId)) : null), [uid, lineId]));
  const linked = useFirestoreCollection<FirestoreTransaction>(useMemo(() => (uid ? query(transactionsRef(uid), where('bucketItem.itemId', '==', lineId)) : null), [uid, lineId]));
  // Payments that say they were paid from this income (Paid from income on Add or Edit transaction).
  const spentFrom = useFirestoreCollection<FirestoreTransaction>(useMemo(() => (uid ? query(transactionsRef(uid), where('fundingLineId', '==', lineId)) : null), [uid, lineId]));
  const expenseId = line?.linkedExpenseId ?? null;
  const expenseDoc = useFirestoreDoc<FirestoreTransaction>(useMemo(() => (uid && expenseId ? transactionRef(uid, expenseId) : null), [uid, expenseId]));

  const detail = useMemo(() => {
    const seen = new Map<string, FirestoreTransaction>();
    for (const t of [...own.data, ...linked.data]) if (t.type === 'Income' && t.incomeSubtype !== 'debt_financing') seen.set(t.id, t);
    const receipts = [...seen.values()].map((t) => ({ id: t.id, amount: t.amount, date: t.date.toDate(), walletId: t.accountId }));
    const e = expenseDoc.data;
    const expense = e ? { id: e.id, name: e.description || 'Investment', amount: e.amount, date: e.date.toDate(), walletId: e.accountId } : null;
    const spends = spentFrom.data
      .filter((t) => t.type !== 'Income' && !t.excluded)
      .map((t) => ({ id: t.id, name: t.description || 'Payment', amount: toDisplay(live.ctx, t.amount, live.accounts.find((a) => a.id === t.accountId)?.currency ?? live.ctx.base), date: t.date.toDate(), walletId: t.accountId, itemId: t.bucketItem?.itemId ?? null }));
    return incomeLineDetail({ input: live.input, month: live.month, fmt: formatMoney, walletName: live.walletName }, lineId, receipts, expense, spends);
  }, [own.data, linked.data, spentFrom.data, expenseDoc.data, live.input, live.month, live.walletName, live.ctx, live.accounts, lineId]);

  async function archive() {
    if (!uid || !line) return;
    if (line.legacy) {
      showToast('Edit and save this line once before archiving it.');
      return;
    }
    await archiveIncomeLine(uid, lineId);
    showToast(`${line.name} archived`);
    router.push(`/budget/income?month=${month}`);
  }

  return { month, detail, loading: live.loading || own.loading || linked.loading || spentFrom.loading, archive, withMonth: (href: string) => (href.startsWith('/budget') ? `${href}${href.includes('?') ? '&' : '?'}month=${month}` : href) };
}

export const INCOME_KINDS: { value: IncomeLineKind; label: string }[] = (['salary', 'investment_return', 'business', 'freelance', 'other'] as IncomeLineKind[]).map((k) => ({ value: k, label: INCOME_KIND_LABEL[k] }));

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** B6: New income, or Edit when `lineId` is given. */
export function useIncomeLineForm(lineId: string | null) {
  const router = useRouter();
  const month = useMonthParam();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const { data: accounts } = useAccounts();
  const { ctx } = useCurrencyContext();

  const [loaded, setLoaded] = useState<IncomeLineView | null>(null);
  const [loading, setLoading] = useState(Boolean(lineId));
  const [name, setName] = useState('');
  const [kind, setKind] = useState<IncomeLineKind>('salary');
  const [amount, setAmount] = useState('');
  const [once, setOnce] = useState(false);
  const [mode, setMode] = useState<'lump_sum' | 'trickle'>('lump_sum');
  const [trickleEvery, setTrickleEvery] = useState<'day' | 'week'>('day');
  const [trickleAmount, setTrickleAmount] = useState('');
  const [expectedOn, setExpectedOn] = useState('');
  const [walletId, setWalletId] = useState('');
  const [linksExpense, setLinksExpense] = useState(false);
  const [linkedExpenseId, setLinkedExpenseId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!uid || !lineId) return;
    let live = true;
    void getIncomeLine(uid, lineId).then((l) => {
      if (!live) return;
      setLoading(false);
      if (!l) return;
      setLoaded(l);
      setName(l.name);
      setKind(l.kind);
      setAmount(String(l.amount));
      setOnce((l.cadence ?? '').toLowerCase() === 'once');
      setMode(l.mode);
      setTrickleEvery(l.trickleEvery ?? 'day');
      setTrickleAmount(l.trickleAmount ? String(l.trickleAmount) : '');
      setExpectedOn(l.expectedOn ? isoDay(l.expectedOn) : '');
      setWalletId(l.walletId ?? '');
      setLinksExpense(Boolean(l.linkedExpenseId));
      setLinkedExpenseId(l.linkedExpenseId);
    });
    return () => {
      live = false;
    };
  }, [uid, lineId]);

  // Expenses recorded lately, for "Comes back from an expense".
  const recent = useFirestoreCollection<FirestoreTransaction>(useMemo(() => (uid && kind === 'investment_return' ? query(transactionsRef(uid), orderBy('date', 'desc'), limit(60)) : null), [uid, kind]));
  const expenses = useMemo(() => {
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    return recent.data
      .filter((t) => t.type === 'Expense')
      .map((t) => {
        const d = t.date.toDate();
        return { id: t.id, label: t.description || 'Expense', detail: `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })}, ${formatMoney(t.amount)} from ${names.get(t.accountId) ?? 'a wallet'}`, amount: t.amount };
      });
  }, [recent.data, accounts]);
  const invested = expenses.find((e) => e.id === linkedExpenseId)?.amount ?? 0;

  const wallet = accounts.find((a) => a.id === walletId) ?? null;
  const fields = {
    name,
    kind,
    mode,
    amount: Number(amount) || 0,
    trickleEvery: mode === 'trickle' ? trickleEvery : null,
    trickleAmount: mode === 'trickle' ? Number(trickleAmount) || 0 : null,
    cadence: once ? 'Once' : 'Monthly',
    expectedOn: expectedOn ? new Date(`${expectedOn}T12:00:00`) : null,
    walletId,
    currency: wallet?.currency ?? ctx.display,
    linkedExpenseId: kind === 'investment_return' && linksExpense ? linkedExpenseId : null,
  };
  const errors = incomeFormErrors({ ...fields, once });

  async function save() {
    setTried(true);
    if (!uid || errors.length || saving) return;
    setSaving(true);
    try {
      if (lineId) {
        await saveIncomeLine(uid, lineId, fields, loaded?.legacyBucketId);
        showToast('Income line saved');
        router.push(`/budget/income/${lineId}?month=${month}`);
      } else {
        const id = await createIncomeLine(uid, fields);
        showToast(`${fields.name.trim()} added`);
        router.push(`/budget/income/${id}?month=${month}`);
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not save the income line');
      setSaving(false);
    }
  }

  return {
    editing: Boolean(lineId),
    loading,
    name,
    setName,
    kind,
    setKind,
    amount,
    setAmount,
    once,
    setOnce,
    mode,
    setMode,
    trickleEvery,
    setTrickleEvery,
    trickleAmount,
    setTrickleAmount,
    expectedOn,
    setExpectedOn,
    walletId,
    setWalletId,
    wallets: accounts.map((a) => ({ id: a.id, name: a.name })),
    currency: wallet?.currency ?? ctx.display,
    linksExpense,
    setLinksExpense,
    linkedExpenseId,
    setLinkedExpenseId,
    expenses,
    recordExpenseHref: `/add-transaction?type=expense${walletId ? `&from=${walletId}` : ''}`,
    returnLine: kind === 'investment_return' && linksExpense ? expectedReturn(Number(amount) || 0, invested, formatMoney) : null,
    errors: tried ? errors : [],
    saving,
    save,
  };
}
