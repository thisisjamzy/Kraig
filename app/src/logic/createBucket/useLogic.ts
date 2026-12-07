'use client';

// New basket and Edit basket (src/forms/BasketForm): one form, one logic.
//   Name; Type (Income, Expenses, Savings, Transfers); Kind (Expenses
//   only: Fixed or Variable); Starts | Repeats; Default paid from
//   (Expenses, Savings, Transfers); Savings only: Target amount | Target
//   date; More options: Description, Currency (the Settings currency to
//   start), Automation default for its items.
// The Impact card says what it creates ("Creates an expense basket for
// October, repeating every month. Add items next."). "Create basket"
// opens the new basket; "Create and add items" opens New basket item in
// the same peek, replacing the history entry. Editing: changing Type is
// only allowed while the basket has no items (they'd keep categories the
// new type doesn't allow).

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { query } from 'firebase/firestore';
import { useAccounts, useCurrencyContext, useExchangeRates } from '@/src/shared/firestore/queries';
import { createBucket, updateBucket } from '@/src/shared/firestore/aggregation';
import { useFirestoreCollection, useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { bucketLineItemsRef, bucketRef } from '@/src/shared/firestore/refs';
import { usePreferences } from '@/src/shared/firestore/preferences';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { currencyName } from '@/src/viewmodels/currencies';
import { isSavingsAccount } from '@/src/viewmodels/wallets';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import { useFormFinish, useFormPeek } from '@/src/shared/navigation/formPeekContext';
import { formPageHref, peekAwareParams } from '@/src/shared/navigation/formPeek';
import { useFormLink } from '@/src/shared/navigation/useFormLink';
import { addMonths, monthKeyOf, monthTitleOf } from '@/src/shared/budget/monthBudget';
import { useIncomeLines } from '@/src/logic/debtForm/planFields';
import { useFundingLines, NOT_DECIDED } from '@/src/shared/hooks/useFundingLines';
import { storedFundingIn } from '@/src/shared/budget/funding';
import { isItemActiveIn } from '@/src/shared/budget/itemLife';
import { setBasketDefaultLine } from '@/src/shared/firestore/funding';
export { NOT_DECIDED };
import { BASKET_CADENCES, CADENCE_LABEL, basketCadenceOf, parseRRule } from '@/src/shared/budget/cadence';
import type { BasketCadence, FirestoreBucket, FirestoreBucketLineItem } from '@/src/shared/firestore/types';

export const CADENCE_OPTIONS = BASKET_CADENCES.map((value) => ({ value, label: CADENCE_LABEL[value] }));
const CADENCE_PHRASE: Record<BasketCadence, string> = {
  Monthly: 'repeating every month',
  Weekly: 'repeating every week',
  Daily: 'repeating every day',
  Quarterly: 'repeating every quarter',
  Yearly: 'repeating every year',
  Custom: 'on its own schedule',
  Once: 'for that month only',
};

export type BasketType = 'Income' | 'Expense' | 'Savings' | 'Transfer';
export const BASKET_TYPES: BasketType[] = ['Income', 'Expense', 'Savings', 'Transfer'];
export const BASKET_TYPE_LABEL: Record<BasketType, string> = { Income: 'Income', Expense: 'Expenses', Savings: 'Savings', Transfer: 'Transfers' };
const TYPE_NOUN: Record<BasketType, string> = { Income: 'an income', Expense: 'an expense', Savings: 'a savings', Transfer: 'a transfer' };

const monthWord = (month: string) => monthTitleOf(month).split(' ')[0];

export function useLogic(basketId: string | null = null) {
  const router = useRouter();
  const finish = useFormFinish();
  const peek = useFormPeek();
  const formLink = useFormLink();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const { ctx, loading: ctxLoading } = useCurrencyContext();
  const { prefs } = usePreferences();
  const { data: exchangeRates } = useExchangeRates();
  const { data: accounts } = useAccounts();
  const incomeLines = useIncomeLines();
  const currencyOptions = (exchangeRates.length > 0 ? exchangeRates.map((rate) => rate.id) : [ctx.base]).map((code) => ({ code, name: currencyName(code) }));

  // Editing: the basket and whether it has items yet.
  const { data: existing, loading: basketLoading } = useFirestoreDoc<FirestoreBucket>(useMemo(() => (uid && basketId ? bucketRef(uid, basketId) : null), [uid, basketId]));
  const { data: items } = useFirestoreCollection<FirestoreBucketLineItem>(
    useMemo(() => (uid && basketId ? query(bucketLineItemsRef(uid, basketId)) : null), [uid, basketId])
  );
  const hasItems = items.length > 0;

  const thisMonth = monthKeyOf(new Date());
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // ?type= (from a type tab's "New basket") starts the form on that type.
  const [type, setTypeState] = useState<BasketType>(() => {
    if (typeof window === 'undefined') return 'Expense';
    const wanted = peekAwareParams(window.location.search).get('type');
    return wanted === 'Income' || wanted === 'Savings' || wanted === 'Transfer' ? wanted : 'Expense';
  });
  const [kind, setKind] = useState<'Fixed' | 'Variable'>('Fixed');
  const [startMonth, setStartMonth] = useState(thisMonth);
  // When its items apply; items inherit it unless they set their own.
  const [cadence, setCadence] = useState<BasketCadence>('Monthly');
  const [cadenceRule, setCadenceRule] = useState('');
  const repeats: 'monthly' | 'once' = cadence === 'Once' ? 'once' : 'monthly';
  const [paidFrom, setPaidFrom] = useState('');
  // New items paid from (brief "income links", 7 Dec 2026): the income line
  // new items start linked to ('' = Not linked). Never changes items already linked.
  const [fundingLineId, setFundingLineId] = useState('');
  const [seededLineId, setSeededLineId] = useState('');
  // After saving a changed default: "Link the N items not linked yet too?"
  const [applyAsk, setApplyAsk] = useState<{ id: string; count: number; run: (apply: boolean) => Promise<void> } | null>(null);
  const funding = useFundingLines(startMonth);
  const [targetAmount, setTargetAmount] = useState('');
  const [deadline, setDeadline] = useState('');
  const [currency, setCurrency] = useState('');
  const [automation, setAutomation] = useState<'off' | 'remind' | 'prepare' | ''>('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [seeded, setSeeded] = useState<string | null>(null);
  if (existing && basketId && seeded !== basketId) {
    setSeeded(basketId);
    setName(existing.name);
    setDescription(existing.description ?? '');
    setTypeState(existing.type ?? 'Expense');
    setKind(existing.kind ?? 'Variable');
    setStartMonth(existing.startMonth ?? thisMonth);
    setCadence(basketCadenceOf(existing));
    setCadenceRule(existing.cadenceRule ?? '');
    setPaidFrom(existing.defaultPaidFrom ?? '');
    const startLine = existing.defaultLineId ?? existing.fundingLineId ?? '';
    setFundingLineId(startLine);
    setSeededLineId(startLine);
    setTargetAmount(existing.targetAmount ? String(existing.targetAmount) : '');
    setDeadline(existing.deadline ? existing.deadline.toDate().toISOString().slice(0, 10) : '');
    setCurrency(existing.currency ?? '');
    setAutomation(existing.automationDefault ?? '');
  }

  const editing = Boolean(basketId);
  const typeLocked = editing && hasItems;
  function setType(next: BasketType) {
    if (typeLocked) return;
    setTypeState(next);
    if (next !== 'Savings') setTargetAmount('');
  }


  const months = useMemo(() => Array.from({ length: 13 }, (_, i) => addMonths(thisMonth, i - 1)), [thisMonth]);
  const monthOptions = months.map((m) => ({ value: m, label: monthTitleOf(m) }));

  const live = accounts.filter((a) => !a.archived);
  const paidFromGroups = [
    { label: 'Accounts', options: live.filter((a) => !isSavingsAccount(a)).map((a) => ({ value: `account:${a.id}`, label: a.name })) },
    { label: 'Savings', options: [{ value: 'savings', label: 'Savings' }, ...live.filter(isSavingsAccount).map((a) => ({ value: `account:${a.id}`, label: a.name }))] },
    { label: 'Income', options: [{ value: 'any_income', label: 'Any income' }, ...incomeLines.map((l) => ({ value: `income:${l.itemId}`, label: `When ${l.name} arrives` }))] },
  ];
  const showPaidFrom = type !== 'Income';
  const showKind = type === 'Expense';

  const effectiveKind: 'Fixed' | 'Variable' = type === 'Expense' ? kind : repeats === 'monthly' ? 'Fixed' : 'Variable';
  const impact = name.trim()
    ? `${editing ? 'Saves' : 'Creates'} ${TYPE_NOUN[type]} basket for ${monthWord(startMonth)}, ${CADENCE_PHRASE[cadence]}.${editing ? '' : ' Add items next.'}`
    : `Name the basket to see what ${editing ? 'changes' : 'it creates'}.`;
  const ruleValid = cadence !== 'Custom' || parseRRule(cadenceRule) !== null;
  const canSave = name.trim().length > 0 && ruleValid && (type !== 'Savings' || !targetAmount || Number(targetAmount) > 0);

  /** Saves; `addItems` then opens New basket item in its place. */
  async function save(addItems = false) {
    if (!uid || saving || !canSave) return;
    setSaving(true);
    setSaveError(null);
    const input = {
      name: name.trim(),
      description: description.trim(),
      deadline: type === 'Savings' && deadline ? new Date(`${deadline}T00:00:00`) : null,
      currency: currency || ctx.base,
      kind: effectiveKind,
      type,
      startMonth,
      repeats,
      cadence,
      cadenceRule: cadence === 'Custom' ? cadenceRule.trim() : null,
      defaultPaidFrom: showPaidFrom ? paidFrom || null : null,
      // Income baskets are never linked. The default is written by
      // setBasketDefaultLine when editing (it handles items already there).
      ...(basketId ? {} : { defaultLineId: type === 'Income' ? null : fundingLineId || null }),
      automationDefault: automation || null,
      targetAmount: type === 'Savings' && Number(targetAmount) > 0 ? Number(targetAmount) : null,
    };
    try {
      const id = basketId ?? (await createBucket(uid, input));
      if (basketId) await updateBucket(uid, basketId, input);
      if (basketId && existing && type !== 'Income' && (fundingLineId !== seededLineId || existing.fundingLineId)) {
        // Items inheriting the 2 Dec 2026 basket link keep it as their own;
        // items not linked at all may take the new default, if the user says so.
        const items = funding.data.itemsByBucket[basketId] ?? [];
        const month = thisMonth;
        const inheriting = existing.fundingLineId
          ? items.filter((i) => !Array.isArray(i.funding) && !i.fundingLineId && !(i.automation?.trigger === 'income' && i.automation.incomeItemId)).map((i) => ({ itemId: i.id, legacyLineId: existing.fundingLineId! }))
          : [];
        const unlinked = items.filter((i) => !inheriting.some((x) => x.itemId === i.id) && storedFundingIn(i, month, { ...existing, fundingLineId: null }).length === 0 && isItemActiveIn(i, month));
        const run = async (apply: boolean) => {
          await setBasketDefaultLine(uid, basketId, fundingLineId || null, {
            inheriting,
            applyTo: apply ? unlinked.map((i) => ({ itemId: i.id, recurring: Boolean(i.recurrence && i.recurrence.frequency !== 'Once') || Boolean(existing.cadence && existing.cadence !== 'Once') })) : [],
            month,
          });
        };
        if (fundingLineId && fundingLineId !== seededLineId && unlinked.length) {
          setApplyAsk({ id, count: unlinked.length, run });
          setSaving(false);
          return;
        }
        await run(false);
      }
      if (addItems) {
        // Same peek (or page), replacing this form's history entry.
        router.replace(peek ? formLink('basket-item', { basket: id }) : formPageHref('basket-item', { basket: id }), { scroll: false });
        return;
      }
      finish(`/budget/basket/${id}`);
      if (peek && !basketId) router.push(`/budget/basket/${id}`);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : editing ? 'Could not save this basket.' : 'Could not create this basket.');
      setSaving(false);
    }
  }

  // Back to the page the user came from (skipping forms); '/baskets' only
  // when there's no history (src/shared/navigation/useGoBack.ts).
  const navigateBack = useGoBack();
  function goBack() {
    navigateBack(basketId ? `/budget/basket/${basketId}` : '/baskets');
  }

  return {
    editing,
    managed: Boolean(existing?.managed),
    context: `Money · ${monthTitleOf(startMonth)}`,
    name,
    setName,
    description,
    setDescription,
    type,
    setType,
    typeLocked,
    showKind,
    kind,
    setKind,
    startMonth,
    setStartMonth,
    monthOptions,
    cadence,
    setCadence,
    cadenceRule,
    setCadenceRule,
    ruleValid,
    showPaidFrom,
    applyAsk,
    answerApply: async (apply: boolean) => {
      const ask = applyAsk;
      setApplyAsk(null);
      if (!ask) return;
      setSaving(true);
      try {
        await ask.run(apply);
        finish(`/budget/basket/${ask.id}`);
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : 'Could not save this basket.');
        setSaving(false);
      }
    },
    fundingLineId,
    setFundingLineId,
    fundingGroups: funding.groups,
    paidFrom,
    setPaidFrom,
    paidFromGroups,
    targetAmount,
    setTargetAmount,
    deadline,
    setDeadline,
    currency: currency || ctx.base,
    setCurrency,
    currencyOptions,
    automation: automation || prefs.automationDefault,
    setAutomation,
    impact,
    canSave,
    saving,
    saveError,
    save,
    goBack,
    loading: ctxLoading || (editing && basketLoading),
  };
}
