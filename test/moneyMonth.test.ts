import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moneyMonth, type MonthItem } from '../app/src/viewmodels/moneyMonth';
import { sampleMonth } from '../app/src/viewmodels/moneyMonthSample';

test('test 7: the sample month gives the screens\' figures', () => {
  const m = moneyMonth(sampleMonth());
  assert.deepEqual(m.expenses, { planned: 770_000, paid: 402_000, toGo: 368_000, percent: 52, next7Days: 208_000, overdue: 0, needsMove: 146_000 });
  const { perLine, ...income } = m.income;
  assert.deepEqual(income, { expected: 985_000, received: 740_000, toCome: 245_000, percent: 75, planned: 870_000, notPlanned: 115_000 });
  assert.deepEqual(
    perLine.map((l) => [l.name, l.planned]),
    [
      ['Salary', 520_000],
      ['Shop sales', 300_000],
      ['Client payment', 50_000],
      ['Treasury bond coupon', 0],
    ]
  );
  assert.equal(m.savings.saved, 570_000);
  assert.equal(m.savings.target, 1_600_000);
  assert.equal(m.savings.percent, 36);
  assert.equal(m.savings.plannedThisMonth, 100_000);
  assert.equal(m.savings.fromLoans, 200_000);
  const { moves, ...transfers } = m.transfers;
  assert.deepEqual(transfers, { total: 516_000, moved: 330_000, toGo: 186_000, percent: 64, chargesDue: 612, chargesPaid: 404, paidOtherWay: 54_000 });
  assert.deepEqual(
    moves.map((mv) => [mv.fromWalletId, mv.toWalletId, mv.total, mv.moved, mv.toGo, mv.chosen?.way, mv.chargeDue]),
    [
      ['mtn', 'uba', 50_000, 0, 50_000, 'cash', 604],
      ['sgc', 'uba', 366_000, 270_000, 96_000, 'cash', 4],
      ['sgc', 'afl', 100_000, 60_000, 40_000, 'cash', 4],
    ]
  );
  assert.deepEqual(
    moves.map((mv) => mv.needBy?.getDate()),
    [12, 15, 31]
  );
  // MTN MoMo to a bank has no default direct rate.
  assert.equal(moves[0].ways.find((w) => w.way === 'direct')?.known, false);
  // SGC to UBA direct is the user's 400.
  assert.equal(moves[1].ways.find((w) => w.way === 'direct')?.fee, 400);
});

test('the 30 Nov move counts for December only through forMonth', () => {
  const input = sampleMonth();
  input.recordedMoves[0] = { ...input.recordedMoves[0], forMonth: null };
  const m = moneyMonth(input);
  assert.equal(m.transfers.moved, 60_000);
});

test('test 12: next 7 days takes today + 6, not today + 7, and never an allowance', () => {
  const input = sampleMonth();
  const item = (id: string, day: number, allowance = false): MonthItem => ({ id, name: id, basketId: 'b', basketName: 'B', planned: 1_000, paid: 0, walletId: 'uba', due: new Date(2026, 11, day), allowance, funding: [] });
  input.items = [item('today', 9), item('plus6', 15), item('plus7', 16), item('allowance', 10, true), { ...item('paid', 11), paid: 1_000 }];
  const m = moneyMonth(input);
  assert.equal(m.expenses.next7Days, 2_000);
  input.items.push(item('late', 8));
  assert.equal(moneyMonth(input).expenses.overdue, 1_000);
});
