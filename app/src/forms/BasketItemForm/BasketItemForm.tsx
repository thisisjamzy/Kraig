'use client';

// New and edit basket item, on the form standard (FormFrame): a full-screen
// page on a phone, a side peek (or its own page) on wide screens. The
// basket page's logic (src/logic/bucketDetail) owns the fields and the
// save; this file only lays them out, in this order:
//   1. Name
//   2. Amount, then Kind (Payment, Allowance, Set aside) or, for income,
//      Comes in as (Lump sum, Trickle)
//   3. Category, then Need (each on its own row)
//   4. Priority
//   5. Repeats | Due day
//   6. Paid from (an account, any income, one income line, or savings)
//   7. More options: Description, Automation, Not before | Needed by,
//      Splittable, Shopping list
// then the Impact card and "Add basket item".
// A transfer basket's item moves money between two accounts instead: From |
// To in place of Paid from, and Amount | Charges.

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, X } from 'lucide-react';
import { useLogic, CUSTOM_FREQUENCIES, type ItemRepeat } from '@/src/logic/bucketDetail/useLogic';
import { NECESSITY_LABEL, NECESSITY_OPTIONS, PRIORITY_LEVELS } from '@/src/viewmodels/projects';
import { ScreenState } from '@/src/widgets/ScreenState/ScreenState';
import { Modal } from '@/src/widgets/Modal/Modal';
import { ConfirmDialog } from '@/src/widgets/ConfirmDialog/ConfirmDialog';
import { showToast } from '@/src/widgets/Toast/Toast';
import {
  FieldCard,
  FieldRow,
  FormFrame,
  MoreOptions,
  SegmentedField,
  SelectField,
  SwitchField,
  formFrameStyles as ff,
  useFormExits,
} from '@/src/widgets/FormFrame/FormFrame';
import type { Frequency, IncomeMode, ItemAutomation, ItemKind } from '@/src/shared/firestore/types';
import { INCOME_MODE_LABEL, ITEM_KINDS, ITEM_KIND_LABEL } from '@/src/shared/budget/itemKinds';

const KIND_HINT: Record<ItemKind, string> = {
  payment: 'A set amount due on a date.',
  allowance: 'Money for the period, spent bit by bit.',
  set_aside: 'Put away toward a target, month after month.',
};
const AVAILABLE_DAY_OPTIONS = Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `From the ${ordinal(i + 1)}` }));
import styles from './BasketItemForm.module.css';
import { useFundingLines } from '@/src/shared/hooks/useFundingLines';
import { PaidFromField } from '@/src/widgets/Funding/PaidFromField';
import { fundingOverLine } from '@/src/shared/budget/funding';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const money = (n: number) => Math.round(n).toLocaleString('en-US');

function ordinal(n: number) {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${tail}`;
}

const DAY_OPTIONS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: `${ordinal(i + 1)} of the month` }));
const REPEAT_OPTIONS: { value: ItemRepeat; label: string }[] = [
  { value: 'basket', label: 'Same as basket' },
  { value: 'none', label: "Doesn't repeat" },
  { value: 'Monthly', label: 'Monthly' },
  { value: 'Weekly', label: 'Weekly' },
  { value: 'Custom', label: 'Custom' },
];
const UNIT: Record<Frequency, [string, string]> = {
  Once: ['time', 'times'],
  Daily: ['day', 'days'],
  Weekly: ['week', 'weeks'],
  Monthly: ['month', 'months'],
  Quarterly: ['quarter', 'quarters'],
  Yearly: ['year', 'years'],
};
const AUTOMATION_OPTIONS: { value: ItemAutomation['mode']; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'remind', label: 'Remind me' },
  { value: 'prepare', label: 'Prepare it' },
];

function basketCadenceWord(cadence: string | null | undefined) {
  return cadence === 'Once' ? 'the basket, once' : cadence === 'Custom' ? "the basket's schedule" : `the basket's ${(cadence ?? 'monthly').toLowerCase()} cadence`;
}

function isoOf(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** "December 2026" */
function longMonth(month: string) {
  const [year, num] = month.split('-').map(Number);
  return `${MONTHS[num - 1]} ${year}`;
}

/** The month in view, the twelve after it and the twelve before (an item can start in a past month). */
function startOptions(around: string) {
  const [year, num] = around.split('-').map(Number);
  return Array.from({ length: 25 }, (_, i) => {
    const d = new Date(year, num - 1 + i - 12, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { value, label: longMonth(value) };
  });
}

export function BasketItemForm({ goalId, itemId, month }: { goalId: string; itemId?: string; month?: string }) {
  const router = useRouter();
  const v = useLogic(goalId, month);
  const funding = useFundingLines(v.formMonth);
  // What this item already takes from each line this month (it counts as planned), and whether its links fit.
  const fundingEntry = itemId ? funding.data.budget.items.find((i) => i.itemId === itemId) : undefined;
  const fundingCurrent = fundingEntry?.funding ?? [];
  const fundingOver = fundingEntry?.remainderOf || v.isIncomeItem ? null : fundingOverLine(v.itemFunding, Number(v.itemAmount) || 0, funding.lines, fundingCurrent);
  // The basket's page (the month view), not the older /baskets/<id> page.
  const basketHref = `/budget/basket/${goalId}${month ? `?month=${month}` : ''}`;
  const exits = useFormExits({ close: () => router.replace(basketHref) });

  // Seed the form once the item (if any) has loaded: during render, the
  // first time it can, then never again for this item.
  const seedKey = itemId ?? 'new';
  const [seededFor, setSeededFor] = useState<string | null>(null);
  const seeded = seededFor === seedKey;
  if (!seeded && !v.loading) {
    const item = itemId ? v.lineItems.find((entry) => entry.id === itemId) : null;
    if (!itemId || item) {
      if (item) v.openEditItem(item);
      else v.openAdd();
      setSeededFor(seedKey);
    }
  }

  // Delete for good: ask first (with what it touches), then one request.
  const [deleteAsk, setDeleteAsk] = useState<{ payments: number; budgetMoves: number } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteLock = useRef(false);
  const itemLabel = v.itemName.trim() || 'this item';

  async function askDelete() {
    if (!itemId || deleteLock.current) return;
    setDeleteError(null);
    try {
      setDeleteAsk(await v.lineItemLinks(itemId));
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not check this item.');
    }
  }

  async function confirmDelete() {
    if (!itemId || deleteLock.current) return;
    deleteLock.current = true;
    setDeleting(true);
    setDeleteError(null);
    try {
      await v.deleteLineItemPermanently(itemId);
      setDeleteAsk(null);
      showToast(`${itemLabel} deleted`);
      if (exits.inPeek) exits.done();
      else router.replace(basketHref);
    } catch (error) {
      setDeleteAsk(null);
      setDeleteError(error instanceof Error ? error.message : 'Could not delete this item.');
      deleteLock.current = false;
      setDeleting(false);
    }
  }

  const [subName, setSubName] = useState('');
  const [subAmount, setSubAmount] = useState('');

  const editing = Boolean(itemId);
  const fixed = v.isFixedBucket;
  const transfer = v.isTransferBucket;
  const currency = v.itemCurrency || v.bucket?.currency || '';
  const amount = Number(v.itemAmount) || 0;
  const accounts = v.accountOptionsForCategory(v.itemCategoryId);
  const monthly = v.itemRepeat === 'Monthly';
  const allowance = !v.isIncomeItem && !transfer && v.itemKind === 'allowance';
  const setAside = !v.isIncomeItem && !transfer && v.itemKind === 'set_aside';
  const trickle = v.isIncomeItem && v.itemIncomeMode === 'trickle';
  // Only payments and lump-sum income fall due on a date.
  const dateLabel = allowance || setAside || trickle ? 'Starts' : v.isIncomeItem ? 'Expected on' : 'Due date';
  const dueDay = v.itemDueDate ? new Date(`${v.itemDueDate}T00:00:00`).getDate() : null;

  function setDueDay(day: string) {
    if (!day) return v.setItemDueDate('');
    const now = new Date();
    v.setItemDueDate(isoOf(new Date(now.getFullYear(), now.getMonth(), Number(day))));
  }

  // Impact: what saving does to the plan, in one sentence.
  const first = v.itemDueDate ? new Date(`${v.itemDueDate}T00:00:00`) : new Date();
  const monthName = MONTHS[first.getMonth()];
  const when =
    v.itemRepeat === 'basket'
      ? `on ${basketCadenceWord(v.bucket?.cadence)}`
      : v.itemRepeat === 'none'
      ? v.itemDueDate
        ? `due ${first.getDate()} ${SHORT[first.getMonth()]}`
        : `for ${monthName}`
      : v.itemRepeat === 'Monthly'
        ? `for ${monthName} and every month after`
        : v.itemRepeat === 'Weekly'
          ? `every week from ${first.getDate()} ${SHORT[first.getMonth()]}`
          : `every ${v.itemInterval > 1 ? `${v.itemInterval} ` : ''}${UNIT[v.itemCustomFrequency][v.itemInterval > 1 ? 1 : 0]} from ${monthName}`;
  const basketName = v.bucket?.name ?? 'this basket';
  const impact =
    amount > 0
      ? editing
        ? `Sets ${v.itemName.trim() || 'this item'} to ${money(amount)} in ${basketName} ${when}.`
        : `Adds ${money(amount)} to ${basketName} ${when}.`
      : null;

  const paidFromGroups = [
    { label: 'Accounts', options: accounts.filter((a) => !v.savingsAccounts.some((s) => s.id === a.id)).map((a) => ({ value: `account:${a.id}`, label: a.name })) },
    { label: 'Savings', options: accounts.filter((a) => v.savingsAccounts.some((s) => s.id === a.id)).map((a) => ({ value: `account:${a.id}`, label: a.name })) },
    { label: 'Income', options: [{ value: 'any_income', label: 'Any income' }, ...v.incomeLineOptions.map((l) => ({ value: `income:${l.id}`, label: `When ${l.name} arrives` }))] },
  ];

  const consumed = v.itemSubItems.filter((s) => s.completed).reduce((sum, s) => sum + s.amount, 0);

  return (
    <FormFrame
      title={editing ? 'Edit basket item' : 'New basket item'}
      context={v.bucket ? `In ${v.bucket.name}` : undefined}
      onClose={exits.close}
      phoneHeader="watermark"
      impact={impact}
      primary={seeded ? { label: editing ? 'Save basket item' : 'Add basket item', disabled: !v.canSaveLineItem || Boolean(fundingOver), busy: v.savingItem } : null}
      onSubmit={() => v.handleAddLineItem(exits.inPeek ? exits.done : undefined)}
      error={v.itemError ?? deleteError}
      after={
        editing && seeded ? (
          <button type="button" className={styles.deleteForGood} onClick={() => void askDelete()} disabled={deleting}>
            {deleting ? 'Deleting…' : 'Delete basket item permanently'}
          </button>
        ) : undefined
      }
      overlays={
        deleteAsk ? (
          <ConfirmDialog
            title={`Delete ${itemLabel} for good?`}
            message={[
              `It goes from ${basketName} in every month, past and future. This can't be undone.`,
              deleteAsk.payments
                ? `${deleteAsk.payments} recorded ${deleteAsk.payments === 1 ? 'payment stays' : 'payments stay'} in your transactions, no longer linked to this item.`
                : null,
              deleteAsk.budgetMoves
                ? `Budget was moved into or out of it ${deleteAsk.budgetMoves} ${deleteAsk.budgetMoves === 1 ? 'time' : 'times'}: undo those moves first.`
                : null,
            ]
              .filter(Boolean)
              .join(' ')}
            confirmLabel={deleting ? 'Deleting…' : 'Delete permanently'}
            cancelLabel="Keep it"
            onConfirm={() => void confirmDelete()}
            onCancel={() => !deleting && setDeleteAsk(null)}
          />
        ) : v.scopeAsk ? (
          <Modal title={`Change ${itemLabel}`} onClose={() => void v.answerScope(null)}>
            <p className={ff.hint}>This item repeats. The amount, due day, kind or what pays for it changed: which months should take the change? Names and categories change everywhere.</p>
            <div className={styles.choiceButtons}>
              <button type="button" className={styles.choicePrimary} onClick={() => void v.answerScope('future')}>
                From {longMonth(v.scopeAsk.month)} onwards
              </button>
              <button type="button" className={styles.choiceSecondary} onClick={() => void v.answerScope('month')}>
                Just {longMonth(v.scopeAsk.month)}
              </button>
            </div>
            <p className={ff.hint}>Months before {longMonth(v.scopeAsk.month)} keep what they had.</p>
          </Modal>
        ) : v.recordedAsk ? (
          <Modal title="Also update this month's recorded payment?" onClose={() => void v.answerRecorded(false)}>
            <p className={ff.hint}>{v.recordedAsk.name} already has a payment recorded this month. It keeps its amount unless you update it.</p>
            <div className={styles.choiceButtons}>
              <button type="button" className={styles.choicePrimary} onClick={() => void v.answerRecorded(true)}>
                Update it
              </button>
              <button type="button" className={styles.choiceSecondary} onClick={() => void v.answerRecorded(false)}>
                Leave it
              </button>
            </div>
          </Modal>
        ) : null
      }
    >
      <ScreenState loading={v.loading} error={v.error} />
      {!v.loading && !v.error && seeded && (
        <>
          {!editing && (
            <SelectField
              label="Starts in"
              value={v.itemStartsIn}
              onChange={v.setItemStartsIn}
              options={startOptions(v.formMonth)}
            />
          )}

          <FieldCard label="Name">
            <input className={ff.input} value={v.itemName} onChange={(e) => v.setItemName(e.target.value)} placeholder="School fees" autoFocus={!editing} />
          </FieldCard>

          {transfer ? (
            <FieldRow>
              <FieldCard label={`Amount${currency ? ` (${currency})` : ''}`}>
                <input className={ff.input} inputMode="decimal" value={v.itemAmount} onChange={(e) => v.setItemAmount(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" />
              </FieldCard>
              <FieldCard label="Charges">
                <input className={ff.input} inputMode="decimal" value={v.itemCharges} onChange={(e) => v.setItemCharges(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" />
              </FieldCard>
            </FieldRow>
          ) : (
            <FieldRow>
              <FieldCard label="Amount">
                <input className={ff.input} inputMode="decimal" value={v.itemAmount} onChange={(e) => v.setItemAmount(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" />
              </FieldCard>
              <SelectField
                label="Currency"
                value={v.itemCurrency || v.bucket?.currency || ''}
                onChange={(code) => v.setItemCurrency(code === v.bucket?.currency ? '' : code)}
                options={v.currencyOptions.map((c) => ({ value: c.code, label: c.code === v.bucket?.currency ? `${c.code} (basket)` : c.code }))}
              />
            </FieldRow>
          )}

          {v.isIncomeItem ? (
            <SegmentedField
              label="Comes in as"
              value={v.itemIncomeMode}
              onChange={(next) => v.setItemIncomeMode(next as IncomeMode)}
              options={(['lump_sum', 'trickle'] as IncomeMode[]).map((m) => ({ value: m, label: INCOME_MODE_LABEL[m] }))}
              hint={trickle ? 'Small amounts over the period. The amount is the total expected.' : 'The expected amount on one date.'}
            />
          ) : (
            !transfer && (
              <SegmentedField
                label="Kind"
                value={v.itemKind}
                onChange={(next) => v.setItemKind(next as ItemKind)}
                options={ITEM_KINDS.map((k) => ({ value: k, label: ITEM_KIND_LABEL[k] }))}
                hint={KIND_HINT[v.itemKind]}
              />
            )
          )}

          {/* The money plan: expected income can be left out; a fixed cost can come out of a savings goal first. */}
          {v.isIncomeItem && (
            <SelectField
              label="Confidence"
              value={v.itemConfidence}
              onChange={(next) => v.setItemConfidence(next as '' | 'Confirmed' | 'Expected')}
              options={[
                { value: '', label: 'Automatic (earned income is confirmed)' },
                { value: 'Confirmed', label: 'Confirmed' },
                { value: 'Expected', label: 'Expected' },
              ]}
            />
          )}
          {fixed && !v.isIncomeItem && !transfer && v.savingsGoalOptions.length > 0 && (
            <SelectField label="Paid from goal" value={v.itemFundedBy} onChange={v.setItemFundedBy} options={[{ value: '', label: 'No, from the wallet' }, ...v.savingsGoalOptions]} />
          )}

          {/* Category and Need each on a row of their own. */}
          {v.hasNeed ? (
            <>
              <SelectField
                label="Category"
                value={v.itemCategoryId}
                onChange={v.setItemCategoryId}
                options={v.categoryOptions.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="Choose a category"
              />
              <SegmentedField
                label="Need"
                value={v.itemNecessity}
                onChange={v.setItemNecessity}
                options={NECESSITY_OPTIONS.map((n) => ({ value: n, label: NECESSITY_LABEL[n] }))}
              />
            </>
          ) : (
            <SelectField
              label={transfer ? 'Transfer type' : 'Category'}
              value={v.itemCategoryId}
              onChange={v.setItemCategoryId}
              options={v.categoryOptions.map((c) => ({ value: c.id, label: c.name }))}
              placeholder="Choose one"
            />
          )}

          {v.hasNeed && (
            <SegmentedField label="Priority" value={v.itemPriority} onChange={v.setItemPriority} options={PRIORITY_LEVELS.map((p) => ({ value: p, label: p }))} />
          )}

          <FieldRow>
            <SelectField
              label="Repeats"
              value={v.itemRepeat}
              onChange={(next) => v.setItemRepeat(next as ItemRepeat)}
              options={REPEAT_OPTIONS.filter((o) => (!fixed || o.value !== 'none') && (o.value !== 'basket' || v.basketHasCadence))}
            />
            {monthly && !allowance && !setAside && !trickle ? (
              <SelectField label="Due day" value={dueDay ? String(dueDay) : ''} onChange={setDueDay} options={DAY_OPTIONS} placeholder={fixed ? 'Choose a day' : 'No due day'} />
            ) : (
              <FieldCard label={dateLabel}>
                <input type="date" className={ff.input} value={v.itemDueDate} onChange={(e) => v.setItemDueDate(e.target.value)} />
              </FieldCard>
            )}
          </FieldRow>

          {allowance && (
            <SelectField label="Available" value={v.itemAvailableDay} onChange={v.setItemAvailableDay} options={AVAILABLE_DAY_OPTIONS} placeholder="From the start of the period" />
          )}

          {setAside && (
            <FieldRow>
              <FieldCard label={`Target${currency ? ` (${currency})` : ''}`}>
                <input className={ff.input} inputMode="decimal" value={v.itemTargetAmount} onChange={(e) => v.setItemTargetAmount(e.target.value)} placeholder="0" />
              </FieldCard>
              <FieldCard label="By">
                <input type="date" className={ff.input} value={v.itemTargetDate} onChange={(e) => v.setItemTargetDate(e.target.value)} />
              </FieldCard>
            </FieldRow>
          )}

          {v.itemRepeat === 'Custom' && (
            <FieldRow>
              <FieldCard label="Every">
                <input
                  className={ff.input}
                  inputMode="numeric"
                  value={String(v.itemInterval)}
                  onChange={(e) => v.setItemInterval(Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1))}
                />
              </FieldCard>
              <SelectField
                label="Unit"
                value={v.itemCustomFrequency}
                onChange={(next) => v.setItemCustomFrequency(next as Frequency)}
                options={CUSTOM_FREQUENCIES.map((f) => ({ value: f, label: UNIT[f][v.itemInterval > 1 ? 1 : 0] }))}
              />
            </FieldRow>
          )}

          {transfer ? (
            <FieldRow>
              <SelectField label="From" value={v.itemAccountId} onChange={v.setItemAccountId} options={accounts.map((a) => ({ value: a.id, label: a.name }))} placeholder="Choose" />
              <SelectField
                label="To"
                value={v.itemToAccountId}
                onChange={v.setItemToAccountId}
                options={accounts.filter((a) => a.id !== v.itemAccountId).map((a) => ({ value: a.id, label: a.name }))}
                placeholder="Choose"
              />
            </FieldRow>
          ) : (
            <SelectField label="Wallet" value={v.itemPaidFrom} onChange={v.setItemPaidFrom} groups={paidFromGroups} placeholder="Not set" />
          )}
          {/* Paid from income (brief "income links", 7 Dec 2026): which income lines pay for it. */}
          {!v.isIncomeItem && !funding.loading && (
            <PaidFromField
              key={seedKey}
              value={v.itemFunding}
              onChange={v.setItemFunding}
              lines={funding.lines}
              walletName={funding.walletName}
              current={fundingCurrent}
              exempt={Boolean(fundingEntry?.remainderOf)}
              accountId={transfer ? v.itemAccountId || null : v.itemPaidFrom.startsWith('account:') ? v.itemPaidFrom.slice(8) : null}
              planned={Number(v.itemAmount) || 0}
            />
          )}

          <MoreOptions defaultOpen={editing && Boolean(v.itemDescription || v.itemNotBefore || v.itemNeededBy || v.itemSplittable || v.itemSubItems.length)}>
            <FieldCard label="Description">
              <textarea className={ff.input} rows={3} value={v.itemDescription} onChange={(e) => v.setItemDescription(e.target.value)} placeholder="Notes for this item" />
            </FieldCard>
            {!transfer && (
              <SegmentedField
                label="Automation"
                value={v.itemAutomationMode}
                onChange={v.setItemAutomationMode}
                options={AUTOMATION_OPTIONS}
                hint={
                  v.itemAutomationMode === 'prepare'
                    ? 'Added to Ready to pay when it is due or its income arrives.'
                    : v.itemAutomationMode === 'remind'
                      ? 'A notification when it is due.'
                      : undefined
                }
              />
            )}
            <FieldRow>
              <FieldCard label="Not before">
                <input type="date" className={ff.input} value={v.itemNotBefore} onChange={(e) => v.setItemNotBefore(e.target.value)} />
              </FieldCard>
              <FieldCard label="Needed by">
                <input type="date" className={ff.input} value={v.itemNeededBy} onChange={(e) => v.setItemNeededBy(e.target.value)} />
              </FieldCard>
            </FieldRow>
            {/* Income that trickles in already arrives in parts: no second switch for it. */}
            {!trickle && <SwitchField label="Splittable" description="Can be paid in several parts." checked={v.itemSplittable} onChange={v.setItemSplittable} />}
            <div className={styles.list}>
              <span className={styles.listHead}>
                <span>Shopping list</span>
                {v.itemSubItems.length > 0 && (
                  <span>
                    {money(consumed)} of {money(amount)}
                  </span>
                )}
              </span>
              {v.itemSubItems.map((sub) => (
                <span key={sub.id} className={styles.subRow}>
                  <input type="checkbox" checked={sub.completed} onChange={() => v.toggleSubItemDraft(sub.id)} aria-label={`${sub.name} bought`} />
                  <span className={styles.subName} data-done={sub.completed || undefined}>
                    {sub.name}
                  </span>
                  <span className={styles.subAmount}>{money(sub.amount)}</span>
                  <button type="button" className={styles.subRemove} onClick={() => v.removeSubItem(sub.id)} aria-label={`Remove ${sub.name}`}>
                    <X size={14} strokeWidth={2.25} />
                  </button>
                </span>
              ))}
              <span className={styles.subAdd}>
                <input className={styles.subInput} value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Item" />
                <input className={styles.subInput} data-amount inputMode="decimal" value={subAmount} onChange={(e) => setSubAmount(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="Amount" />
                <button
                  type="button"
                  className={styles.subAddButton}
                  disabled={!subName.trim() || !(Number(subAmount) > 0)}
                  onClick={() => {
                    v.addSubItem(subName, Number(subAmount));
                    setSubName('');
                    setSubAmount('');
                  }}
                  aria-label="Add to the shopping list"
                >
                  <Plus size={16} strokeWidth={2.25} />
                </button>
              </span>
            </div>
          </MoreOptions>
        </>
      )}
    </FormFrame>
  );
}
