import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  advance,
  debtStanding,
  firstYearInterest,
  interestWords,
  periodsSince,
  replayDebt,
  splitOn,
  startState,
  type InterestTerms,
} from '../app/src/viewmodels/debtInterest';
import { balanceOverTime, repaymentSchedule } from '../app/src/viewmodels/debtSchedule';
import { balanceOf, dayNumber } from '../app/src/viewmodels/debtInterest';
import { debtFigures, debtStateToday, interestTermsOf, stateFromStored } from '../app/src/shared/debt/interest';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

const compoundMonthly = (start: Date): InterestTerms => ({ rate: 12, ratePeriod: 'year', method: 'compound', compounding: 'monthly', startDate: start });

describe('periodsSince', () => {
  it('counts calendar months exactly, whatever their length', () => {
    assert.equal(periodsSince(d(2026, 1, 31), 'month', dayNumber(d(2026, 2, 28))), 1);
    assert.equal(periodsSince(d(2026, 5, 28), 'month', dayNumber(d(2026, 12, 28))), 7);
    assert.equal(periodsSince(d(2026, 1, 1), 'year', dayNumber(d(2026, 7, 2))), 182 / 365);
    assert.equal(periodsSince(d(2026, 1, 1), 'week', dayNumber(d(2026, 1, 15))), 2);
  });
});

describe('the design example (W2b)', () => {
  // 1,000,000 at 12 % a year compound monthly, 640,000 left on 8 Dec 2026,
  // 75,000 a month on the 28th.
  const terms = compoundMonthly(d(2026, 5, 28));
  const today = d(2026, 12, 8);
  // Where it stands on 8 Dec: the last compounding date was 28 Nov.
  const state = { ...startState(640_000, d(2026, 11, 28), terms), day: dayNumber(d(2026, 11, 28)), period: 6 };
  const now = advance(state, today);
  const plan = { amount: 75_000, interval: 'monthly' as const, nextPaymentDate: d(2026, 12, 28), isActive: true };
  const schedule = repaymentSchedule(0, plan, [], 600, now);

  it('owes 640,000 today: nothing more until the next compounding date', () => {
    assert.equal(now.principal + now.interestDue, 640_000);
  });
  it('charges 6,400 interest on 28 Dec', () => {
    const first = schedule.events[0];
    assert.equal(first.toInterest, 6_400);
    assert.equal(first.toPrincipal, 68_600);
    assert.equal(first.balanceAfter, 571_400);
  });
  it('ends with about 72,300 on 28 Aug 2027 and about 32,300 interest still to pay', () => {
    const last = schedule.events[schedule.events.length - 1];
    assert.equal(schedule.events.length, 9);
    assert.equal(dayNumber(last.date), dayNumber(d(2027, 8, 28)));
    assert.equal(Math.round(last.amount / 100) * 100, 72_300);
    assert.equal(Math.round(schedule.interestToPay / 100) * 100, 32_300);
    assert.equal(last.balanceAfter, 0);
    assert.equal(dayNumber(schedule.paidOffOn!), dayNumber(d(2027, 8, 28)));
  });
  it('every payment splits into interest and loan that add up to it', () => {
    for (const e of schedule.events) assert.equal(Math.round((e.toInterest + e.toPrincipal) * 100), Math.round(e.amount * 100));
  });
  it('shrinks', () => {
    const chart = balanceOverTime([], today, 640_000, schedule, true);
    assert.equal(chart.trend, 'shrinking');
    assert.equal(chart.plan[0].balance, 640_000);
    assert.equal(chart.plan[chart.plan.length - 1].balance, 0);
  });
});

describe('simple interest', () => {
  it('a year at 10 % a year on 100,000 is 10,000', () => {
    const terms: InterestTerms = { rate: 10, ratePeriod: 'year', method: 'simple', compounding: null, startDate: d(2026, 1, 1) };
    const s = debtStanding({ principalAmount: 100_000, startDate: d(2026, 1, 1), interest: terms }, [], d(2027, 1, 1));
    assert.equal(s.interestAccrued, 10_000);
    assert.equal(s.left, 110_000);
  });
  it('accrues on the loan only, never on unpaid interest', () => {
    const terms: InterestTerms = { rate: 2, ratePeriod: 'month', method: 'simple', compounding: null, startDate: d(2026, 1, 15) };
    const s = debtStanding({ principalAmount: 100_000, startDate: d(2026, 1, 15), interest: terms }, [], d(2026, 4, 15));
    assert.equal(s.interestAccrued, 6_000);
  });
  it('a repayment pays the interest first, then less loan earns interest', () => {
    const terms: InterestTerms = { rate: 2, ratePeriod: 'month', method: 'simple', compounding: null, startDate: d(2026, 1, 15) };
    const debt = { principalAmount: 100_000, startDate: d(2026, 1, 15), interest: terms };
    const r = replayDebt(debt, [{ id: 'a', date: d(2026, 2, 15), amount: 52_000 }], d(2026, 3, 15));
    assert.deepEqual(r.splits.get('a'), { toInterest: 2_000, toPrincipal: 50_000 });
    assert.equal(r.state.interestDue, 1_000);
    assert.equal(r.state.principal, 50_000);
  });
});

describe('compound monthly', () => {
  const terms = compoundMonthly(d(2026, 1, 10));
  const debt = { principalAmount: 1_000_000, startDate: d(2026, 1, 10), interest: terms };
  it('interest earns interest', () => {
    const s = debtStanding(debt, [], d(2026, 3, 10));
    // 10,000 then 1 % of 1,010,000.
    assert.equal(s.interestAccrued, 20_100);
  });
  it('nothing more is owed between compounding dates', () => {
    assert.equal(debtStanding(debt, [], d(2026, 2, 9)).interestAccrued, 0);
    assert.equal(debtStanding(debt, [], d(2026, 2, 10)).interestAccrued, 10_000);
  });
  it('a repayment in the middle of a period counts from its day', () => {
    // Half of 1,000,000 repaid on day 14 of a 28 day February.
    const t = compoundMonthly(d(2026, 2, 1));
    const r = replayDebt({ principalAmount: 1_000_000, startDate: d(2026, 2, 1), interest: t }, [{ id: 'a', date: d(2026, 2, 15), amount: 500_000 }], d(2026, 3, 1));
    assert.equal(r.state.interestAccrued, 7_500);
  });
});

describe('a repayment smaller than the interest due', () => {
  it('all goes to interest and the rest stays due', () => {
    const terms = compoundMonthly(d(2026, 1, 10));
    const debt = { principalAmount: 1_000_000, startDate: d(2026, 1, 10), interest: terms };
    const r = replayDebt(debt, [{ id: 'a', date: d(2026, 2, 10), amount: 4_000 }], d(2026, 2, 10));
    assert.deepEqual(r.splits.get('a'), { toInterest: 4_000, toPrincipal: 0 });
    assert.equal(r.state.interestDue, 6_000);
    assert.equal(r.state.principal, 1_000_000);
  });
  it('a plan that pays less than the interest never clears it and grows', () => {
    const terms = compoundMonthly(d(2026, 1, 10));
    const state = startState(1_000_000, d(2026, 1, 10), terms);
    const plan = { amount: 5_000, interval: 'monthly' as const, nextPaymentDate: d(2026, 2, 10), isActive: true };
    const schedule = repaymentSchedule(0, plan, [], 24, state);
    assert.equal(schedule.paidOffOn, null);
    assert.equal(balanceOverTime([], d(2026, 1, 10), 1_000_000, schedule, true).trend, 'growing');
  });
});

describe('an early full repayment', () => {
  it('"Everything left" pays the loan and the interest due, then nothing more accrues', () => {
    const terms = compoundMonthly(d(2026, 1, 10));
    const debt = { principalAmount: 1_000_000, startDate: d(2026, 1, 10), interest: terms };
    const state = replayDebt(debt, [], d(2026, 3, 1)).state;
    const schedule = repaymentSchedule(0, null, [{ id: 's', date: d(2026, 3, 20), amountMode: 'everything', amount: null, recorded: false }], 600, state);
    assert.equal(schedule.events[0].amount, 1_020_100);
    assert.equal(schedule.events[0].toInterest, 20_100);
    const after = replayDebt(debt, [{ id: 'a', date: d(2026, 3, 20), amount: 1_020_100 }], d(2027, 1, 1));
    assert.equal(after.state.principal + after.state.interestDue, 0);
    assert.equal(after.state.interestAccrued, 20_100);
  });
});

describe('a debt with no interest', () => {
  it('stands exactly as before: borrowed less repaid', () => {
    const debt = { principalAmount: 500_000, startDate: d(2026, 1, 1), interest: null };
    const r = replayDebt(debt, [{ id: 'a', date: d(2026, 2, 1), amount: 120_000 }, { id: 'b', date: d(2026, 3, 1), amount: 30_000 }], d(2027, 1, 1));
    assert.equal(r.state.principal + r.state.interestDue, 350_000);
    assert.equal(r.state.interestAccrued, 0);
    assert.deepEqual(r.splits.get('a'), { toInterest: 0, toPrincipal: 120_000 });
  });
  it('gives the same schedule with or without a state', () => {
    const plan = { amount: 75_000, interval: 'monthly' as const, nextPaymentDate: d(2026, 12, 28), isActive: true };
    const plain = repaymentSchedule(200_000, plan, []);
    const withState = repaymentSchedule(0, plan, [], 600, startState(200_000, d(2026, 12, 1), null));
    assert.deepEqual(withState.events.map((e) => [e.amount, e.balanceAfter]), plain.events.map((e) => [e.amount, e.balanceAfter]));
    assert.equal(plain.events[0].toPrincipal, 75_000);
    assert.equal(plain.interestToPay, 0);
  });
  it('a zero rate counts as no interest', () => {
    const terms: InterestTerms = { rate: 0, ratePeriod: 'year', method: 'simple', compounding: null, startDate: d(2026, 1, 1) };
    assert.equal(debtStanding({ principalAmount: 100, startDate: d(2026, 1, 1), interest: terms }, [], d(2030, 1, 1)).left, 100);
  });
});

describe('interest starts later than the debt', () => {
  it('a repayment before it goes all to the loan', () => {
    const terms: InterestTerms = { rate: 12, ratePeriod: 'year', method: 'compound', compounding: 'monthly', startDate: d(2026, 3, 1) };
    const r = replayDebt({ principalAmount: 100_000, startDate: d(2026, 1, 1), interest: terms }, [{ id: 'a', date: d(2026, 2, 1), amount: 50_000 }], d(2026, 4, 1));
    assert.deepEqual(r.splits.get('a'), { toInterest: 0, toPrincipal: 50_000 });
    assert.equal(r.state.interestAccrued, 500);
  });
});

describe('words and the live line', () => {
  it('first year interest', () => {
    assert.equal(firstYearInterest(1_000_000, { rate: 12, ratePeriod: 'year', method: 'simple', compounding: null, startDate: d(2026, 1, 1) }), 120_000);
    assert.equal(Math.round(firstYearInterest(1_000_000, compoundMonthly(d(2026, 1, 1)))), 126_825);
  });
  it('the Interest tile', () => {
    assert.deepEqual(interestWords(compoundMonthly(d(2026, 1, 1))), { rate: '12% a year', method: 'Compound', compounding: 'monthly' });
    assert.equal(interestWords(null).rate, 'None');
  });
  it('splitOn previews a payment', () => {
    const terms = compoundMonthly(d(2026, 1, 10));
    assert.deepEqual(splitOn(startState(1_000_000, d(2026, 1, 10), terms), d(2026, 2, 10), 75_000), { toInterest: 10_000, toPrincipal: 65_000 });
  });
});

describe('stored figures (src/shared/debt/interest.ts)', () => {
  const debt = { principalAmount: 1_000_000, startDate: d(2026, 5, 28), interest: { rate: 12, ratePeriod: 'year' as const, method: 'compound' as const, compounding: 'monthly' as const, startDate: d(2026, 5, 28) } };
  const repayments = [6, 7, 8, 9, 10, 11].map((m) => ({ id: `r${m}`, amount: 75_000, date: d(2026, m, 28), createdAt: d(2026, m, 28) }));

  it('recording a repayment stores its split, and leaving it out puts every figure back', () => {
    const before = debtFigures(debt, repayments, d(2026, 12, 8));
    const after = debtFigures(debt, [...repayments, { id: 'new', amount: 75_000, date: d(2026, 12, 28), createdAt: d(2026, 12, 28) }], d(2026, 12, 28));
    const split = after.splits.get('new')!;
    assert.equal(split.toInterest + split.toPrincipal, 75_000);
    assert.ok(split.toInterest > 0);
    assert.equal(after.figures.totalRepaid, before.figures.totalRepaid + 75_000);
    const undone = debtFigures(debt, repayments, d(2026, 12, 8));
    assert.deepEqual(undone.figures, before.figures);
  });

  it('a debt with no interest stores what it always did', () => {
    const plain = { principalAmount: 500_000, startDate: d(2026, 1, 1) };
    const { figures, splits } = debtFigures(plain, [{ id: 'a', amount: 200_000, date: d(2026, 2, 1) }], d(2026, 12, 8));
    assert.deepEqual(figures, { currentBalance: 300_000, totalRepaid: 200_000, interestAccrued: 0, interestPaid: 0, principalRepaid: 200_000 });
    assert.deepEqual(splits.get('a'), { toInterest: 0, toPrincipal: 200_000 });
  });

  it('a state rebuilt from stored figures matches the replay, across compounding dates', () => {
    const atWrite = debtFigures(debt, repayments, d(2026, 11, 28)).figures;
    const stored = { ...debt, ...atWrite, interestAsOf: d(2026, 11, 28) };
    const today = d(2027, 1, 8);
    const rebuilt = stateFromStored(stored, today);
    const replayed = debtStateToday(debt, repayments, today);
    assert.equal(balanceOf(rebuilt), balanceOf(replayed));
  });

  it('missing fields read as no interest', () => {
    assert.equal(interestTermsOf({ principalAmount: 1, startDate: d(2026, 1, 1) }), null);
    assert.equal(interestTermsOf({ principalAmount: 1, startDate: d(2026, 1, 1), interest: null }), null);
  });
});
