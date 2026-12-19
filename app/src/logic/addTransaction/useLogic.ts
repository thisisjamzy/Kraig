'use client';

import { withTransactionTime } from '@/src/viewmodels/transactionTime';
import { useTimeZone } from '@/src/shared/hooks/useAccountability';
import { markTemplateUsed } from '@/src/shared/firestore/templateWrites';
import { recentFirst } from '@/src/viewmodels/templates';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { orderBy, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { getFirebaseAuth } from '@/src/shared/config/firebaseClient';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { useFirestoreCollection, useFirestoreDoc } from '@/src/shared/firestore/hooks';
import { categoryRef, bucketsRef, savingsGoalsRef, transactionRef, transactionTemplateRef, transactionTemplatesRef, transferRef, unjustifiedWalletRef } from '@/src/shared/firestore/refs';
import { useAccounts, useCategories, useCurrencyContext } from '@/src/shared/firestore/queries';
import { itemCurrencyOf, toDisplay } from '@/src/shared/firestore/currency';
import { useMonthUnaccounted } from '@/src/shared/hooks/useMonthUnaccounted';
import { useUnaccountedWallet, isUnaccountedWallet } from '@/src/shared/hooks/useUnaccountedWallet';
import { createBucket, createBucketLineItem, createDebt, createTransferWithAggregation, recordBucketLineItemPayment } from '@/src/shared/firestore/aggregation';
import { inferIncomeSubtype, type IncomeSubtype } from '@/src/shared/budget/flow';
import { recordHistoricEntry } from '@/src/shared/firestore/unaccountedBalance';
import { useBucketLineItemsByBucket } from '@/src/shared/hooks/useBucketLineItemsByBucket';
import { useMonthBudget } from '@/src/shared/hooks/useMonthBudget';
import { useMoneyMonth } from '@/src/shared/hooks/useMoneyMonth';
import { incomeLineView } from '@/src/shared/firestore/incomeLines';
import { expectedIn } from '@/src/viewmodels/incomeLines';
import {
  GOAL_CHOICE,
  basketPickerGroups,
  emptyBaskets,
  emptyPickerNote,
  goalPicks,
  incomePicks,
  lineNotPlannedNote,
  linesNotPlannedNote,
  moveNote,
  newChoiceFor,
  newItemSchedule,
  pickerSourceFor,
  scopeOptions,
  type NewItemScope,
} from '@/src/shared/budget/pickerSource';
import { usePaidFromIncome } from './usePaidFromIncome';
import { basketItemFormFields, recordHint } from '@/src/shared/budget/itemKinds';
import { itemMonthKey, itemOccurrence } from '@/src/shared/budget/monthBudget';
import { basketNotPlannedNote, categoryNotPlannedNote, notPlannedNote, plannedGroups } from '@/src/shared/budget/pickerGroups';
import { isRetiredBy } from '@/src/shared/budget/itemLife';
import { markPlannedDebtReceived } from '@/src/shared/firestore/plannedDebt';
import { TRANSFER_CATEGORIES } from '@/src/viewmodels/categories';
import { isSavingsAccount } from '@/src/viewmodels/wallets';
import { feeFor, hasFeesFor } from '@/src/viewmodels/walletFees';
import type { FeeKind, FirestoreCategory, FirestoreAccount, BudgetLineType, FirestoreBucket, FirestoreGoal, FirestoreTransactionTemplate, FirestoreTransaction, FirestoreTransfer } from '@/src/shared/firestore/types';
import { useGoBack } from '@/src/shared/navigation/useGoBack';
import { useFormFinish } from '@/src/shared/navigation/formPeekContext';
import { peekAwareParams } from '@/src/shared/navigation/formPeek';
import { usePreferences } from '@/src/shared/firestore/preferences';

export type TransactionType = 'expense' | 'income' | 'transfer' | 'savings';
export type Step = 'type' | 'category' | 'details' | 'review';
// Savings-only sub-choice — "moved" behaves like a Transfer (kind hardcoded
// to 'Wallet to savings'), "frozen" behaves like today's plain Savings
// entry plus isFrozenSavings: true. Shown inline at the top of the
// 'category' step rather than as its own STEP_ORDER entry.
export type SavingsMode = 'moved' | 'frozen';

const STEP_ORDER: Step[] = ['type', 'category', 'details', 'review'];

// TransactionType (this screen's lowercase keys) -> categories collection's
// transactionType (Title-Case, see PRD-FIREBASE.md section 5). Transfer has
// no entry: it isn't a categorized type, it uses TRANSFER_CATEGORIES (a
// Transfers.kind value) as its "category" step instead.
const CATEGORY_TYPE: Partial<Record<TransactionType, 'Expense' | 'Income' | 'Savings'>> = {
  expense: 'Expense',
  income: 'Income',
  savings: 'Savings',
};

// The inverse of CATEGORY_TYPE — a deep-linked category's own
// transactionType (PRD-BUDGET-TRANSACTIONS.md section 3.4) tells this
// screen which TransactionType tab it belongs under.
const TRANSACTION_TYPE_FOR_CATEGORY: Record<'Expense' | 'Income' | 'Savings', TransactionType> = {
  Expense: 'expense',
  Income: 'income',
  Savings: 'savings',
};

export const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'clear'] as const;

export function formatDisplayDate(iso: string) {
  const parsed = new Date(`${iso}T00:00:00`);
  const day = String(parsed.getDate()).padStart(2, '0');
  const month = parsed.toLocaleString('en-US', { month: 'short' });
  return `${day} - ${month} - ${parsed.getFullYear()}`;
}

export function formatMoney(amountString: string) {
  return Number(amountString || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/** The basket item a link writes: an income line's old item, else the item. */
function linkOf(entry: { goalId: string; itemId: string; incomeLine: boolean; legacyBucketId: string | null }): { bucketId: string; itemId: string } | null {
  if (!entry.incomeLine) return { bucketId: entry.goalId, itemId: entry.itemId };
  return entry.legacyBucketId ? { bucketId: entry.legacyBucketId, itemId: entry.itemId } : null;
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

// The Budget screen's "record a retrospective transaction" button
// (src/logic/budget/useLogic.ts) deep-links here with the month it was
// looking at (?month=0-11&year=YYYY) so a transaction you forgot to log
// back then lands in the right month by default, rather than today's date.
// Read directly off window.location.search (not useSearchParams()) so this
// screen never needs a Suspense boundary — it's 'use client'-only anyway,
// nothing here is ever server-rendered.
function retroTargetFromSearch(): { year: number; month: number } | null {
  if (typeof window === 'undefined') return null;
  const params = peekAwareParams(window.location.search);
  const monthParam = params.get('month');
  const yearParam = params.get('year');
  if (monthParam === null || yearParam === null) return null;
  const month = Number(monthParam);
  const year = Number(yearParam);
  if (!Number.isInteger(month) || month < 0 || month > 11 || !Number.isInteger(year)) return null;
  return { year, month };
}

// PRD-BUDGET-TRANSACTIONS.md section 3.4 — a category row on the Budget
// screen (or its month transaction panel) deep-links here with
// ?categoryId=... so this flow can open straight on the 'details' step
// with that category (and its type) already selected.
// ?type=income|expense|transfer|savings opens on that type (Home's
// "Transfer" and "Record income").
function typeFromSearch(): TransactionType {
  if (typeof window === 'undefined') return 'expense';
  const t = peekAwareParams(window.location.search).get('type');
  return t === 'income' || t === 'transfer' || t === 'savings' ? t : 'expense';
}

function categoryIdFromSearch(): string {
  if (typeof window === 'undefined') return '';
  return peekAwareParams(window.location.search).get('categoryId') ?? '';
}

// src/screens/TransactionTemplates's own "apply" action deep-links here with
// ?templateId=... — same shape as categoryIdFromSearch above, jumping
// straight to the 'details' step with every one of the template's fields
// already applied (see the prefill effect below) rather than making the
// person re-pick a type/category they already chose once when they saved
// the template.
function templateIdFromSearch(): string {
  if (typeof window === 'undefined') return '';
  return peekAwareParams(window.location.search).get('templateId') ?? '';
}

// The bucket item month sheet's "Record payment" (src/screens/
// BucketItemMonth) deep-links here with ?bucketItem=bucketId:itemId:yyyy-MM
// — that exact occurrence gets pre-linked once items load.
// "Mark as paid" also passes the amount still due (&amount=), suggested in
// the Amount field and editable. Nothing else ever fills the amount in.
function amountFromSearch(): string {
  if (typeof window === 'undefined') return '';
  const raw = peekAwareParams(window.location.search).get('amount');
  return raw && Number(raw) > 0 ? String(Number(raw)) : '';
}

// A basket page's "Add expense to this basket" (?basket=): the basket is
// chosen, the item and the amount are left to the user.
function basketFromSearch(): string {
  if (typeof window === 'undefined') return '';
  return peekAwareParams(window.location.search).get('basket') ?? '';
}

function bucketItemFromSearch(): { bucketId: string; itemId: string; month: string } | null {
  if (typeof window === 'undefined') return null;
  const raw = peekAwareParams(window.location.search).get('bucketItem');
  const [bucketId, itemId, month] = raw?.split(':') ?? [];
  if (!bucketId || !itemId || !/^\d{4}-\d{2}$/.test(month ?? '')) return null;
  return { bucketId, itemId, month };
}

// A plan's "Record transfer" or "It came in" (brief "funding and planned
// debt"): ?from=&to= wallets, &fee=, &date=yyyy-MM-dd, &note=, the funding
// line the transfer serves (&fundingLine=) and the planned debt the income
// is (&debt=). Prefilled only: the user still checks and records it.
// Money planning (3.2): an income line's "Mark received" or "Add sale"
// passes &incomeLine= (the line it is received on) and &forMonth=yyyy-MM.
function planPrefillFromSearch(): { from: string | null; to: string | null; fee: string | null; date: string | null; note: string | null; fundingLine: string | null; debt: string | null; incomeLine: string | null; forMonth: string | null } {
  const none = { from: null, to: null, fee: null, date: null, note: null, fundingLine: null, debt: null, incomeLine: null, forMonth: null };
  if (typeof window === 'undefined') return none;
  const p = peekAwareParams(window.location.search);
  const date = p.get('date');
  const fee = p.get('fee');
  return {
    from: p.get('from'),
    to: p.get('to'),
    fee: fee && Number(fee) >= 0 ? String(Number(fee)) : null,
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    note: p.get('note'),
    fundingLine: p.get('fundingLine'),
    debt: p.get('debt'),
    incomeLine: p.get('incomeLine'),
    forMonth: /^\d{4}-\d{2}$/.test(p.get('forMonth') ?? '') ? p.get('forMonth') : null,
  };
}

// A transaction's or transfer's "Duplicate" (?duplicate=id or
// ?duplicateTransfer=id): every field is copied in, the date set to today,
// and the form opens on its details so the copy is checked before saving.
function duplicateFromSearch(): { id: string; transfer: boolean } | null {
  if (typeof window === 'undefined') return null;
  const params = peekAwareParams(window.location.search);
  const tx = params.get('duplicate');
  if (tx) return { id: tx, transfer: false };
  const tr = params.get('duplicateTransfer');
  return tr ? { id: tr, transfer: true } : null;
}

export function useLogic() {
  const finish = useFormFinish();
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const [retroTarget] = useState(retroTargetFromSearch);
  const [prefillCategoryId] = useState(categoryIdFromSearch);
  const [prefillTemplateId] = useState(templateIdFromSearch);
  const [prefillBucketItem] = useState(bucketItemFromSearch);
  const [prefillAmount] = useState(amountFromSearch);
  const [duplicateOf] = useState(duplicateFromSearch);
  const [planPrefill] = useState(planPrefillFromSearch);
  const [step, setStep] = useState<Step>(() => (prefillCategoryId || prefillTemplateId || duplicateOf || planPrefill.from ? 'details' : 'type'));
  const [type, setType] = useState<TransactionType>(typeFromSearch);
  const [savingsMode, setSavingsModeState] = useState<SavingsMode>('moved');
  // Income: earned, other, or borrowed (debt financing). Suggested from the
  // description and category until the household picks one.
  const [chosenIncomeSubtype, setIncomeSubtype] = useState<IncomeSubtype | null>(null);
  // categoryId, or a TRANSFER_CATEGORIES value for transfers; a planned
  // transfer (Record transfer) starts as a move between your own wallets.
  const [category, setCategory] = useState(() => (planPrefill.from && planPrefill.to && typeFromSearch() === 'transfer' ? 'Wallet to wallet' : ''));
  const [showUnplanned, setShowUnplanned] = useState(false);
  const [description, setDescription] = useState(() => planPrefill.note ?? '');
  const [amountString, setAmountString] = useState(() => planPrefill.from ? amountFromSearch() : '');
  // Only meaningful for a transfer — a wire fee, mobile-money charge, etc.
  // deducted from the source wallet on top of the transferred amount (see
  // aggregation.ts's createTransferWithAggregation). Optional, defaults to
  // 0 for a free transfer.
  // Fees the user typed (or a template, duplicate or item carried). Until
  // then a transfer's fee comes from the from wallet's fee schedule
  // (owner, 23 Nov 2026), recomputed as the amount or wallets change.
  const [chargesInput, setChargesInput] = useState(() => planPrefill.fee ?? '');
  const [chargesTouched, setChargesTouched] = useState(() => planPrefill.fee !== null);
  function setChargesString(value: string) {
    setChargesTouched(true);
    setChargesInput(value);
  }
  function resetCharges() {
    setChargesTouched(false);
    setChargesInput('');
  }
  const [dateValue, setDateValue] = useState(() =>
    planPrefill.date ?? (retroTarget ? `${retroTarget.year}-${pad2(retroTarget.month + 1)}-01` : todayIso())
  );
  // The time (owner, 23 Nov 2026): minutes after midnight, or null for
  // "Now", the moment Save is pressed (viewmodels/transactionTime.ts).
  const [timeValue, setTimeValue] = useState<number | null>(null);
  const timeZone = useTimeZone();
  const [fromAccountId, setFromAccountId] = useState(() => planPrefill.from ?? '');
  const [toAccountId, setToAccountId] = useState(() => planPrefill.to ?? '');

  const [accountPickerFor, setAccountPickerFor] = useState<'from' | 'to' | null>(null);
  // The default wallet (Settings > Accounts and wallets), chosen once it loads.
  const { prefs } = usePreferences();
  const [defaultApplied, setDefaultApplied] = useState(false);
  if (!defaultApplied && prefs.defaultAccountId) {
    setDefaultApplied(true);
    if (!fromAccountId) setFromAccountId(prefs.defaultAccountId);
  }
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // PRD-AUDIT-RECONCILIATION.md section 2.5 — "this explains part of my
  // unaccounted balance", shown for a non-transfer entry (a basket item's
  // payment included) while the Unjustified wallet actually has a
  // nonzero balance to explain. Reset whenever the date or type changes
  // away from where the toggle would even apply, so a leftover checked
  // state can't silently apply to an unrelated entry.
  // null: the suggestion below decides (on for an entry dated before a
  // check done in its own month); true or false once chosen.
  const [explainsChoice, setExplainsUnjustifiedBalance] = useState<boolean | null>(null);
  const unjustifiedWalletDocRef = useMemo(() => (uid ? unjustifiedWalletRef(uid) : null), [uid]);
  const { data: unjustifiedWallet } = useFirestoreDoc<FirestoreAccount>(unjustifiedWalletDocRef);
  const unjustifiedBalance = unjustifiedWallet?.currentBalance ?? 0;

  // Fetch the deep-linked category itself (not the budgeted-only list below —
  // it may not even have a budget line this month, section 3.4's own edge
  // case) so its real transactionType/name can drive the prefill.
  const prefillCategoryRef = useMemo(
    () => (uid && prefillCategoryId ? categoryRef(uid, prefillCategoryId) : null),
    [uid, prefillCategoryId]
  );
  const { data: prefillCategory, loading: prefillCategoryLoading } =
    useFirestoreDoc<FirestoreCategory>(prefillCategoryRef);
  const [prefillApplied, setPrefillApplied] = useState(false);

  useEffect(() => {
    if (!prefillCategoryId || prefillApplied || !prefillCategory) return;
    setType(TRANSACTION_TYPE_FOR_CATEGORY[prefillCategory.transactionType]);
    setCategory(prefillCategoryId);
    setPrefillApplied(true);
  }, [prefillCategoryId, prefillApplied, prefillCategory]);

  const templateDocRef = useMemo(
    () => (uid && prefillTemplateId ? transactionTemplateRef(uid, prefillTemplateId) : null),
    [uid, prefillTemplateId]
  );
  const { data: prefillTemplate, loading: prefillTemplateLoading } =
    useFirestoreDoc<FirestoreTransactionTemplate>(templateDocRef);
  const [templateApplied, setTemplateApplied] = useState(false);
  // The template the form was filled from (its lastUsedAt moves on save).
  const [appliedTemplateId, setAppliedTemplateId] = useState<string | null>(null);
  const [pendingTemplateItem, setPendingTemplateItem] = useState<string | null>(null);

  // Applies every field a saved template carries, straight into this
  // screen's own state — deliberately NOT going through selectType/
  // chooseSavingsMode (those reset category/charges/etc. right back out
  // again, since they're built for a person actively switching type by
  // hand, not a one-shot prefill). savingsMode only matters when the
  // template itself is type 'savings'; harmless to set unconditionally.
  useEffect(() => {
    if (!prefillTemplateId || templateApplied || !prefillTemplate) return;
    setType(prefillTemplate.type);
    setSavingsModeState(prefillTemplate.savingsMode ?? 'moved');
    setCategory(prefillTemplate.categoryId);
    setDescription(prefillTemplate.description);
    if (prefillTemplate.amount != null) setAmountString(String(prefillTemplate.amount));
    if (prefillTemplate.accountId) setFromAccountId(prefillTemplate.accountId);
    if (prefillTemplate.toAccountId) setToAccountId(prefillTemplate.toAccountId);
    if (prefillTemplate.charges != null) setChargesString(String(prefillTemplate.charges));
    setAppliedTemplateId(prefillTemplate.id);
    if (prefillTemplate.basketItemId) setPendingTemplateItem(prefillTemplate.basketItemId);
    setTemplateApplied(true);
  }, [prefillTemplateId, templateApplied, prefillTemplate]);

  // Duplicate: the original transaction or transfer, copied in once.
  const { data: duplicateTx } = useFirestoreDoc<FirestoreTransaction>(
    useMemo(() => (uid && duplicateOf && !duplicateOf.transfer ? transactionRef(uid, duplicateOf.id) : null), [uid, duplicateOf])
  );
  const { data: duplicateTransfer } = useFirestoreDoc<FirestoreTransfer>(
    useMemo(() => (uid && duplicateOf?.transfer ? transferRef(uid, duplicateOf.id) : null), [uid, duplicateOf])
  );
  const [duplicateApplied, setDuplicateApplied] = useState(false);
  // Adjusted during render (as the default wallet above), once the original loads.
  if (!duplicateApplied && duplicateTx) {
    const t = duplicateTx.type === 'Income' ? 'income' : duplicateTx.type === 'Savings' ? 'savings' : 'expense';
    setDuplicateApplied(true);
    setType(t);
    if (t === 'savings') setSavingsModeState('frozen');
    setCategory(duplicateTx.categoryId ?? '');
    setDescription(duplicateTx.description ?? '');
    setAmountString(String(duplicateTx.amount));
    if (duplicateTx.accountId) setFromAccountId(duplicateTx.accountId);
  } else if (!duplicateApplied && duplicateTransfer) {
    setDuplicateApplied(true);
    setType('transfer');
    setCategory(duplicateTransfer.kind ?? '');
    setDescription(duplicateTransfer.description ?? '');
    setAmountString(String(duplicateTransfer.amount));
    setFromAccountId(duplicateTransfer.fromAccountId);
    if (duplicateTransfer.toAccountId) setToAccountId(duplicateTransfer.toAccountId);
    if (duplicateTransfer.charges) setChargesString(String(duplicateTransfer.charges));
  }

  const { data: allAccounts, loading: accountsLoading, error: accountsError } = useAccounts();
  // Frozen wallets can't be a source or destination for anything until
  // unfrozen (see aggregation.ts's frozen checks, the enforcement point this
  // filter is just the UX side of).
  const accounts = allAccounts.filter((account) => !account.frozen);
  // A Savings Account can always receive money (Income, Savings, or either
  // side of a Transfer — that's how money becomes savings, or how it moves
  // back out to a spendable wallet), but it can never fund a direct Expense.
  // Used below to keep it out of that one picker specifically.
  const spendableAccounts = accounts.filter((account) => !isSavingsAccount(account));
  // "Unaccounted money" (the Unjustified wallet) can pay an expense or be
  // the "from" side of a transfer, never receive income or a transfer.
  const unaccountedWallet = useUnaccountedWallet();
  const expenseAccounts = unaccountedWallet ? [...spendableAccounts, unaccountedWallet] : spendableAccounts;
  const transferFromAccounts = unaccountedWallet ? [...accounts, unaccountedWallet] : accounts;
  const isTransfer = type === 'transfer';
  // "Moved" savings never touches a Savings envelope category — it's a
  // plain wallet-to-wallet move with a hardcoded kind — so it behaves like
  // a transfer everywhere the category/account UI branches on isTransfer.
  const isSavingsMoved = type === 'savings' && savingsMode === 'moved';
  const isSavingsFrozen = type === 'savings' && savingsMode === 'frozen';
  const isTransferLike = isTransfer || isSavingsMoved;
  // The fee schedule of the wallet the money leaves: a transfer to a Cash
  // wallet is a withdrawal, any other transfer a transfer.
  const feeFromWallet = transferFromAccounts.find((a) => a.id === fromAccountId) ?? null;
  const feeToWallet = accounts.find((a) => a.id === toAccountId) ?? null;
  const feeKind: FeeKind = feeToWallet?.type === 'Cash' ? 'withdrawal' : 'transfer';
  const scheduleApplies = isTransfer && hasFeesFor(feeFromWallet, feeKind);
  const scheduleFee = scheduleApplies ? feeFor(feeFromWallet, Number(amountString) || 0, feeKind) : 0;
  const feeFromSchedule = scheduleApplies && !chargesTouched;
  const chargesString = feeFromSchedule ? (scheduleFee > 0 ? String(scheduleFee) : '') : chargesInput;
  const { data: fetchedCategories, loading: categoriesLoading, error: categoriesError } = useCategories(
    isTransfer ? undefined : CATEGORY_TYPE[type]
  );
  const { ctx } = useCurrencyContext();
  // Unfiltered — a ?bucketItem= deep link needs its item's category type
  // before this screen has switched to that type.
  const { data: fetchedCategoriesAll } = useCategories();

  // Which categories actually have a budget for the month `dateValue` falls
  // in — PRD-BUDGETS-V2.md: a category is budgeted when a bucket item in it
  // applies to that month, same as the Budget screen's own category list.
  // Recomputed off dateValue, not "today", so changing the date (including
  // via the Budget screen's retrospective link above) re-filters against
  // the right month.
  const { data: activeBuckets } = useFirestoreCollection<FirestoreBucket>(
    useMemo(() => (uid ? query(bucketsRef(uid), where('archived', '==', false)) : null), [uid])
  );
  const { itemsByBucket, loading: bucketItemsLoading } = useBucketLineItemsByBucket(activeBuckets);
  const bucketById = useMemo(() => new Map(activeBuckets.map((bucket) => [bucket.id, bucket])), [activeBuckets]);
  const [dateYear, dateMonth] = dateValue.split('-').map(Number);
  const dateMonthKey = `${dateYear}-${pad2(dateMonth)}`;
  // What the link picker offers for this type (pickerSource.ts): Expense
  // baskets, income lines, savings goals, or nothing for a transfer, which
  // counts toward its pair's Money to move line by itself. The month data
  // is the basket page's own (useMoneyMonth): lines, goals and moves.
  const pickerSource = pickerSourceFor(type);
  const money = useMoneyMonth(dateMonthKey);
  // Income baskets are archived since 10 Dec; their names still head their lines.
  const { data: incomeBaskets } = useFirestoreCollection<FirestoreBucket>(
    useMemo(() => (uid ? query(bucketsRef(uid), where('type', '==', 'Income')) : null), [uid])
  );
  const { data: savingsGoals } = useFirestoreCollection<FirestoreGoal>(useMemo(() => (uid ? query(savingsGoalsRef(uid)) : null), [uid]));
  const incomeEntries = useMemo(() => {
    if (pickerSource !== 'incomeLines') return [];
    const basketById = new Map(incomeBaskets.map((b) => [b.id, b]));
    const views = new Map(money.incomeLines.map((l) => [l.id, incomeLineView(l.id, l)]));
    const picks = incomePicks([...views.values()], new Map(incomeBaskets.map((b) => [b.id, b.name])), (l) => expectedIn(l, dateMonthKey));
    return picks.map((p) => {
      const view = views.get(p.id)!;
      const expected = expectedIn(view, dateMonthKey);
      return {
        id: p.id,
        itemId: p.id,
        // The group it is listed under (its old basket, else "Income").
        goalId: p.group,
        planned: p.planned,
        retired: false,
        bucketName: p.groupName,
        name: p.name,
        amount: expected > 0 ? toDisplay(ctx, expected, view.currency ?? ctx.base) : 0,
        categoryId: (p.legacyBucketId ? basketById.get(p.legacyBucketId)?.categoryId : null) ?? '',
        accountId: view.walletId,
        toAccountId: null,
        charges: null,
        isFixed: true,
        isTransfer: false,
        incomeLine: true,
        legacyBucketId: p.legacyBucketId,
      };
    });
  }, [pickerSource, money.incomeLines, incomeBaskets, dateMonthKey, ctx]);
  const budgetedCategoryIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of Object.values(itemsByBucket).flat()) {
      if (item.categoryId && itemOccurrence(item, dateMonthKey, bucketById.get(item.goalId))) ids.add(item.categoryId);
    }
    return ids;
  }, [dateMonthKey, itemsByBucket, bucketById]);

  // Default both account pickers once accounts load, distinct accounts for
  // from/to. fromAccountId defaults to a spendable one — the initial type
  // is 'expense', and a Savings Account can't fund that.
  useEffect(() => {
    if (accounts.length === 0) return;
    setFromAccountId((current) => current || spendableAccounts[0]?.id || accounts[0].id);
    setToAccountId((current) => current || accounts[Math.min(1, accounts.length - 1)].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts]);

  // A Savings Account can never fund a direct Expense — if the type just
  // switched to 'expense' (or accounts reloaded) while one happened to be
  // selected, fall back to the first spendable account rather than letting
  // a "blocked" account silently pay for something.
  useEffect(() => {
    if (type !== 'expense') return;
    const current = accounts.find((account) => account.id === fromAccountId);
    if (current && isSavingsAccount(current)) {
      setFromAccountId(spendableAccounts[0]?.id ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, fromAccountId, accounts]);

  const isExpense = type === 'expense';
  const date = formatDisplayDate(dateValue);
  const categoriesForType = isTransfer
    ? TRANSFER_CATEGORIES.map((kind) => ({ id: kind, name: kind }))
    : isSavingsMoved
      ? [] // hardcoded to 'Wallet to savings' below — no picker to show
      : fetchedCategories.map((cat) => ({ id: cat.id, name: cat.name }));
  // A Transfer-type budget rule's categoryId is one of these same
  // TRANSFER_CATEGORIES strings (see src/logic/budget/useLogic.ts's
  // categoryOptionsForType), so the same budget filter applies uniformly to
  // expense/income/savings/transfer — planning "Wallet to savings" works
  // the same way as budgeting a Groceries envelope. "Moved" savings has no
  // envelope of its own to budget, so it skips this filter and the
  // budgeted/unplanned dance entirely.
  // `category` itself is a raw categoryId (or, for a transfer/moved-savings,
  // already a display label — TRANSFER_CATEGORIES/'Wallet to savings' use
  // the same string as both id and name) — the review step must never show
  // that raw id to the user, only the resolved category name.
  const categoryName = categoriesForType.find((option) => option.id === category)?.name ?? category;
  const incomeSubtype: IncomeSubtype = chosenIncomeSubtype ?? inferIncomeSubtype(description, categoryName);
  const budgetedCategoriesForType = categoriesForType.filter((option) => budgetedCategoryIds.has(option.id));

  // Recording an Expense, Income, or Savings can be linked to an incomplete
  // bucket line item instead of a plain transaction — submitting then calls
  // recordBucketLineItemPayment (bucketDetail's own "record payment" write) so
  // the item's payment status updates too, rather than creating an
  // unlinked transaction. Not offered for a transfer (a bucket item is never
  // Transfer-flavored) and only against items whose own category is one of
  // THIS type's categories (fetchedCategories is already filtered to
  // CATEGORY_TYPE[type]), so a Savings pick never lists an Expense item or
  // vice versa.
  const [linkedBucketItemId, setLinkedBucketItemIdState] = useState('');
  // The basket picked first ('' none yet, 'unsure' for "Not sure yet":
  // recorded without a basket), then one of its items.
  const [basketChoice, setBasketChoice] = useState(basketFromSearch);
  function setLinkedBucketItemId(id: string) {
    setLinkedBucketItemIdState(id);
    if (!id) setBasketChoice((current) => (current === 'unsure' ? current : ''));
  }
  const bucketNameById = useMemo(() => new Map(activeBuckets.map((bucket) => [bucket.id, bucket.name])), [activeBuckets]);
  const bucketKindById = useMemo(() => new Map(activeBuckets.map((bucket) => [bucket.id, bucket.kind ?? 'Variable'])), [activeBuckets]);
  const bucketTypeById = useMemo(() => new Map(activeBuckets.map((bucket) => [bucket.id, bucket.type ?? 'Expense'])), [activeBuckets]);
  // One option per ITEM, never a copy per month (brief 2 Dec 2026): the
  // user picks the item and the date decides which month it counts
  // towards. Every item of every basket that isn't archived is offered,
  // whatever the month (brief 19 Dec 2026): `planned` (active in the month
  // of the date, itemLife.ts, through itemOccurrence; a one-time basket
  // only in its own month; not closed for that month) only sorts it into
  // "Planned for <Month>" or "Not planned for <Month>". One not planned
  // still saves, linked, with a note, and counts as unplanned spending in
  // its basket for that month.
  const linkableBucketItems = useMemo(() => {
    // A Transfer bucket's items (categoryId = a TRANSFER_CATEGORIES kind)
    // are only offered for a transfer; every other bucket's only for its
    // own category type, via fetchedCategories.
    const isTransferType = type === 'transfer';
    // Transfer baskets were removed on 11 Dec: a transfer links to nothing.
    if (isTransferType) return [];
    const fetchedCategoryIds = new Set<string>(isTransferType ? TRANSFER_CATEGORIES : fetchedCategories.map((cat) => cat.id));
    return Object.values(itemsByBucket)
      .flat()
      .filter((item) => (bucketTypeById.get(item.goalId) === 'Transfer') === isTransferType)
      // Only archived baskets' items are gone (activeBuckets).
      .filter((item) => bucketById.has(item.goalId))
      // An item of this type's category, or one with no category of its
      // own in a basket of this type (its basket's category, else none):
      // "Pay" beside it still fills the form.
      .filter((item) =>
        item.categoryId
          ? fetchedCategoryIds.has(item.categoryId)
          : !isTransferType && TRANSACTION_TYPE_FOR_CATEGORY[(bucketTypeById.get(item.goalId) ?? 'Expense') as 'Expense' | 'Income' | 'Savings'] === type
      )
      .map((item) => {
        const bucket = bucketById.get(item.goalId);
        const basketCategory = bucket?.categoryId && fetchedCategoryIds.has(bucket.categoryId) ? bucket.categoryId : '';
        // The wallet it is paid from: its own, its automation's, else the basket's default.
        const basketWallet = bucket?.defaultPaidFrom?.startsWith('account:') ? bucket.defaultPaidFrom.slice(8) : null;
        const occurrence = bucket?.closedMonths?.[dateMonthKey] ? null : itemOccurrence(item, dateMonthKey, bucket);
        return {
          id: item.id,
          itemId: item.id,
          goalId: item.goalId,
          /** Planned in the month of the date. */
          planned: Boolean(occurrence),
          /** Retired by the month of the date: tagged, still offered. */
          retired: isRetiredBy(item, dateMonthKey),
          bucketName: bucketNameById.get(item.goalId) ?? 'Basket',
          name: item.name,
          // Display currency: an item may be in its own (24 USD).
          amount: occurrence ? toDisplay(ctx, occurrence.planned, itemCurrencyOf(item, bucket, ctx.base)) : 0,
          categoryId: item.categoryId || basketCategory,
          accountId: item.accountId || item.automation?.accountId || basketWallet,
          toAccountId: item.toAccountId ?? null,
          charges: item.charges ?? null,
          isFixed: bucketKindById.get(item.goalId) === 'Fixed',
          isTransfer: false as boolean,
          incomeLine: false,
          legacyBucketId: null as string | null,
        };
      })
      .sort((a, b) => a.bucketName.localeCompare(b.bucketName) || a.name.localeCompare(b.name))
      .concat(incomeEntries);
  }, [type, incomeEntries, itemsByBucket, fetchedCategories, bucketById, bucketNameById, bucketKindById, bucketTypeById, dateMonthKey, ctx]);
  const linkedBucketItem = linkableBucketItems.find((item) => item.id === linkedBucketItemId) ?? null;
  // A linked Expense/Income/Savings item is settled as a direct write against
  // its own accountId (see handleConfirm below) even when savingsMode still
  // defaults to 'moved' — never treat it as transfer-shaped once linked, or
  // the details step would wrongly show a from/to account pair. A linked
  // Transfer item stays a transfer.
  const isEffectivelyTransferLike = isTransferLike && (!linkedBucketItem || linkedBucketItem.isTransfer);

  // Picking a basket item never fills in the amount: the amount is what
  // was actually spent, typed by the user (a Payment offers its full due
  // amount as a chip, filled only when tapped).
  function selectLinkedBucketItem(id: string) {
    const item = linkableBucketItems.find((entry) => entry.id === id);
    if (!item) return;
    setLinkedBucketItemIdState(id);
    setBasketChoice(item.goalId);
    const fields = basketItemFormFields(item);
    setCategory(fields.category);
    setDescription(fields.description);
    if (fields.fromAccountId) setFromAccountId(fields.fromAccountId);
    if (fields.toAccountId) setToAccountId(fields.toAccountId);
    if (fields.charges !== undefined) setChargesString(fields.charges);
  }

  function clearLinkedBucketItem() {
    setLinkedBucketItemId('');
  }

  // Basket, then item. Every basket that isn't archived (archived ones live
  // in Settings > Archived baskets) and holds an item of this type, since a
  // transaction links through an item: planned in the month of the date
  // first, then the rest.
  const pickerBaskets = useMemo(() => {
    const ids = new Set(linkableBucketItems.map((item) => item.goalId));
    return [...ids]
      .map((id) => ({ id, name: linkableBucketItems.find((item) => item.goalId === id)?.bucketName ?? bucketNameById.get(id) ?? 'Basket', planned: linkableBucketItems.some((item) => item.goalId === id && item.planned) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [linkableBucketItems, bucketNameById]);
  // Expense baskets with no items yet: listed last, muted, never dropped.
  const emptyExpenseBaskets = useMemo(
    () => (type === 'expense' ? emptyBaskets(activeBuckets, new Set(pickerBaskets.map((b) => b.id))) : []),
    [type, activeBuckets, pickerBaskets]
  );
  const goals = useMemo(() => (pickerSource === 'goals' ? goalPicks(savingsGoals) : []), [pickerSource, savingsGoals]);
  const basketOptions = useMemo(
    () => [...pickerBaskets.map((b) => ({ value: b.id, label: b.name })), ...goals.map((g) => ({ value: g.value, label: g.name })), ...emptyExpenseBaskets.map((b) => ({ value: b.id, label: b.name }))],
    [pickerBaskets, goals, emptyExpenseBaskets]
  );
  const basketGroups = useMemo(
    () => [
      ...basketPickerGroups(pickerBaskets, emptyExpenseBaskets, dateMonthKey),
      ...(goals.length ? [{ label: 'Savings goals', options: goals.map((g) => ({ value: g.value, label: g.name })) }] : []),
    ],
    [pickerBaskets, emptyExpenseBaskets, goals, dateMonthKey]
  );
  const chosenGoal = goals.find((g) => g.value === basketChoice) ?? null;
  const emptyChosen = emptyExpenseBaskets.find((b) => b.id === basketChoice) ?? null;
  const newChoice = newChoiceFor(type);
  const emptyNote = basketOptions.length === 0 ? emptyPickerNote(type) : null;
  const router = useRouter();
  // A Money to move line for this pair of wallets this month, said under a transfer.
  const transferMoveNote = useMemo(() => {
    if (type !== 'transfer' || !fromAccountId || !toAccountId) return null;
    const move = money.month.transfers.moves.find((m) => m.fromWalletId === fromAccountId && m.toWalletId === toAccountId);
    return move ? moveNote(move, dateMonthKey, money.walletName) : null;
  }, [type, fromAccountId, toAccountId, money.month, money.walletName, dateMonthKey]);
  // ---- Templates (owner, 23 Nov 2026) ----
  // The picker opens in the form itself: choosing one fills the form and
  // sets the date to today; the user changes anything, then records.
  const { data: templates } = useFirestoreCollection<FirestoreTransactionTemplate>(
    useMemo(() => (uid ? query(transactionTemplatesRef(uid), orderBy('name')) : null), [uid])
  );
  // A template's basket item, linked once this type's items are listed
  // (adjusted during render, as the default wallet above).
  if (pendingTemplateItem) {
    // Whatever the month: one not planned then is recorded as unplanned, with the note.
    const match = linkableBucketItems.find((entry) => entry.itemId === pendingTemplateItem);
    if (match) {
      setPendingTemplateItem(null);
      selectLinkedBucketItem(match.id);
    }
  }
  function applyTemplate(template: FirestoreTransactionTemplate) {
    setType(template.type);
    setSavingsModeState(template.savingsMode ?? 'moved');
    setCategory(template.categoryId);
    setDescription(template.description);
    setAmountString(template.amount != null ? String(template.amount) : '');
    if (template.accountId) setFromAccountId(template.accountId);
    setToAccountId(template.toAccountId ?? '');
    // A transfer template with no fee of its own uses the wallet's schedule.
    if (template.charges != null) setChargesString(String(template.charges));
    else resetCharges();
    setDateValue(todayIso());
    setTimeValue(null);
    setExplainsUnjustifiedBalance(null);
    setShowUnplanned(false);
    setLinkedBucketItemIdState('');
    setBasketChoice(template.basketId ?? '');
    setPendingTemplateItem(template.basketItemId ?? null);
    setAppliedTemplateId(template.id);
    setStep('details');
  }
  /** "Save as template": what the form holds now, under a name. */
  async function saveAsTemplate(name: string): Promise<string | null> {
    if (!uid || !name.trim()) return null;
    const id = crypto.randomUUID();
    const linked = linkableBucketItems.find((entry) => entry.id === linkedBucketItemId);
    await setDoc(transactionTemplateRef(uid, id), {
      name: name.trim(),
      type,
      categoryId: category,
      description: description.trim(),
      amount: amountString ? Number(amountString) : null,
      accountId: fromAccountId || null,
      toAccountId: isTransferLike ? toAccountId || null : null,
      // A fee from the wallet's schedule is left to the schedule.
      charges: isTransfer && chargesTouched && chargesInput ? Number(chargesInput) : null,
      savingsMode: type === 'savings' ? savingsMode : null,
      basketId: linked?.goalId ?? (basketChoice && basketChoice !== 'unsure' ? basketChoice : null),
      basketItemId: linked?.itemId ?? null,
      repeat: 'none',
      repeatDay: null,
      remind: false,
      lastUsedAt: null,
      archived: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  }

  function chooseBasket(id: string) {
    // "+ New income" and "+ New goal" are made on their own page.
    if (id === 'new' && newChoice?.href) {
      router.push(newChoice.href);
      return;
    }
    setBasketChoice(id);
    if (id.startsWith(GOAL_CHOICE)) {
      // Money into a goal moves to the goal's wallet.
      const goal = goals.find((g) => g.value === id);
      setLinkedBucketItemIdState('');
      setSavingsModeState('moved');
      if (goal) setToAccountId(goal.walletId);
      return;
    }
    if (id !== 'unsure') setShowUnplanned(false);
    const current = linkableBucketItems.find((entry) => entry.id === linkedBucketItemId);
    if (!current || current.goalId !== id) {
      setLinkedBucketItemIdState('');
      // The only item in the basket is the obvious pick (amount still empty).
      const inBasket = linkableBucketItems.filter((entry) => entry.goalId === id);
      if (inBasket.length === 1) selectLinkedBucketItem(inBasket[0].id);
    }
  }
  const itemsInBasket = linkableBucketItems.filter((entry) => entry.goalId === basketChoice);
  const itemOptions = itemsInBasket.map((entry) => ({ value: entry.id, label: entry.name, ...(entry.retired ? { tag: 'Retired' } : {}) }));
  // Planned for the month of the date first; the date only re-sorts them, never clears the choice.
  const itemGroups = plannedGroups(itemsInBasket, dateMonthKey, (entry) => entry.planned, (entry) => ({ value: entry.id, label: entry.name, ...(entry.retired ? { tag: 'Retired' } : {}) }));
  // The chosen item isn't planned in the month of the date: say so, never block.
  const chosenBasket = pickerBaskets.find((basket) => basket.id === basketChoice) ?? null;
  const linkedItemNote = linkedBucketItem
    ? linkedBucketItem.planned
      ? null
      : linkedBucketItem.incomeLine
        ? lineNotPlannedNote(linkedBucketItem.name, dateMonthKey)
        : notPlannedNote(linkedBucketItem.name, dateMonthKey, linkedBucketItem.bucketName)
    : chosenBasket && !chosenBasket.planned
      ? type === 'income'
        ? linesNotPlannedNote(chosenBasket.name, dateMonthKey)
        : basketNotPlannedNote(chosenBasket.name, dateMonthKey)
      : null;

  // "New basket" (basketChoice 'new'): the basket isn't in the list, so it
  // is made right here with one item for this entry (this date, this
  // amount, a one-off), then linked like any other item once it shows up.
  const [newBasketName, setNewBasketName] = useState('');
  const [newBasketCategory, setNewBasketCategory] = useState('');
  const [creatingBasket, setCreatingBasket] = useState(false);
  const [newBasketError, setNewBasketError] = useState<string | null>(null);
  const [pendingLink, setPendingLink] = useState('');
  // Only an Expense basket is made right here; income and goals have their own pages.
  const canCreateBasket = type === 'expense';
  const newBasketCategoryId = newBasketCategory || category;
  const newBasketReady = Boolean(newBasketName.trim() && newBasketCategoryId && Number(amountString) > 0 && !creatingBasket);
  async function createBasketHere() {
    if (!uid || !newBasketReady) return;
    setCreatingBasket(true);
    setNewBasketError(null);
    const basketType: BudgetLineType = isTransfer ? 'Transfer' : type === 'income' ? 'Income' : type === 'savings' ? 'Savings' : 'Expense';
    const name = newBasketName.trim();
    try {
      const goalId = await createBucket(uid, {
        name,
        description: '',
        deadline: null,
        currency: ctx.base,
        kind: 'Variable',
        type: basketType,
        startMonth: dateMonthKey,
        repeats: 'monthly',
        cadence: 'Monthly',
        defaultPaidFrom: fromAccountId || null,
      });
      const itemId = await createBucketLineItem(uid, goalId, 'Variable', {
        name: description.trim() || name,
        description: '',
        amount: Number(amountString),
        priority: 'Medium',
        necessity: 'MustHave',
        categoryId: newBasketCategoryId,
        categoryType: basketType,
        accountId: fromAccountId || null,
        toAccountId: isTransfer ? toAccountId || null : null,
        dueDate: new Date(`${dateValue}T00:00:00`),
        recurrence: { frequency: 'Once', interval: 1 },
      });
      setPendingLink(itemId);
      setNewBasketName('');
      setNewBasketCategory('');
    } catch (error) {
      setNewBasketError(error instanceof Error ? error.message : 'Could not create this basket.');
    } finally {
      setCreatingBasket(false);
    }
  }
  // "Add an item to <Basket>" for a basket with no items yet: name,
  // amount, Just <Month> or From <Month> onwards, then linked.
  const [newItemName, setNewItemName] = useState('');
  const [newItemAmount, setNewItemAmount] = useState('');
  const [newItemScope, setNewItemScope] = useState<NewItemScope>('month');
  const [addingItem, setAddingItem] = useState(false);
  const [addItemError, setAddItemError] = useState<string | null>(null);
  const newItemAmountValue = Number(newItemAmount || amountString) || 0;
  const newItemReady = Boolean(emptyChosen && (newItemName.trim() || description.trim()) && newItemAmountValue > 0 && !addingItem);
  async function addItemHere() {
    if (!uid || !emptyChosen || !newItemReady) return;
    const basket = bucketById.get(emptyChosen.id);
    setAddingItem(true);
    setAddItemError(null);
    try {
      const kind = basket?.kind ?? 'Variable';
      const itemId = await createBucketLineItem(uid, emptyChosen.id, kind, {
        name: newItemName.trim() || description.trim(),
        description: '',
        amount: newItemAmountValue,
        priority: 'Medium',
        necessity: 'MustHave',
        categoryId: category || basket?.categoryId || '',
        categoryType: 'Expense',
        accountId: fromAccountId || null,
        toAccountId: null,
        dueDate: new Date(`${dateValue}T00:00:00`),
        ...newItemSchedule(newItemScope),
      });
      setPendingLink(itemId);
      setNewItemName('');
      setNewItemAmount('');
    } catch (error) {
      setAddItemError(error instanceof Error ? error.message : 'Could not add this item.');
    } finally {
      setAddingItem(false);
    }
  }
  // "Record" on an income line (?incomeLine=) opens with that line picked.
  const [incomeLineApplied, setIncomeLineApplied] = useState(false);
  if (!incomeLineApplied && planPrefill.incomeLine && type === 'income' && !planPrefill.debt && linkableBucketItems.some((item) => item.incomeLine && item.itemId === planPrefill.incomeLine)) {
    setIncomeLineApplied(true);
    selectLinkedBucketItem(planPrefill.incomeLine);
  }
  // Link the new basket's item as soon as the live list has it.
  useEffect(() => {
    if (!pendingLink || !linkableBucketItems.some((item) => item.id === pendingLink)) return;
    selectLinkedBucketItem(pendingLink);
    setPendingLink('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLink, linkableBucketItems]);

  // What's left on the chosen item this month (the shared month budget).
  const monthData = useMonthBudget(type === 'transfer' ? null : dateMonthKey);
  const linkedEntry = linkedBucketItem ? monthData.budget.itemsByKey.get(itemMonthKey(linkedBucketItem.itemId, dateMonthKey)) ?? null : null;
  const hint = linkedEntry ? recordHint(linkedEntry, linkedBucketItem!.bucketName) : null;
  const amountTyped = Number(amountString) || 0;
  // Only a Payment offers "Pay the full 12,000 due".
  const payFull = hint?.payFull ?? null;

  // ?bucketItem= deep link: switch to the item's own type and month, then
  // pre-link that occurrence once it shows up in linkableBucketItems.
  const [bucketItemApplied, setBucketItemApplied] = useState(false);
  const prefillItem = prefillBucketItem
    ? itemsByBucket[prefillBucketItem.bucketId]?.find((item) => item.id === prefillBucketItem.itemId)
    : undefined;
  const prefillItemType: 'Expense' | 'Income' | 'Savings' | 'Transfer' | undefined = prefillBucketItem &&
    bucketTypeById.get(prefillBucketItem.bucketId) === 'Transfer'
    ? 'Transfer'
    : prefillItem?.categoryId
      ? fetchedCategoriesAll.find((cat) => cat.id === prefillItem.categoryId)?.transactionType
      : prefillItem
        ? ((bucketTypeById.get(prefillBucketItem!.bucketId) ?? 'Expense') as 'Expense' | 'Income' | 'Savings')
        : undefined;
  useEffect(() => {
    if (!prefillBucketItem || bucketItemApplied || !prefillItemType) return;
    const wantedType = prefillItemType === 'Transfer' ? 'transfer' : TRANSACTION_TYPE_FOR_CATEGORY[prefillItemType];
    if (type !== wantedType) {
      setType(wantedType);
      if (wantedType === 'savings') setSavingsModeState('frozen');
      return;
    }
    const [year, month] = prefillBucketItem.month.split('-').map(Number);
    const today = new Date();
    if (dateMonthKey !== prefillBucketItem.month) {
      const day = year === today.getFullYear() && month === today.getMonth() + 1 ? today.getDate() : 1;
      setDateValue(`${year}-${pad2(month)}-${pad2(day)}`);
      return;
    }
    const key = prefillBucketItem.itemId;
    if (!linkableBucketItems.some((item) => item.id === key)) return;
    selectLinkedBucketItem(key);
    if (prefillAmount) setAmountString(prefillAmount);
    setStep('details');
    setBucketItemApplied(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillBucketItem, bucketItemApplied, prefillItemType, type, dateMonthKey, linkableBucketItems]);

  // Picking a different category by hand after linking means the user
  // changed their mind about which item this is for — unlink rather than
  // silently keep completing the old item under a mismatched category.
  function chooseCategory(id: string) {
    setCategory(id);
    if (linkedBucketItemId) setLinkedBucketItemId('');
  }
  const hasBudgetedCategories = isSavingsMoved || budgetedCategoriesForType.length > 0;
  // Unplanned: recorded outside this month's budget, so every category of
  // this type is offered. On when asked for ("Record as unplanned" or the
  // basket "Not sure yet"), and always when nothing of this type is planned
  // this month, so an unplanned expense or transfer can always be saved.
  const recordingUnplanned = !isSavingsMoved && !linkedBucketItemId && (showUnplanned || basketChoice === 'unsure' || !hasBudgetedCategories);
  // Shown list: this month's budgeted categories, or every one when unplanned.
  const categoryOptions = isSavingsMoved ? [] : recordingUnplanned ? categoriesForType : budgetedCategoriesForType;
  /** The picker (widgets/CategoryPicker, and the transfer type list): every
   * category of the type, "Planned for <Month>" first. One with no budget in
   * the month of the date, or one just added there, records the transaction
   * as unplanned, switched on here, never first by hand (owner, 25 Nov and
   * 19 Dec 2026). */
  function pickCategory(id: string) {
    chooseCategory(id);
    if (!budgetedCategoryIds.has(id)) {
      setShowUnplanned(true);
      setBasketChoice('unsure');
    }
  }
  // Every transfer type, planned for the month of the date first (brief 19 Dec 2026).
  const transferKindGroups = isTransferLike
    ? plannedGroups(categoriesForType, dateMonthKey, (option) => budgetedCategoryIds.has(option.id), (option) => ({ value: option.id, label: option.name }))
    : [];
  // The same note as the basket pickers, for a category with nothing planned that month.
  const categoryNote =
    !isSavingsMoved && !linkedBucketItem && category && !budgetedCategoryIds.has(category) && !(basketChoice && basketChoice !== 'unsure' && basketChoice !== 'new')
      ? categoryNotPlannedNote(categoryName, dateMonthKey)
      : null;
  function setUnplanned(on: boolean) {
    setShowUnplanned(on);
    if (on) {
      setLinkedBucketItemIdState('');
      setBasketChoice('unsure');
    } else {
      if (basketChoice === 'unsure') setBasketChoice('');
      // Back to the budget: a category it doesn't plan has to be picked again.
      if (category && !budgetedCategoryIds.has(category)) setCategory('');
    }
  }
  // Where "plan it" sends them — budgets are built from bucket items now
  // (PRD-BUDGETS-V2.md), so that's Buckets, not the Budget screen.
  const budgetHref = '/baskets';
  const accountName = (id: string) => transferFromAccounts.find((account) => account.id === id)?.name ?? '';

  function selectType(key: TransactionType) {
    setType(key);
    // Only an expense or a transfer can take money out of "Unaccounted money".
    if (key !== 'expense' && key !== 'transfer' && isUnaccountedWallet(fromAccountId)) {
      setFromAccountId(prefs.defaultAccountId ?? '');
    }
    setSavingsModeState('moved');
    setCategory(key === 'savings' ? 'Wallet to savings' : '');
    setShowUnplanned(false);
    resetCharges();
    setExplainsUnjustifiedBalance(null);
    setLinkedBucketItemId('');
    setBasketChoice('');
  }

  function chooseSavingsMode(mode: SavingsMode) {
    setSavingsModeState(mode);
    setCategory(mode === 'moved' ? 'Wallet to savings' : '');
    setShowUnplanned(false);
    setExplainsUnjustifiedBalance(null);
    setLinkedBucketItemId('');
  }

  // Does `categoryId` still have a budget line in (year, month)? Used below
  // to catch the date moving to a month where the already-picked category
  // no longer has one — computed inline against the picked date rather than
  // via an effect on budgetedCategoryIds (which is memoized off the OLD
  // dateValue at the moment the date actually changes).
  function categoryBudgetedFor(categoryId: string, year: number, month: number) {
    const monthKey = `${year}-${pad2(month)}`;
    return Object.values(itemsByBucket)
      .flat()
      .some((item) => item.categoryId === categoryId && itemOccurrence(item, monthKey, bucketById.get(item.goalId)) != null);
  }

  function chooseDate(iso: string) {
    setDateValue(iso);
    setExplainsUnjustifiedBalance(null);
    // A date change never clears the choice (brief 19 Dec 2026): a category
    // with nothing planned in the new month is kept and recorded as
    // unplanned, with the note, as if it had been picked that way.
    const [isoYear, isoMonth] = iso.split('-').map(Number);
    if (!linkedBucketItemId && !recordingUnplanned && category && !categoryBudgetedFor(category, isoYear, isoMonth)) {
      setShowUnplanned(true);
      setBasketChoice('unsure');
    }
  }

  function chooseAccount(id: string) {
    if (accountPickerFor === 'from') setFromAccountId(id);
    else if (accountPickerFor === 'to') setToAccountId(id);
    setAccountPickerFor(null);
  }

  function pressKey(key: (typeof KEYPAD_KEYS)[number]) {
    if (key === 'clear') {
      setAmountString((current) => current.slice(0, -1));
      return;
    }
    if (key === '.') {
      setAmountString((current) => {
        if (current.includes('.')) return current;
        return current.length === 0 ? '0.' : `${current}.`;
      });
      return;
    }
    setAmountString((current) => {
      if (current === '0') return key;
      if (current.length >= 12) return current;
      return current + key;
    });
  }

  // Leaving the flow returns to where the user came from (useGoBack).
  const navigateBack = useGoBack();
  function goBack() {
    if (step === 'type') {
      navigateBack('/home');
      return;
    }
    setStep(STEP_ORDER[STEP_ORDER.indexOf(step) - 1]);
  }

  function goNext() {
    const nextIndex = STEP_ORDER.indexOf(step) + 1;
    if (nextIndex < STEP_ORDER.length) {
      setStep(STEP_ORDER[nextIndex]);
    }
  }

  // Section 2.5's visibility condition — shown for any non-transfer entry
  // (a past payment remembered on the day of a check counts too) while
  // there's actually something to explain, AND
  // only for whichever direction would actually shrink the gap rather than
  // widen it: a positive gap (section 2.1) means an unrecorded EXPENSE
  // happened somewhere, so only an outflow-shaped entry (expense or
  // savings) can explain it; a negative gap means an unrecorded INCOME,
  // so only an income entry applies. Offering the toggle on the wrong
  // direction would let a well-meaning check make the gap worse instead
  // of closing it.
  // An expense doesn't use the switch: it picks "Unaccounted money" as its
  // wallet instead (paysFromUnaccounted below).
  const canExplainUnjustifiedBalance =
    !isEffectivelyTransferLike &&
    !linkedBucketItem?.isTransfer &&
    unjustifiedBalance !== 0 &&
    (unjustifiedBalance > 0 ? type === 'savings' : type === 'income');
  // The month the entry is dated in: what its checks recorded as
  // unaccounted. An expense dated before one of those checks most likely
  // is part of the gap it found, so it's suggested as paid from it.
  const monthUnaccountedState = useMonthUnaccounted(dateMonthKey);
  const entryDate = new Date(`${dateValue}T23:59:59`);
  const suggestExplains = Boolean(
    canExplainUnjustifiedBalance && monthUnaccountedState.unaccounted > 0 && monthUnaccountedState.lastCheckAt && entryDate <= monthUnaccountedState.lastCheckAt
  );
  const explainsUnjustifiedBalance = explainsChoice ?? suggestExplains;
  // An expense paid from "Unaccounted money" is spent straight out of the
  // Unjustified wallet. Any other type can't use it (selectType clears it,
  // this keeps a stale pick from ever saving).
  const paysFromUnaccounted = type === 'expense' && isUnaccountedWallet(fromAccountId);
  const unaccountedMisused = isUnaccountedWallet(fromAccountId) && type !== 'expense' && !isTransfer;
  const hasSpendingAccount = fromAccountId.length > 0 && !unaccountedMisused;

  // Paid from income (brief "income links", 7 Dec 2026, 4.2): expenses,
  // savings and transfers out; income keeps its own link to its line.
  const paidFrom = usePaidFromIncome({
    enabled: type !== 'income',
    month: dateMonthKey,
    date: new Date(`${dateValue}T12:00:00`),
    accountId: fromAccountId || null,
    itemId: linkedBucketItem?.itemId ?? null,
    amount: Number(amountString) || 0,
    initial: planPrefill.fundingLine ? { lineId: planPrefill.fundingLine, source: 'item' } : null,
  });
  // "It came in" from a planned loan: the money is borrowing, tied to the
  // debt (money planning brief 3.3), never income on a line.
  const fundingFields = {
    ...(paidFrom.fields ?? {}),
    ...(planPrefill.debt && type === 'income' ? { incomeSubtype: 'debt_financing' as const, linkedDebtId: planPrefill.debt } : {}),
    ...(planPrefill.incomeLine && type === 'income' && !planPrefill.debt ? { incomeLineId: planPrefill.incomeLine } : {}),
    ...(planPrefill.forMonth && (type === 'income' || type === 'transfer') ? { forMonth: planPrefill.forMonth } : {}),
  };

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    // The document id itself is the idempotency key (PRD-FIREBASE.md
    // section 7) — set() to transactions/{clientId} or transfers/{clientId}
    // directly, no separate ClientID field or retry-scan needed the way the
    // old Sheet's findFirstEmptyRow_ approach required.
    const clientId = crypto.randomUUID();
    const uid = getFirebaseAuth().currentUser?.uid;
    if (!uid) {
      setSubmitError('Not signed in.');
      setSubmitting(false);
      return;
    }
    // The one write helper: the date field as before, and the time it happened.
    const when = withTransactionTime(dateValue, timeValue, new Date(), timeZone);
    const date = when.date;
    const timeFields = { occurredAt: when.occurredAt, timeSource: when.timeSource };

    try {
      if (type === 'income' && incomeSubtype === 'debt_financing') {
        // Borrowed money is income for this month, and a cash debt to pay
        // back: createDebt credits the wallet with this income (tagged as
        // debt financing and linked to the new debt) in one transaction.
        const account = accounts.find((a) => a.id === fromAccountId);
        await createDebt(
          uid,
          {
            name: description.trim() || categoryName || 'Loan',
            description: '',
            debtType: 'cash',
            accountId: fromAccountId,
            principalAmount: Number(amountString),
            currency: account?.currency ?? ctx.base,
            priority: 'medium',
            startDate: date,
            notes: 'Recorded as income (debt financing).',
            credit: {
              transactionId: clientId,
              categoryId: category || linkedBucketItem?.categoryId || null,
              description,
              bucketItem: linkedBucketItem ? linkOf(linkedBucketItem) : null,
            },
          },
          ctx
        );
      } else if (linkedBucketItem?.incomeLine && !linkedBucketItem.legacyBucketId) {
        // An income line with no basket: received on the line itself.
        await recordHistoricEntry(
          {
            date,
            ...timeFields,
            type: 'Income',
            description,
            accountId: fromAccountId,
            categoryId: category,
            amount: Number(amountString),
            direction: 'Inflow',
            createdBy: uid,
            incomeSubtype,
            ...fundingFields,
            incomeLineId: linkedBucketItem.itemId,
          },
          paysFromUnaccounted || (canExplainUnjustifiedBalance && explainsUnjustifiedBalance),
          ctx
        );
      } else if (linkedBucketItem) {
        // An income line from an archived Income basket is received the way
        // past receipts were: on its old item (same id), so the basket's
        // history and the line's totals both count it.
        // A Fixed item's occurrence never closes the item (the write path
        // ignores fullyPaid for Fixed buckets); a Planned item closes once
        // what's paid covers its planned amount. A Transfer item records a
        // real transfer (recordBucketLineItemPayment's Transfer branch).
        await recordBucketLineItemPayment(
          uid,
          linkedBucketItem.legacyBucketId ?? linkedBucketItem.goalId,
          linkedBucketItem.itemId,
          Number(amountString),
          // Fully paid only when this clears what's still due on the line
          // this month (what was paid before counts), never on a part. A
          // line keeps coming in, so never.
          !linkedBucketItem.incomeLine && Number(amountString) >= (linkedEntry ? Math.max(0, linkedEntry.available - linkedEntry.actual) : linkedBucketItem.amount) - 0.5,
          {
            accountId: fromAccountId,
            categoryId: category || linkedBucketItem.categoryId || null,
            date,
            ...timeFields,
            description,
            categoryType: linkedBucketItem.isTransfer
              ? 'Transfer'
              : type === 'savings'
                ? 'Savings'
                : type === 'income'
                  ? 'Income'
                  : 'Expense',
            toAccountId: linkedBucketItem.isTransfer ? toAccountId : null,
            charges: linkedBucketItem.isTransfer ? Number(chargesString) || 0 : null,
            incomeSubtype: type === 'income' ? incomeSubtype : null,
            fromUnaccounted: paysFromUnaccounted || (canExplainUnjustifiedBalance && explainsUnjustifiedBalance),
            ...fundingFields,
            ...(linkedBucketItem.incomeLine ? { incomeLineId: linkedBucketItem.itemId } : {}),
          },
          ctx
        );
      } else if (isTransfer) {
        await createTransferWithAggregation({
          id: clientId,
          date,
          ...timeFields,
          description,
          fromAccountId,
          toAccountId,
          amount: Number(amountString),
          charges: Number(chargesString) || 0,
          kind: category,
          createdBy: uid,
          // "Record transfer" from a planned transfer: which income line it serves.
          fundingLineId: planPrefill.fundingLine,
          ...fundingFields,
        });
      } else if (isSavingsMoved) {
        await createTransferWithAggregation({
          id: clientId,
          date,
          ...timeFields,
          description,
          fromAccountId,
          toAccountId,
          amount: Number(amountString),
          charges: 0,
          kind: 'Wallet to savings',
          createdBy: uid,
          ...fundingFields,
          // Into a savings goal (11 Dec): counted by the goal for this month.
          ...(chosenGoal ? { goalId: chosenGoal.id, forMonth: dateMonthKey } : {}),
        });
      } else {
        const direction = type === 'income' ? 'Inflow' : 'Outflow';
        await recordHistoricEntry(
          {
            date,
            ...timeFields,
            type: CATEGORY_TYPE[type]!,
            description,
            accountId: fromAccountId,
            categoryId: category,
            amount: Number(amountString),
            direction,
            createdBy: uid,
            isFrozenSavings: isSavingsFrozen || undefined,
            incomeSubtype: type === 'income' ? incomeSubtype : null,
            ...fundingFields,
          },
          paysFromUnaccounted || (canExplainUnjustifiedBalance && explainsUnjustifiedBalance),
          ctx
        );
      }
      // Recording from a template moves it to the top of the picker.
      if (appliedTemplateId) await markTemplateUsed(uid, appliedTemplateId).catch(() => undefined);
      // "It came in" from a planned debt: the debt becomes active with what arrived.
      if (planPrefill.debt && type === 'income') {
        await markPlannedDebtReceived(uid, planPrefill.debt, { amount: Number(amountString), date, accountId: fromAccountId, incomeLineId: linkedBucketItem?.itemId ?? null });
        finish(`/debts/${planPrefill.debt}`);
        return;
      }
      finish('/home');
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not save this transaction.');
      setSubmitting(false);
    }
  }

  const canContinue =
    (step === 'type' && Boolean(type)) ||
    (step === 'category' && (category.length > 0 || Boolean(linkedBucketItem)) && description.trim().length > 0) ||
    (step === 'details' &&
      Number(amountString) > 0 &&
      hasSpendingAccount &&
      (!isEffectivelyTransferLike || (toAccountId.length > 0 && toAccountId !== fromAccountId))) ||
    (step === 'review' && !submitting);

  // The one-page form (the form standard): every field at once, so it can
  // save as soon as all of them are valid, whatever step the wizard is on.
  // Expenses go to a basket and an item, or explicitly "Not sure yet".
  const needsBasket = type === 'expense' && basketOptions.length > 0;
  const basketDone = !needsBasket || basketChoice === 'unsure' || Boolean(linkedBucketItem);
  const canSave =
    !submitting &&
    basketDone &&
    // Never more than the chosen income has left unplanned (owner, 7 Dec 2026).
    !paidFrom.problem &&
    // A basket item with no category records without one.
    (category.length > 0 || Boolean(linkedBucketItem)) &&
    description.trim().length > 0 &&
    Number(amountString) > 0 &&
    hasSpendingAccount &&
    (!isEffectivelyTransferLike || (toAccountId.length > 0 && toAccountId !== fromAccountId));

  function setAmount(text: string) {
    const clean = text.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 12);
    setAmountString(clean);
  }

  return {
    paidFrom,
    /** Leave the form (the one-page form has no steps to go back through). */
    close: () => navigateBack('/home'),
    canSave,
    setAmount,
    setFromAccountId,
    setToAccountId,
    step,
    type,
    incomeSubtype,
    setIncomeSubtype,
    savingsMode,
    chooseSavingsMode,
    isTransferLike: isEffectivelyTransferLike,
    category,
    categoryName,
    setCategory: chooseCategory,
    linkableBucketItems,
    linkedBucketItem,
    basketOptions,
    basketGroups,
    pickerSource,
    pickerLabel: pickerSource === 'goals' ? 'Savings goal' : 'Basket',
    itemLabel: pickerSource === 'incomeLines' ? 'Income' : 'Budget item',
    newChoice,
    emptyNote,
    chosenGoal,
    emptyChosen,
    transferMoveNote,
    newItem: {
      name: newItemName,
      setName: setNewItemName,
      amount: newItemAmount,
      setAmount: setNewItemAmount,
      amountPlaceholder: amountString,
      scope: newItemScope,
      setScope: setNewItemScope,
      scopes: scopeOptions(dateMonthKey),
      ready: newItemReady,
      adding: addingItem || Boolean(pendingLink),
      error: addItemError,
      add: addItemHere,
    },
    basketChoice,
    chooseBasket,
    itemOptions,
    itemGroups,
    linkedItemNote,
    canCreateBasket,
    newBasketCategories: categoriesForType,
    newBasketName,
    setNewBasketName,
    newBasketCategory: newBasketCategoryId,
    setNewBasketCategory,
    newBasketReady,
    creatingBasket,
    linkingNewBasket: Boolean(pendingLink),
    newBasketError,
    createBasketHere,
    needsBasket,
    /** "Leisure · Hangouts: 22,000 left of 30,000" */
    itemHelper: hint?.helper ?? (linkedBucketItem ? `${linkedBucketItem.bucketName} · ${linkedBucketItem.name}: ${formatMoney(String(linkedBucketItem.amount))} planned` : null),
    payFull,
    usePayFull: () => payFull && setAmountString(String(payFull)),
    /** "Hangouts will have 12,000 left." */
    itemImpact: hint ? hint.impact(amountTyped) : null,
    selectLinkedBucketItem,
    clearLinkedBucketItem,
    description,
    setDescription,
    amountString,
    templates: recentFirst(templates),
    applyTemplate,
    saveAsTemplate,
    appliedTemplateId,
    timeValue,
    setTimeValue,
    chargesString,
    setChargesString,
    feeFromSchedule: feeFromSchedule && scheduleFee > 0,
    fromAccount: accountName(fromAccountId),
    toAccount: accountName(toAccountId),
    date,
    dateValue,
    isExpense,
    categoriesForType: categoryOptions,
    /** Every category of the type, for the picker (planned ones marked). */
    allCategories: categoriesForType,
    plannedCategoryIds: budgetedCategoryIds,
    /** yyyy-MM of the date, for the category picker's group labels. */
    dateMonthKey,
    transferKindGroups,
    categoryNote,
    /** The money type a category added from the picker gets (none for transfers). */
    categoryKind: isTransfer ? null : (CATEGORY_TYPE[type] ?? null),
    pickCategory,
    hasBudgetedCategories,
    showUnplanned,
    setShowUnplanned: setUnplanned,
    /** Recorded outside this month's budget: every category is offered. */
    recordingUnplanned,
    budgetHref,
    accounts,
    spendableAccounts,
    /** Expense wallets, "Unaccounted money" included. */
    expenseAccounts,
    /** Transfer "from" wallets, "Unaccounted money" included. */
    transferFromAccounts,
    accountPickerFor,
    setAccountPickerFor,
    fromAccountId,
    toAccountId,
    canExplainUnjustifiedBalance,
    explainsUnjustifiedBalance,
    /** Spent straight from unaccounted money: no wallet field. */
    paysFromUnaccounted,
    setExplainsUnjustifiedBalance: (on: boolean) => setExplainsUnjustifiedBalance(on),
    /** What the entry's month's checks recorded as unaccounted, for the switch's hint. */
    monthUnaccounted: monthUnaccountedState,
    unjustifiedBalance,
    canContinue,
    selectType,
    chooseDate,
    chooseAccount,
    pressKey,
    goBack,
    goNext,
    handleConfirm,
    loading:
      accountsLoading ||
      categoriesLoading ||
      bucketItemsLoading ||
      (Boolean(prefillCategoryId) && (prefillCategoryLoading || !prefillApplied)) ||
      (Boolean(prefillTemplateId) && (prefillTemplateLoading || !templateApplied)),
    error: accountsError || categoriesError,
    submitting,
    submitError,
  };
}
