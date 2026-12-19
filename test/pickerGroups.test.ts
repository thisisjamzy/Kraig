// Brief 19 Dec 2026, Task 1: the month sorts the pickers, never hides a basket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basketNotPlannedNote, categoryNotPlannedNote, notPlannedNote, plannedGroups, pickerMonthName, searchGroups } from '../app/src/shared/budget/pickerGroups.ts';

const today = new Date(2026, 11, 19);
const baskets = [
  { id: 'a', name: 'Car', planned: false },
  { id: 'b', name: 'Food', planned: true },
  { id: 'c', name: 'Rent', planned: false },
  { id: 'd', name: 'School', planned: true },
];
const toOption = (b: (typeof baskets)[number]) => ({ value: b.id, label: b.name });

test('planned first, then the rest, each in its usual order, nothing dropped', () => {
  const groups = plannedGroups(baskets, '2026-12', (b) => b.planned, toOption, today);
  assert.deepEqual(groups.map((g) => g.label), ['Planned for December', 'Not planned for December']);
  assert.deepEqual(groups[0].options.map((o) => o.value), ['b', 'd']);
  assert.deepEqual(groups[1].options.map((o) => o.value), ['a', 'c']);
});

test('nothing planned: one group, every basket still listed', () => {
  const groups = plannedGroups(baskets, '2026-12', () => false, toOption, today);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].options.length, 4);
});

test('another year names the year', () => {
  assert.equal(pickerMonthName('2027-01', today), 'January 2027');
  assert.equal(pickerMonthName('2026-03', today), 'March');
});

test('search covers both groups and the tag', () => {
  const groups = plannedGroups(baskets, '2026-12', (b) => b.planned, (b) => ({ ...toOption(b), ...(b.id === 'c' ? { tag: 'Retired' } : {}) }), today);
  assert.deepEqual(searchGroups(groups, 'car').flatMap((g) => g.options.map((o) => o.value)), ['a']);
  assert.deepEqual(searchGroups(groups, 'retired').flatMap((g) => g.options.map((o) => o.value)), ['c']);
  assert.deepEqual(searchGroups(groups, 'oo').flatMap((g) => g.options.map((o) => o.value)), ['b', 'd']);
});

test('the notes, in UK English, with no em dash', () => {
  const item = notPlannedNote('Fuel', '2026-12', 'Car', today);
  assert.equal(item, 'Fuel is not planned for December. This will be recorded as unplanned spending in Car.');
  const basket = basketNotPlannedNote('Car', '2026-12', today);
  assert.equal(basket, 'Nothing in Car is planned for December. This will be recorded as unplanned spending in Car.');
  assert.ok(!/—/.test(item + basket));
});

test('the category note, when no basket is chosen', () => {
  assert.equal(categoryNotPlannedNote('Fuel', '2026-12', today), 'Fuel is not planned for December. This will be recorded as unplanned spending.');
});
