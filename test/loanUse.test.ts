// A planned loan after it came in: planned against spent (20 Dec 2026).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loanUse } from '../app/src/viewmodels/loanUse';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const item = (itemId: string, bucketId: string, planned: number, actual: number, share = planned) => ({ bucketId, bucketName: bucketId === 'b1' ? 'Rent' : 'School', itemId, name: itemId, planned, actual, share });

test('planned, spent and left, by basket, with what came in beyond the plan', () => {
  const v = loanUse({ received: 500_000, items: [item('rent', 'b1', 200_000, 200_000), item('fees', 'b2', 150_000, 50_000), item('books', 'b2', 50_000, 0)] }, fmt);
  assert.deepEqual([v.planned, v.spent, v.notPlanned], [400_000, 250_000, 100_000]);
  assert.deepEqual(v.tiles.map((t) => [t.label, t.value]), [['Planned', '400,000'], ['Spent', '250,000'], ['Left to spend', '150,000']]);
  assert.deepEqual(v.groups.map((g) => [g.name, g.planned, g.spent]), [['Rent', 200_000, 200_000], ['School', 200_000, 50_000]]);
  assert.deepEqual(v.groups[1].items.map((i) => i.line), ['50,000 of 150,000 paid', 'Not paid yet']);
  assert.equal(v.groups[0].items[0].line, 'Paid as planned');
});

test('an item the loan funds in part counts that part of what was paid', () => {
  const v = loanUse({ received: 100_000, items: [item('car', 'b1', 200_000, 100_000, 50_000)] }, fmt);
  assert.equal(v.spent, 25_000);
});

test('an item paid beyond its plan does not shrink what another still needs', () => {
  const v = loanUse({ received: 200_000, items: [item('fees', 'b2', 150_000, 50_000), item('books', 'b2', 50_000, 65_000)] }, fmt);
  assert.deepEqual([v.tiles[2].label, v.tiles[2].value, v.tiles[2].sub], ['Left to spend', '100,000', '15,000 over on 1 item']);
});

test('spending beyond the plan shows as over', () => {
  const v = loanUse({ received: 100_000, items: [item('rent', 'b1', 100_000, 120_000)] }, fmt);
  assert.equal(v.groups[0].items[0].line, '20,000 more than planned');
  assert.equal(v.groups[0].items[0].over, true);
  assert.deepEqual([v.tiles[2].label, v.tiles[2].value], ['Over plan', '20,000']);
});
