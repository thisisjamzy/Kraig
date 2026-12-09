import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  andList,
  cameInLine,
  coverView,
  daysWords,
  paysForView,
  plannedHero,
  plannedRepaymentRows,
  restChoices,
  sameForAll,
  type FundedItem,
} from '../app/src/viewmodels/plannedDebtPage';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

const items: FundedItem[] = [
  { bucketId: 'rent', bucketName: 'Rent', itemId: 'jan', name: 'January rent', amount: 150_000, due: d(2027, 1, 15) },
  { bucketId: 'shop', bucketName: 'Shop stock', itemId: 'o1', name: 'First order', amount: 150_000, due: d(2027, 1, 12) },
  { bucketId: 'shop', bucketName: 'Shop stock', itemId: 'o2', name: 'Second order', amount: 150_000, due: d(2027, 1, 26) },
];

test('the hero reads as in D09', () => {
  const h = plannedHero(
    {
      expectedDate: d(2027, 1, 10),
      amount: 500_000,
      lender: 'Société Générale',
      wallet: 'SGC current account',
      confidence: 'likely',
      terms: { rate: 12, ratePeriod: 'year', method: 'compound', compounding: 'monthly', startDate: d(2027, 1, 10) },
      planned: true,
      today: d(2026, 12, 8),
    },
    fmt
  );
  assert.equal(h.day, '10 Jan');
  assert.equal(h.amount, '500,000 planned');
  assert.equal(h.from, 'From Société Générale, into SGC current account');
  assert.deepEqual(h.tiles[1], { label: 'Expected', value: '10 Jan', sub: 'in 33 days' });
  assert.deepEqual(h.tiles[2], { label: 'How sure', value: 'Likely', sub: 'In forecasts' });
  assert.equal(h.tiles[0].value, '12% a year');
});

test('pays for groups items by basket with one bar and what is not assigned', () => {
  const v = paysForView([items[1], items[2], items[0]], 500_000, fmt);
  assert.equal(v.line, '450,000 of 500,000 assigned');
  assert.equal(v.percent, '90%');
  assert.deepEqual(
    v.groups.map((g) => [g.name, g.total, g.tone]),
    [
      ['Shop stock', 300_000, 'purple'],
      ['Rent', 150_000, 'teal'],
    ]
  );
  assert.equal(v.groups[0].items[0].label, 'First order, due 12 Jan');
  assert.equal(v.notAssigned, 50_000);
  assert.equal(v.segments[0].share, 0.6);
});

test('planned repayments fold the equal ones after the first two', () => {
  const list = Array.from({ length: 11 }, (_, i) => ({ date: d(2027, 2 + i, 10), amount: 48_000 }));
  const rows = plannedRepaymentRows(list, fmt);
  assert.deepEqual(
    rows.map((r) => [r.date, r.sub, r.amount]),
    [
      ['10 Feb', 'First repayment', 48_000],
      ['10 Mar', 'Monthly', 48_000],
      ['10 Apr to 10 Dec', '9 more of 48,000', 432_000],
    ]
  );
});

test('outcome words', () => {
  assert.equal(
    cameInLine({ amount: 500_000, wallet: 'SGC current account', baskets: ['Shop stock', 'Rent'] }, fmt),
    'This records 500,000 as Debt financing income into SGC current account. Shop stock and Rent become ready to pay.'
  );
  assert.equal(andList(['A', 'B', 'C']), 'A, B and C');
  const c = coverView(items, new Set(['jan', 'o1']), 300_000, fmt);
  assert.equal(c.title, 'What does 300,000 cover?');
  assert.equal(c.sub, 'In priority order. Covered 300,000 of 300,000.');
  assert.equal(c.question, 'What happens to the rest (150,000)?');
  const choices = restChoices(c.restItems, d(2027, 1, 10), 'Salary', false);
  assert.equal(choices[0].sub, 'Shop stock, second order moves to February');
  assert.equal(choices[1].sub, 'Choose Salary or another line');
  assert.equal(restChoices(items, d(2027, 1, 10), 'Salary', true)[1].sub, 'Salary covers them instead');
  assert.equal(sameForAll(3), 'Same for all three');
  assert.equal(sameForAll(2), 'Same for both');
  assert.equal(daysWords(d(2026, 12, 5), d(2026, 12, 8)), '3 days ago');
});
