import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { interestPreview, interestRows, newDebtErrors, planDebtErrors, planPreview, sameInterest, walletLine } from '../app/src/viewmodels/debtFormWords';
import type { InterestTerms } from '../app/src/viewmodels/debtInterest';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const terms: InterestTerms = { rate: 12, ratePeriod: 'year', method: 'compound', compounding: 'monthly', startDate: d(2026, 5, 28) };

describe('debt form words', () => {
  it('interest step lines (D04-3, D04P-3)', () => {
    assert.equal(interestPreview(1_000_000, terms, 'taken', fmt), 'About 126,800 interest in the first year if nothing is repaid.');
    assert.equal(interestPreview(500_000, { ...terms, startDate: d(2027, 1, 10) }, 'planned', fmt), 'About 63,400 interest in the first year once it arrives.');
    assert.equal(interestPreview(1_000_000, null, 'taken', fmt), null);
  });

  it('paying back line (D04-4): paid off date and interest', () => {
    const plan = { amount: 75_000, interval: 'monthly' as const, nextPaymentDate: d(2026, 6, 28), isActive: true };
    const line = planPreview(1_000_000, d(2026, 5, 28), terms, plan, fmt);
    assert.match(line!, /^Paid off by [A-Z][a-z]{2} 20\d\d\. About [\d,]+00 interest in total\.$/);
    assert.equal(planPreview(1_000_000, d(2026, 5, 28), null, plan, fmt), 'Paid off by Jul 2027.');
    assert.equal(planPreview(1_000_000, d(2026, 5, 28), terms, { ...plan, amount: 5_000 }, fmt), 'At this amount it is never paid off: the interest grows faster than the payments.');
  });

  it('wallet line (D04-2)', () => {
    assert.equal(walletLine(1_000_000, 'Afriland current account', d(2026, 5, 28), fmt), '1,000,000 is recorded as Debt financing income on 28 May');
    assert.equal(walletLine(1_000_000, null, d(2026, 5, 28), fmt), null);
  });

  it('edit rows (D04E)', () => {
    assert.deepEqual(interestRows(terms), { rate: '12% a year', how: 'Compound, monthly, from 28 May 2026' });
    assert.deepEqual(interestRows({ ...terms, method: 'simple', compounding: null }), { rate: '12% a year', how: 'Simple, from 28 May 2026' });
    assert.equal(interestRows(null).rate, 'No interest');
  });

  it('same interest', () => {
    assert.equal(sameInterest(terms, { ...terms }), true);
    assert.equal(sameInterest(terms, { ...terms, rate: 10 }), false);
    assert.equal(sameInterest(null, null), true);
    assert.equal(sameInterest(null, terms), false);
  });

  it('step checks', () => {
    const base = { name: '', amount: '', cash: true, walletId: '', interestOn: true, rate: '', planOn: true, planAmount: '' };
    assert.deepEqual(Object.keys(newDebtErrors(1, base)), ['name', 'amount']);
    assert.deepEqual(Object.keys(newDebtErrors(2, base)), ['wallet']);
    assert.deepEqual(Object.keys(newDebtErrors(2, { ...base, cash: false })), []);
    assert.deepEqual(Object.keys(newDebtErrors(3, base)), ['rate']);
    assert.deepEqual(Object.keys(newDebtErrors(4, base)), ['planAmount']);
    assert.deepEqual(Object.keys(planDebtErrors(1, { name: 'x', amount: '5', date: '', interestOn: false, rate: '' })), ['date']);
  });
});
