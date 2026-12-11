import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overflowRows, ringShare, splitParts, wholePercent } from '../app/src/viewmodels/budgetCard';

test('the sample month pills (brief 2.1)', () => {
  assert.equal(wholePercent(870_000, 985_000), 88); // planned
  assert.equal(wholePercent(402_000, 770_000), 52); // paid
  assert.equal(wholePercent(740_000, 985_000), 75); // received
  assert.equal(wholePercent(570_000, 1_600_000), 36); // saved
  assert.equal(wholePercent(330_000, 516_000), 64); // moved
});

test('a percentage short of the total never shows 100, and nothing over is capped', () => {
  assert.equal(wholePercent(999_999, 1_000_000), 99);
  assert.equal(wholePercent(1_200, 1_000), 100);
  assert.equal(wholePercent(5, 0), 0);
  assert.equal(ringShare(1_200, 1_000), 1);
  assert.equal(ringShare(0, 1_000), 0);
});

test('the split bar is largest first, three greys, then what is left', () => {
  const parts = splitParts(
    [
      { key: 'savings', name: 'Savings', amount: 100_000 },
      { key: 'spending', name: 'Spending', amount: 770_000 },
      { key: 'zero', name: 'Nothing', amount: 0 },
    ],
    { key: 'left', name: 'Not planned', amount: 115_000 }
  );
  assert.deepEqual(
    parts.map((p) => [p.key, p.tone]),
    [
      ['spending', 1],
      ['savings', 2],
      ['left', 4],
    ]
  );
  assert.equal(Math.round(parts.reduce((s, p) => s + p.share, 0) * 1000), 1000);
  const four = splitParts([1, 2, 3, 4].map((n) => ({ key: String(n), name: String(n), amount: n })));
  assert.deepEqual(
    four.map((p) => p.tone),
    [1, 2, 3, 3]
  );
});

test('lists show three rows, then See all', () => {
  assert.deepEqual(overflowRows([1, 2, 3]), { shown: [1, 2, 3], seeAll: null });
  assert.deepEqual(overflowRows([1, 2, 3, 4, 5]), { shown: [1, 2, 3], seeAll: 5 });
  assert.deepEqual(overflowRows([1, 2, 3, 4, 5], 4), { shown: [1, 2, 3, 4], seeAll: 5 });
});
