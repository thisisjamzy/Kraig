import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { itemLabel, selectedWords, selectorView, toggleSelected, type SelectableItem } from '../app/src/viewmodels/itemSelector';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

// The W3A example: 50,000 to assign.
const items: SelectableItem[] = [
  { id: 'fuel', bucketId: 't', bucketName: 'Transport', name: 'Fuel for deliveries', dueDate: d(2027, 1, 20), amount: 30_000 },
  { id: 'taxi', bucketId: 't', bucketName: 'Transport', name: 'Taxi to the market', dueDate: d(2027, 1, 31), amount: 20_000 },
  { id: 'elec', bucketId: 'u', bucketName: 'Utilities', name: 'Electricity', dueDate: d(2027, 1, 20), amount: 25_000 },
  { id: 'third', bucketId: 's', bucketName: 'Shop stock', name: 'Third order', dueDate: d(2027, 2, 9), amount: 150_000 },
  { id: 'second', bucketId: 's', bucketName: 'Shop stock', name: 'Second order', dueDate: d(2027, 1, 26), amount: 150_000, onThisLoan: true },
  { id: 'early', bucketId: 'u', bucketName: 'Utilities', name: 'Water', dueDate: d(2027, 1, 2), amount: 5_000 },
];

describe('item selector', () => {
  it('groups by basket, in the order the baskets first appear, and leaves out items due before the date', () => {
    const v = selectorView(items, { amount: 50_000, selected: [], dueFrom: d(2027, 1, 10) }, fmt);
    assert.deepEqual(v.groups.map((g) => g.bucketName), ['Transport', 'Utilities', 'Shop stock']);
    assert.ok(!v.groups.flatMap((g) => g.rows).some((r) => r.item.id === 'early'));
  });

  it('two items selected use 50,000 of 50,000', () => {
    const v = selectorView(items, { amount: 50_000, selected: ['fuel', 'taxi'], dueFrom: d(2027, 1, 10) }, fmt);
    assert.equal(v.selectedCount, 2);
    assert.equal(v.used, 50_000);
    assert.equal(v.left, 0);
  });

  it('an item bigger than what is left can be ticked and says how much it would cover', () => {
    const v = selectorView(items, { amount: 50_000, selected: [] }, fmt);
    const third = v.groups.flatMap((g) => g.rows).find((r) => r.item.id === 'third')!;
    assert.equal(third.disabled, false);
    assert.equal(third.note, 'Bigger than what is left: 50,000 would cover part of it');
    const after = selectorView(items, { amount: 50_000, selected: toggleSelected([], third) }, fmt);
    assert.equal(after.used, 50_000);
  });

  it('items already on this loan are greyed and cannot be ticked', () => {
    const v = selectorView(items, { amount: 50_000, selected: ['second'] }, fmt);
    const second = v.groups.flatMap((g) => g.rows).find((r) => r.item.id === 'second')!;
    assert.equal(second.disabled, true);
    assert.equal(second.note, 'Already paid for by this loan');
    assert.equal(v.selectedCount, 0);
    assert.deepEqual(toggleSelected([], second), []);
  });

  it('once nothing is left, unticked items cannot be ticked, ticked ones can be unticked', () => {
    const v = selectorView(items, { amount: 50_000, selected: ['fuel', 'taxi'] }, fmt);
    const rows = v.groups.flatMap((g) => g.rows);
    const elec = rows.find((r) => r.item.id === 'elec')!;
    assert.equal(elec.disabled, true);
    assert.equal(elec.note, 'Nothing left to assign');
    assert.deepEqual(toggleSelected(['fuel', 'taxi'], rows.find((r) => r.item.id === 'fuel')!), ['taxi']);
  });

  it('search matches the item or the basket', () => {
    assert.deepEqual(selectorView(items, { amount: 1, selected: [], query: 'shop' }, fmt).groups.map((g) => g.bucketName), ['Shop stock']);
    assert.equal(selectorView(items, { amount: 1, selected: [], query: 'taxi' }, fmt).groups[0].rows.length, 1);
    assert.equal(selectorView(items, { amount: 1, selected: [], query: 'nothing like it' }, fmt).empty, true);
  });

  it('words', () => {
    assert.equal(itemLabel(items[0]), 'Fuel for deliveries, due 20 Jan');
    assert.equal(itemLabel(items[0], false), 'Fuel for deliveries, 20 Jan');
    assert.equal(selectedWords(2), '2 items selected');
    assert.equal(selectedWords(1), '1 item selected');
  });
});
