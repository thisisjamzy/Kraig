import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandCharge, chargeFor, feeFor, moveKind, ratesOf, waysToMove, type FeeWallet } from '../app/src/viewmodels/walletFees';
import { cameroonRates } from '../app/src/shared/fees/cameroonRates';
import type { FeeSchedule } from '../app/src/shared/firestore/types';

const mtn: FeeWallet = { id: 'mtn', type: 'Mobile Money', feeRates: cameroonRates('mtn_momo') };
const mtn2: FeeWallet = { id: 'mtn2', type: 'Mobile Money', feeRates: cameroonRates('mtn_momo') };
const orange: FeeWallet = { id: 'om', type: 'Mobile Money', feeRates: cameroonRates('orange_money') };
const cash: FeeWallet = { id: 'cash', type: 'Cash' };
const sgc: FeeWallet = { id: 'sgc', type: 'Bank', feeRates: { ...cameroonRates('bank', 'SGC'), otherProvider: [{ min: 0, max: null, fixed: 400 }], source: 'user' } };
const uba: FeeWallet = { id: 'uba', type: 'Bank', feeRates: cameroonRates('bank', 'UBA') };
const afriland: FeeWallet = { id: 'afl', type: 'Savings Account', feeRates: cameroonRates('bank', 'Afriland') };

test('A6: MTN withdrawals and transfers', () => {
  assert.equal(feeFor(mtn, cash, 3_000).fee, 54);
  assert.equal(feeFor(mtn, cash, 10_000).fee, 124);
  assert.equal(feeFor(mtn, cash, 100_000).fee, 1_204);
  assert.equal(feeFor(mtn, cash, 400_000).fee, 4_004);
  assert.equal(feeFor(mtn, mtn2, 20_000).fee, 44);
});

test('A6: limits split a move into operations and days', () => {
  assert.deepEqual(feeFor(mtn, cash, 900_000), { fee: 8_008, operations: 2, days: 2, known: true });
  assert.deepEqual(feeFor(mtn, cash, 600_000), { fee: 7_208, operations: 2, days: 1, known: true });
});

test('A6: Orange withdrawals', () => {
  assert.equal(feeFor(orange, cash, 10_000).fee, 154);
  assert.equal(feeFor(orange, cash, 300_000).fee, 4_004);
});

test('A1 and A6: bank to MoMo 210,000 goes through cash (4) rather than direct (4,998)', () => {
  const { ways, chosen } = waysToMove(uba, mtn, 210_000);
  assert.deepEqual(
    ways.map((w) => [w.way, w.fee, w.known]),
    [
      ['cash', 4, true],
      ['direct', 4_998, true],
    ]
  );
  assert.equal(chosen?.way, 'cash');
  assert.equal(waysToMove(uba, mtn, 210_000, 'direct').chosen?.way, 'direct');
});

test('the sample month charges (2.1) come from the table', () => {
  // SGC to UBA: direct is the user's 400, through cash 4.
  assert.deepEqual(
    waysToMove(sgc, uba, 96_000).ways.map((w) => [w.way, w.fee]),
    [
      ['cash', 4],
      ['direct', 400],
    ]
  );
  // MTN MoMo to UBA: no direct default; through cash 604.
  const momo = waysToMove(mtn, uba, 50_000);
  assert.equal(momo.chosen?.way, 'cash');
  assert.equal(momo.chosen?.fee, 604);
  assert.equal(momo.ways.find((w) => w.way === 'direct')?.known, false);
  assert.equal(waysToMove(sgc, afriland, 40_000).chosen?.fee, 4);
});

test('move kinds', () => {
  assert.equal(moveKind(sgc, uba), 'otherProvider');
  assert.equal(moveKind(uba, { feeRates: cameroonRates('bank', 'uba ') }), 'sameProvider');
  assert.equal(moveKind(mtn, uba), 'toBank');
  assert.equal(moveKind(uba, mtn), 'toMobile');
  assert.equal(moveKind(mtn, cash), 'withdrawal');
  assert.equal(moveKind(cash, uba), 'deposit');
  assert.equal(moveKind(mtn, uba, 'payment'), 'payment');
});

test('a missing list is not known; an empty list is free', () => {
  assert.equal(bandCharge(undefined, 1_000), null);
  assert.equal(bandCharge([], 1_000), 0);
  assert.equal(chargeFor(null, 'withdrawal', 1_000).known, false);
});

test('test 11: old fee schedules give the same fee as before', () => {
  const schedule: FeeSchedule = {
    appliesTo: ['transfer', 'withdrawal'],
    bands: [
      { min: 0, max: 10_000, fee: 100, kind: 'fixed' },
      { min: 10_000, max: null, fee: 1.5, kind: 'percent' },
    ],
  };
  const old = { feeSchedule: schedule };
  assert.equal(feeFor(old, 5_000, 'withdrawal'), 100);
  assert.equal(feeFor(old, 20_000, 'transfer'), 300);
  assert.equal(feeFor(old, 20_000, 'payment'), 0);
  // Read through the new model, the same figures.
  const rates = ratesOf(old)!;
  assert.equal(bandCharge(rates.withdrawal, 5_000), 100);
  assert.equal(bandCharge(rates.sameProvider, 20_000), 300);
  assert.equal(rates.payment, undefined);
});
