// Add transaction's link picker by type (fix: income basket picker, 19 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  basketPickerGroups,
  emptyBaskets,
  emptyPickerNote,
  goalPicks,
  incomeGroups,
  incomePicks,
  moveNote,
  newChoiceFor,
  newItemSchedule,
  pickerSourceFor,
  scopeOptions,
  NO_ITEMS_TAG,
} from '../app/src/shared/budget/pickerSource';
import { plannedGroups } from '../app/src/shared/budget/pickerGroups';
import { expectedIn, type IncomeLineView } from '../app/src/viewmodels/incomeLines';

const today = new Date(2026, 11, 19);
const STREAMS = 'ac8b1739';

function line(id: string, name: string, extra: Partial<IncomeLineView>): IncomeLineView {
  return {
    id, name, kind: 'salary', mode: 'lump_sum', amount: 0, trickleEvery: null, trickleAmount: null, cadence: 'Monthly',
    expectedOn: new Date(2026, 7, 31), walletId: 'w1', currency: 'XAF', linkedExpenseId: null, legacy: false,
    legacyBucketId: null, archived: false, ...extra,
  };
}
const aims = line('42df', 'AIMS', { amount: 1_013_381, legacyBucketId: STREAMS });
const blvrd = line('0ffe', 'Blvrd', { mode: 'trickle', amount: 101_000, trickleEvery: 'day', trickleAmount: 5_050, expectedOn: new Date(2026, 8, 26), legacyBucketId: STREAMS });
const freelance = line('fr1', 'Freelance', { amount: 200_000, cadence: 'Once', expectedOn: new Date(2026, 5, 1) });
const names = new Map([[STREAMS, 'Income streams']]);

test('each type has one source', () => {
  assert.equal(pickerSourceFor('expense'), 'baskets');
  assert.equal(pickerSourceFor('income'), 'incomeLines');
  assert.equal(pickerSourceFor('savings'), 'goals');
  assert.equal(pickerSourceFor('transfer'), 'moves');
});

test('Income in December lists Income streams under Planned for December, with AIMS and Blvrd', () => {
  const picks = incomePicks([aims, blvrd, freelance], names, (l) => expectedIn(l, '2026-12'));
  const groups = plannedGroups(incomeGroups(picks), '2026-12', (g) => g.planned, (g) => ({ value: g.id, label: g.name }), today);
  assert.equal(groups[0].label, 'Planned for December');
  assert.deepEqual(groups[0].options.map((o) => o.label), ['Income streams']);
  assert.deepEqual(groups[1], { label: 'Not planned for December', options: [{ value: 'income:', label: 'Income' }] });
  const inStreams = picks.filter((p) => p.groupName === 'Income streams');
  assert.deepEqual(inStreams.map((p) => [p.name, p.planned, p.legacyBucketId]), [['AIMS', true, STREAMS], ['Blvrd', true, STREAMS]]);
});

test('archived lines and loan lines are left out; a line from an unknown basket goes under Income', () => {
  const picks = incomePicks([{ ...aims, archived: true }, line('debt:x', 'Loan', {}), line('o1', 'Old', { legacyBucketId: 'gone' })], names, () => 1);
  assert.deepEqual(picks.map((p) => [p.name, p.groupName]), [['Old', 'Income']]);
});

test('Savings lists live goals', () => {
  const goals = goalPicks([
    { id: 'g1', name: 'Rainy Day', walletId: 'sav', sources: [{}] },
    { id: 'g2', name: 'Car', walletId: 'sav', sources: [] },
    { id: 'g3', name: 'Old', walletId: 'sav', archived: true },
  ]);
  assert.deepEqual(goals.map((g) => [g.name, g.planned, g.value]), [['Car', false, 'goal:g2'], ['Rainy Day', true, 'goal:g1']]);
});

test('Transfer: a pair with a Money to move line says so', () => {
  const note = moveNote({ fromWalletId: 'a', toWalletId: 'b', total: 100_000, moved: 40_000 }, '2026-12', (id) => (id === 'a' ? 'MoMo' : 'Bank'), today);
  assert.equal(note, "Counts toward December's money to move from MoMo to Bank: 40,000 of 100,000 moved.");
});

test('an Expense basket with no items is listed last, muted, with No items yet', () => {
  const empty = emptyBaskets(
    [
      { id: 'b1', name: 'House', type: 'Expense' },
      { id: 'b2', name: 'Longterm Promo', type: 'Expense' },
      { id: 'b3', name: 'Rainy Day', type: 'Savings' },
      { id: 'b4', name: 'Archived', type: 'Expense', archived: true },
    ],
    new Set(['b1'])
  );
  const groups = basketPickerGroups([{ id: 'b1', name: 'House', planned: true }], empty, '2026-12', today);
  assert.deepEqual(groups.map((g) => g.label), ['Planned for December', 'No items yet']);
  assert.deepEqual(groups[1].options, [{ value: 'b2', label: 'Longterm Promo', tag: NO_ITEMS_TAG }]);
});

test('the inline step: Just December is a one-off, From December onwards repeats', () => {
  assert.deepEqual(scopeOptions('2026-12', today).map((o) => o.label), ['Just December', 'From December onwards']);
  assert.equal(newItemSchedule('month').recurrence.frequency, 'Once');
  assert.equal(newItemSchedule('future').recurrence.frequency, 'Monthly');
});

test('with nothing to pick the picker says why, and New matches the type', () => {
  assert.equal(emptyPickerNote('income'), 'No income baskets yet');
  assert.equal(emptyPickerNote('savings'), 'No savings goals yet');
  assert.deepEqual(newChoiceFor('income'), { label: '+ New income', href: '/budget/income/new' });
  assert.deepEqual(newChoiceFor('savings'), { label: '+ New goal', href: '/budget/savings/new' });
  assert.equal(newChoiceFor('transfer'), null);
});

// Archived baskets (follow-up, 19 Dec 2026).
import { basketMode, incomeLineHref, INCOME_HISTORY_NOTE } from '../app/src/viewmodels/basketDetail';

test('a live basket allows everything; an archived Expense basket is Unarchive only', () => {
  assert.equal(basketMode({ archived: false, type: 'Expense' }), 'live');
  assert.equal(basketMode(null), 'live');
  assert.equal(basketMode({ archived: true, type: 'Expense' }), 'archived');
  assert.equal(basketMode({ archived: true, type: 'Transfer' }), 'archived');
});

test('an archived Income basket is read-only history whose items open their income lines', () => {
  assert.equal(basketMode({ archived: true, type: 'Income' }), 'incomeHistory');
  assert.equal(INCOME_HISTORY_NOTE, 'Income now lives on income lines.');
  assert.equal(incomeLineHref('42df3640'), '/budget/income/42df3640');
});
