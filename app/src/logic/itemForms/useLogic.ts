'use client';

// B16 New item and B17 New basket (money planning brief, revision 4, 5.4).
// Paid for by offers the month's income lines and loans (3.3).

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import { useAccounts, useCategories, useCurrencyContext } from '@/src/shared/firestore/queries';
import { createBucket, createBucketLineItem } from '@/src/shared/firestore/aggregation';
import { basketDefaultKey } from '@/src/shared/budget/funding';
import { firstDue, fundedByLine, paidForLine, weeklyLine, whenText, type FundingChoice } from '@/src/viewmodels/itemForms';
import { monthOf } from '@/src/viewmodels/planning';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';

const num = (v: string) => Number(v.replace(/[^\d.]/g, '')) || 0;
const clean = (v: string) => v.replace(/[^\d.]/g, '');

function useSources(month: string) {
  const f = useFundingLines(month);
  const sources: FundingChoice[] = useMemo(() => f.lines.filter((l) => l.active).map((l) => ({ lineId: l.lineId, name: l.name, walletId: l.accountId, free: l.free, loan: l.lineId.startsWith('debt:') })), [f.lines]);
  return { f, sources };
}

export function useItemForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const month = monthOf(new Date());
  const { f, sources } = useSources(month);
  const { data: accounts } = useAccounts();
  const { data: categories } = useCategories('Expense');
  const { ctx } = useCurrencyContext();
  const baskets = useMemo(() => f.data.buckets.filter((b) => !b.archived && (b.type ?? 'Expense') === 'Expense'), [f.data.buckets]);

  const [basketId, setBasketIdRaw] = useState(params.get('basket') ?? '');
  const basket = baskets.find((b) => b.id === basketId) ?? null;
  const basketWallet = basket?.defaultPaidFrom?.startsWith('account:') ? basket.defaultPaidFrom.slice(8) : '';
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'payment' | 'allowance'>('payment');
  const [amount, setAmount] = useState('');
  const [repeats, setRepeats] = useState(true);
  const [day, setDay] = useState(String(new Date().getDate()));
  const [date, setDate] = useState('');
  const [walletId, setWalletId] = useState<string | null>(null);
  const [lineId, setLineId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);

  const paidFrom = walletId ?? basketWallet;
  const fundedBy = lineId ?? basketDefaultKey(basket) ?? '';
  const source = sources.find((s) => s.lineId === fundedBy) ?? null;
  const walletName = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'a wallet';
  const errors: string[] = [];
  if (!basket) errors.push('Pick the basket it goes in.');
  if (!name.trim()) errors.push('Give it a name.');
  if (!(num(amount) > 0)) errors.push('Enter the amount.');
  if (kind === 'payment' && !repeats && !date) errors.push('Pick the date.');

  async function save() {
    setTried(true);
    if (!uid || !basket || errors.length || saving) return;
    setSaving(true);
    const dueDate = kind === 'allowance' ? null : repeats ? firstDue(Math.min(31, Math.max(1, Number(day) || 1)), new Date()) : new Date(`${date}T12:00:00`);
    try {
      await createBucketLineItem(uid, basket.id, basket.kind ?? 'Variable', {
        name: name.trim(),
        description: '',
        amount: num(amount),
        priority: 'Medium',
        necessity: 'MustHave',
        categoryId,
        categoryType: 'Expense',
        accountId: paidFrom || null,
        dueDate,
        recurrence: kind === 'allowance' || repeats ? { frequency: 'Monthly', interval: 1 } : { frequency: 'Once', interval: 1 },
        itemKind: kind,
        activeFrom: dueDate ? monthOf(dueDate) : month,
        funding: fundedBy ? [{ lineId: fundedBy, amount: null }] : null,
      });
      showToast(`${name.trim()} added`);
      router.push(`/budget/basket/${encodeURIComponent(basket.id)}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not add the item');
      setSaving(false);
    }
  }

  return {
    baskets: baskets.map((b) => ({ id: b.id, name: b.name })),
    basketId,
    setBasketId: (id: string) => {
      setBasketIdRaw(id);
      setWalletId(null);
      setLineId(null);
    },
    name,
    setName,
    kind,
    setKind,
    amount,
    setAmount: (v: string) => setAmount(clean(v)),
    repeats,
    setRepeats,
    day,
    setDay: (v: string) => setDay(clean(v)),
    date,
    setDate,
    when: whenText(repeats, Number(day) || 1, date ? new Date(`${date}T12:00:00`) : null),
    wallets: accounts.filter((a) => !a.archived).map((a) => ({ id: a.id, name: a.name })),
    paidFrom,
    setWalletId,
    sources,
    fundedBy,
    setLineId,
    paidForHint: paidForLine(source, paidFrom || null, num(amount), kind === 'allowance' || repeats, walletName, formatMoney),
    categories: categories.filter((c) => !c.archived).map((c) => ({ id: c.id, name: c.name })),
    categoryId,
    setCategoryId,
    currency: ctx.display,
    errors: tried ? errors : [],
    saving,
    save,
    back: basket ? `/budget/basket/${encodeURIComponent(basket.id)}` : '/budget/expenses',
  };
}

export function useBasketForm() {
  const router = useRouter();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const month = monthOf(new Date());
  const { sources } = useSources(month);
  const { data: accounts } = useAccounts();
  const { ctx } = useCurrencyContext();
  const [name, setName] = useState('');
  const [walletId, setWalletId] = useState('');
  const [holds, setHolds] = useState<'allowance' | 'payments'>('allowance');
  const [amount, setAmount] = useState('');
  const [lineId, setLineId] = useState('');
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const walletName = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'a wallet';
  const errors: string[] = [];
  if (!name.trim()) errors.push('Give the basket a name.');
  if (!walletId) errors.push('Pick the wallet its items are paid from.');
  if (holds === 'allowance' && !(num(amount) > 0)) errors.push('Enter the amount each month.');

  async function save() {
    setTried(true);
    if (!uid || errors.length || saving) return;
    setSaving(true);
    try {
      const id = await createBucket(uid, {
        name: name.trim(),
        description: '',
        deadline: null,
        currency: accounts.find((a) => a.id === walletId)?.currency ?? ctx.base,
        kind: holds === 'allowance' ? 'Variable' : 'Fixed',
        type: 'Expense',
        startMonth: month,
        repeats: 'monthly',
        cadence: 'Monthly',
        defaultPaidFrom: `account:${walletId}`,
        defaultLineId: lineId || null,
      });
      if (holds === 'allowance') {
        await createBucketLineItem(uid, id, 'Variable', {
          name: name.trim(),
          description: '',
          amount: num(amount),
          priority: 'Medium',
          necessity: 'MustHave',
          categoryId: '',
          categoryType: 'Expense',
          accountId: walletId,
          dueDate: null,
          recurrence: { frequency: 'Monthly', interval: 1 },
          itemKind: 'allowance',
          activeFrom: month,
          funding: lineId ? [{ lineId, amount: null }] : null,
        });
        showToast(`${name.trim()} created`);
        router.push(`/budget/basket/${encodeURIComponent(id)}`);
      } else {
        showToast(`${name.trim()} created. Add its first payment.`);
        router.push(`/budget/item/new?basket=${encodeURIComponent(id)}`);
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not create the basket');
      setSaving(false);
    }
  }

  return {
    name,
    setName,
    wallets: accounts.filter((a) => !a.archived).map((a) => ({ id: a.id, name: a.name })),
    walletId,
    setWalletId,
    holds,
    setHolds,
    amount,
    setAmount: (v: string) => setAmount(clean(v)),
    weekly: holds === 'allowance' ? weeklyLine(num(amount), formatMoney) : null,
    sources: sources.map((s) => ({ ...s, line: fundedByLine(s, walletId || null, walletName, formatMoney) })),
    lineId,
    setLineId,
    currency: ctx.display,
    errors: tried ? errors : [],
    saving,
    save,
  };
}
