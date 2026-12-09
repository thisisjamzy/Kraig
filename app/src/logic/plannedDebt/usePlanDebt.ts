'use client';

// "Plan a debt" (brief "funding and planned debt", 3.2): a loan not
// received yet, planned as expected Debt financing income, with what it is
// for. The form's fields and save; the write is shared/firestore/plannedDebt.ts.

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { query, where } from 'firebase/firestore';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import { bucketsRef } from '@/src/shared/firestore/refs';
import { useAccounts, useCategories, useCurrencyContext } from '@/src/shared/firestore/queries';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { createBucket } from '@/src/shared/firestore/aggregation';
import { createPlannedDebt, type PlannedPurpose } from '@/src/shared/firestore/plannedDebt';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import type { FirestoreBucket, PlannedDebtConfidence } from '@/src/shared/firestore/types';
import { useInterestFields } from '@/src/logic/debtForm/interestFields';
import { interestPreview, planDebtErrors } from '@/src/viewmodels/debtFormWords';
import { formatMoney } from '@/src/widgets/Money/Money';
import { showToast } from '@/src/widgets/Toast/Toast';
import type { SelectableItem } from '@/src/viewmodels/itemSelector';

export type PurposeKind = PlannedPurpose['kind'];

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function usePlanDebt() {
  const router = useRouter();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const { ctx } = useCurrencyContext();
  const { data: accounts } = useAccounts();
  const { data: categories } = useCategories();
  const { data: buckets, loading } = useFirestoreCollection<FirestoreBucket>(useMemo(() => (uid ? query(bucketsRef(uid), where('archived', '==', false)) : null), [uid]));

  const nextMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
  const [name, setName] = useState('');
  const [lender, setLender] = useState('');
  const [notes, setNotes] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(isoDay(nextMonth));
  const [walletId, setWalletId] = useState('');
  const [confidence, setConfidence] = useState<PlannedDebtConfidence>('likely');
  const [incomeBucketId, setIncomeBucketId] = useState('');
  const [repayments, setRepayments] = useState<{ date: string; amount: string }[]>([]);
  // "What will this pay for?" (brief "income links", 7 Dec 2026, Part 5):
  // the items picker first; nothing is created unless chosen.
  const [purpose, setPurpose] = useState<PurposeKind>('link');
  const [tied, setTied] = useState<string[]>([]); // "bucketId/itemId"
  // Interest once it comes in (9 Dec 2026): it starts the day it arrives.
  const interest = useInterestFields();
  const month = date.slice(0, 7) || isoDay(nextMonth).slice(0, 7);
  const monthData = useMonthBudget(month);
  const pickable = useMemo(
    () =>
      monthData.budget.items
        .filter((i) => i.type !== 'Income' && !i.archived)
        .sort((a, b) => a.bucketName.localeCompare(b.bucketName) || a.name.localeCompare(b.name))
        .map((i) => ({ key: `${i.bucketId}/${i.itemId}`, bucketId: i.bucketId, itemId: i.itemId, bucketName: i.bucketName, name: i.name, amount: i.planned, due: i.due, linkedTo: i.funding.map((f) => f.lineId) })),
    [monthData.budget.items]
  );
  const lineNames = useMemo(() => new Map(monthData.budget.items.filter((i) => i.type === 'Income').map((i) => [i.itemId, i.name])), [monthData.budget.items]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const incomeBaskets = buckets.filter((b) => b.type === 'Income');
  const outflowBaskets = buckets.filter((b) => b.type !== 'Income' && !b.managed).sort((a, b) => a.name.localeCompare(b.name));
  const incomeCategories = categories.filter((c) => c.transactionType === 'Income');
  // A loan's own category when there is one, else the first income category.
  const category = incomeCategories.find((c) => /loan|debt|borrow|credit/i.test(c.name)) ?? incomeCategories[0] ?? null;
  const wallets = accounts.filter((a) => !a.archived && !a.frozen);
  const chosenIncomeBasket = incomeBucketId || incomeBaskets[0]?.id || '';
  const lineName = name.trim() || (lender.trim() ? `Loan from ${lender.trim()}` : '');

  const canSave = Number(amount) > 0 && Boolean(date) && Boolean(lineName) && Boolean(category) && true;

  // Plan a debt on a phone (D04P-4) links items or decides later; it never
  // creates a basket (review change 11, 8 Dec 2026).
  async function save(override?: PurposeKind) {
    if (!uid || saving || !canSave || !category) return;
    const chosen = override ?? purpose;
    setSaving(true);
    setError(null);
    try {
      // No income basket yet: make one for the line.
      const bucketId =
        chosenIncomeBasket ||
        (await createBucket(uid, { name: 'Income', description: '', deadline: null, currency: ctx.base, kind: 'Fixed', type: 'Income', startMonth: date.slice(0, 7), repeats: 'monthly', cadence: 'Monthly' }));
      const result = await createPlannedDebt(uid, {
        name: lineName,
        lender,
        notes,
        expectedAmount: Number(amount),
        expectedDate: new Date(`${date}T00:00:00`),
        walletId: walletId || null,
        confidence,
        currency: ctx.base,
        incomeBucketId: bucketId,
        categoryId: category.id,
        plannedRepayments: repayments.filter((r) => r.date && Number(r.amount) > 0).map((r) => ({ date: new Date(`${r.date}T00:00:00`), amount: Number(r.amount) })),
        purpose: chosen === 'link' ? { kind: 'link', items: pickable.filter((p) => tied.includes(p.key)).map((p) => ({ bucketId: p.bucketId, itemId: p.itemId })) } : { kind: chosen },
        interest: interest.value(new Date(`${date}T00:00:00`)),
      });
      showToast('Planned debt saved');
      // A new basket for it opens, ready for its items; otherwise the debt.
      router.replace(result.bucketId ? `/budget/basket/${result.bucketId}?month=${date.slice(0, 7)}` : `/debts/${result.debtId}`);
    } catch (caught) {
      setError(caught instanceof Error && caught.message && !/network|offline|unavailable/i.test(caught.message) ? caught.message : 'Could not save. Check your connection and try again.');
      setSaving(false);
    }
  }

  const expected = new Date(`${date}T00:00:00`);
  return {
    loading,
    interest,
    interestLine: interestPreview(Number(amount) || 0, interest.terms(expected), 'planned', formatMoney),
    errorsFor: (step: 1 | 2 | 3 | 4) => planDebtErrors(step, { name: lineName, amount, date, interestOn: interest.on, rate: interest.rate }),
    dirty: Boolean(name || lender || amount || notes || interest.filled || tied.length),
    /** The items for the selector (D04P-4). */
    selectable: pickable.map((p): SelectableItem => ({ id: p.key, bucketId: p.bucketId, bucketName: p.bucketName, name: p.name, dueDate: p.due, amount: p.amount })),
    setTied,
    name,
    setName,
    lender,
    setLender,
    notes,
    setNotes,
    amount,
    setAmount: (v: string) => setAmount(v.replace(/[^0-9.]/g, '')),
    date,
    setDate,
    walletId,
    setWalletId,
    wallets,
    confidence,
    setConfidence,
    incomeBaskets,
    incomeBucketId: chosenIncomeBasket,
    setIncomeBucketId,
    repayments,
    addRepayment: () => setRepayments((r) => [...r, { date: '', amount: '' }]),
    setRepayment: (i: number, patch: Partial<{ date: string; amount: string }>) => setRepayments((r) => r.map((x, j) => (j === i ? { ...x, ...patch, amount: (patch.amount ?? x.amount).replace(/[^0-9.]/g, '') } : x))),
    removeRepayment: (i: number) => setRepayments((r) => r.filter((_, j) => j !== i)),
    purpose,
    setPurpose,
    outflowBaskets,
    pickable,
    lineNames,
    month,
    tied,
    // What the loan still has unplanned after the ticked items (never below what is ticked).
    leftUnplanned: (Number(amount) || 0) - pickable.filter((p) => tied.includes(p.key)).reduce((sum, p) => sum + p.amount, 0),
    toggleTied: (id: string) => setTied((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id])),
    lineName,
    noCategory: !category && !loading,
    currency: ctx.base,
    canSave,
    saving,
    error,
    save,
  };
}
