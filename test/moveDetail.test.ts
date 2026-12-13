// A month's move between two wallets (money planning 5.2, 5.3): B2, B15, B3.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleMonth } from '../app/src/viewmodels/moneyMonthSample';
import { moneyMonth } from '../app/src/viewmodels/moneyMonth';
import { chargeHint, forecastCharge, learnedRates, learnQuestion, moveDetail, resolutionAmount, resolutionChoices } from '../app/src/viewmodels/moveDetail';
import { chargeFor } from '../app/src/viewmodels/walletFees';

const NAMES: Record<string, string> = { sgc: 'SGC', uba: 'UBA', mtn: 'MTN MoMo', afl: 'Afriland savings' };
const TYPES: Record<string, string> = { sgc: 'Bank', uba: 'Bank', mtn: 'Mobile Money', afl: 'Savings Account' };
const BAL: Record<string, number> = { sgc: 180_000, uba: 12_000, mtn: 128_000, afl: 570_000 };
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

function setup() {
  const input = sampleMonth();
  const ctx = { input, month: moneyMonth(input), fmt, walletName: (id: string) => NAMES[id] ?? id };
  const wallets = { wallet: (id: string) => input.wallets.find((w) => w.id === id), balance: (id: string) => BAL[id] ?? null, walletType: (id: string) => TYPES[id] ?? null };
  return { input, ctx, wallets };
}

test('B2: Internet, MTN MoMo to UBA', () => {
  const { ctx, wallets } = setup();
  const d = moveDetail(ctx, 'mtn>uba', wallets)!;
  assert.equal(d.hero.label, 'Move to UBA by 12 Dec');
  assert.equal(d.hero.figure, 50_000);
  assert.equal(d.hero.line, 'So Internet (Monthly bills) can be paid from UBA on time.');
  assert.deepEqual(d.hero.pills, ['Not moved yet', 'Forecast charge 604']);
  assert.deepEqual(d.ways.map((w) => [w.title, w.detail, w.fee, w.cheapest]), [
    ['Cash out, then deposit', 'MTN agent, then a UBA branch, same day', 604, true],
    ['MTN MoMo to UBA directly', 'No fee known yet. Enter it once.', null, false],
  ]);
  assert.deepEqual(d.from, { name: 'From', detail: 'MTN MoMo has 128,000', amount: 50_000 });
  assert.deepEqual(d.after, { name: 'After the move', detail: 'UBA will have 62,000, Internet is covered', amount: 62_000 });
});

test('B15: the forecast and what the charge teaches', () => {
  const { input } = setup();
  const mtn = input.wallets.find((w) => w.id === 'mtn');
  const uba = input.wallets.find((w) => w.id === 'uba');
  assert.equal(forecastCharge(mtn, uba, 50_000, 'cash'), 604);
  assert.equal(chargeHint(604, fmt), 'Forecast was 604. Dreda learns from what you enter.');
  assert.equal(forecastCharge(mtn, uba, 50_000, 'direct'), null);
  assert.equal(learnedRates(mtn, uba, 50_000, 604, 'cash'), null);
  const learned = learnedRates(mtn, uba, 50_000, 1_250, 'direct')!;
  assert.equal(learned.kind, 'toBank');
  assert.equal(chargeFor(learned.rates, 'toBank', 50_000).fee, 1_250);
  assert.equal(learned.rates.source, 'user');
  assert.equal(learnQuestion(1_250, 'MTN MoMo', learned.kind, fmt), 'Use 1,250 for MTN MoMo transfers to banks of this size from now on?');
  const sgc = input.wallets.find((w) => w.id === 'sgc');
  assert.equal(learnedRates(sgc, uba, 50_000, 400, 'direct'), null);
});

test('B3: SGC to UBA, TV subscription', () => {
  const { ctx, wallets } = setup();
  const d = moveDetail(ctx, 'sgc>uba', wallets)!;
  assert.equal(d.lead, 'SGC to UBA, 366,000 for Monthly bills.');
  assert.equal(resolutionChoices(ctx, d.move, ['tv'])[0].title, 'Paid straight from SGC');
  assert.equal(resolutionChoices(ctx, d.move, ['tv'])[0].detail, 'TV subscription was paid by card from SGC, where the money already was.');
  assert.equal(resolutionAmount(d.move, ['tv']), 54_000);
});
