import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { advance, startState, pay, type InterestTerms } from '../app/src/viewmodels/debtInterest';
import { repaymentSchedule } from '../app/src/viewmodels/debtSchedule';
import { monthlyDrop, nextOnlyWords, planProjection, repayView, repaymentWords, repaymentsPage, schedulePage, soonerWords, upcomingWords, type RepaymentLike } from '../app/src/viewmodels/debtRepayments';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const terms: InterestTerms = { rate: 12, ratePeriod: 'year', method: 'compound', compounding: 'monthly', startDate: d(2026, 5, 28) };
const today = d(2026, 12, 8);
const plan = { amount: 75_000, interval: 'monthly' as const, nextPaymentDate: d(2026, 12, 28), isActive: true };

// The Afriland loan: 1,000,000 on 28 May, 75,000 a month from 28 Jun.
function afriland() {
  let s = startState(1_000_000, d(2026, 5, 28), terms);
  for (let m = 6; m <= 11; m++) s = pay(advance(s, d(2026, m, 28)), 75_000).state;
  return advance(s, today);
}

describe('Record a repayment (D05, D05b)', () => {
  it('chips and the interest line on the payment date', () => {
    const v = repayView({ state: afriland(), owed: false, who: 'Afriland', next: 75_000, amount: 75_000, date: d(2026, 12, 28), today }, fmt);
    assert.equal(v.chips[0].label, 'Next due 75,000');
    assert.match(v.chips[1].label, /^Everything left /);
    assert.match(v.line!.strong, /^Interest is worked out for you: [\d,]+00 of this covers interest and [\d,]+00 comes off the loan\.$/);
    assert.match(v.line!.rest!, / left after this\.$/);
    assert.equal(v.over, null);
  });

  it('received: everything left, half, and clearing it', () => {
    const s = startState(30_000, d(2026, 9, 2), null);
    const v = repayView({ state: s, owed: true, who: 'Paul', next: null, amount: 30_000, date: today, today }, fmt);
    assert.deepEqual(v.chips.map((c) => c.label), ['Everything left 30,000', 'Half 15,000']);
    assert.deepEqual(v.line, { strong: 'Paul will owe you nothing after this.', rest: 'The debt moves to Paid off.' });
    assert.equal(repayView({ state: s, owed: true, who: 'Paul', next: null, amount: 40_000, date: today, today }, fmt).over, 'That is 10,000 more than is owed to you.');
    assert.deepEqual(repayView({ state: s, owed: true, who: 'Paul', next: null, amount: 10_000, date: today, today }, fmt).line, { strong: '20,000 still to come after this.', rest: null });
  });
});

describe('Payment plan (D06, D06N)', () => {
  it('projection', () => {
    assert.match(planProjection(afriland(), plan, [], fmt)!, /^Paid off by Aug 2027\. 9 payments left, about [\d,]+00 interest still to pay\.$/);
    assert.equal(planProjection(afriland(), { ...plan, amount: 1_000 }, [], fmt), 'At this amount it is never paid off: the interest grows faster than the payments.');
  });
  it('only the next payment words', () => {
    assert.deepEqual(nextOnlyWords('Bank loan, Afriland', plan, d(2027, 1, 28), fmt), { lead: 'Bank loan, Afriland. Normally 75,000 on 28 Dec.', after: 'The plan carries on with 75,000 on 28 Jan.' });
  });
});

describe('Full schedule (D07, D07R, D07A)', () => {
  const state = afriland();
  const s = repaymentSchedule(640_000, plan, [], 600, state);
  const page = schedulePage(s, today, 'shrinking', monthlyDrop(640_000, today, s.paidOffOn), fmt);
  it('this month, next month, then Later with the run folded and the last paid off', () => {
    assert.deepEqual(page.groups.map((g) => g.label), ['December', 'January', 'Later']);
    assert.match(page.groups[0].rows[0].line, /^[\d,]+00 loan, [\d,]+00 interest\. [\d,]+00 after\.$/);
    const later = page.groups[2].rows;
    assert.equal(later.length, 2);
    assert.equal(later[0].date, '28 Feb to 28 Jul 2027');
    assert.equal(later[0].line, '6 payments of 75,000');
    assert.match(later[1].line, /^Last payment\. Paid off\./);
    assert.match(page.summary!, /^Down about [\d,]+00 a month$/);
    assert.match(page.footer!, /^About [\d,]+00 interest still to pay at this plan\.$/);
  });
  it('upcoming words and sooner', () => {
    const w = upcomingWords('Bank loan, Afriland', s.events[0], fmt);
    assert.equal(w.title, '75,000 on 28 Dec');
    assert.match(w.sub, /^Bank loan, Afriland\. [\d,]+00 off the loan, [\d,]+00 interest\.$/);
    assert.equal(soonerWords(d(2027, 8, 28), d(2027, 7, 28)), 'Pays it off about 1 month sooner');
    assert.equal(soonerWords(d(2027, 8, 28), d(2027, 8, 28)), null);
  });
});

describe('All repayments (D08, D08R)', () => {
  const r = (id: string, m: number, amount: number, wallet: string | null, toInterest = 0): RepaymentLike => ({ id, date: d(2026, m, 28), amount, toInterest, toPrincipal: amount - toInterest, wallet, transactionId: wallet ? `t${id}` : null, note: '' });
  const list = [r('1', 6, 30_000, 'MTN MoMo'), r('2', 7, 75_000, null), r('3', 8, 75_000, null), r('4', 9, 75_000, null), r('5', 10, 75_000, 'Afriland current account', 7_500), r('6', 11, 75_000, 'Afriland current account', 6_900)];
  it('two months on their own, then Earlier with the run and the first payment', () => {
    const p = repaymentsPage(list, false, today, fmt);
    assert.equal(p.summary, 'Repaid 405,000 in 6 payments: 390,600 off the loan, 14,400 interest.');
    assert.deepEqual(p.groups.map((g) => [g.label, g.total]), [['November', 75_000], ['October', 75_000], ['Earlier', 255_000]]);
    assert.equal(p.groups[0].rows[0].line, 'From Afriland current account. 6,900 interest.');
    assert.deepEqual(p.groups[2].rows.map((x) => [x.date, x.line]), [['28 Jul to 28 Sept'.replace('Sept', 'Sep'), '3 payments of 75,000'], ['28 Jun', 'First payment, from MTN MoMo']]);
  });
  it('one repayment and its delete line', () => {
    const w = repaymentWords(list[5], false, fmt);
    assert.equal(w.title, '75,000 on 28 Nov');
    assert.equal(w.sub, 'From Afriland current account. 68,100 off the loan, 6,900 interest. No note.');
    assert.equal(w.deleteLine, 'The balance goes back up by 75,000 and the expense in Afriland current account is removed.');
    assert.equal(repaymentWords(list[2], false, fmt).deleteLine, 'The balance goes back up by 75,000.');
  });
});
