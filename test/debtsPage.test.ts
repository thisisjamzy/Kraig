import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { closedRows, debtsPage, percentOf, sortedRows, tabSummary, upcomingRepayments, type DebtFigures } from '../app/src/viewmodels/debtsPage';
import { debtDetailPage, toHundred, type DetailInput } from '../app/src/viewmodels/debtDetailPage';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const today = d(2026, 12, 8);

const base = (over: Partial<DebtFigures>): DebtFigures => ({
  id: 'x',
  name: 'Debt',
  lender: '',
  direction: 'owe',
  status: 'active',
  principal: 100_000,
  left: 100_000,
  totalRepaid: 0,
  principalRepaid: 0,
  next: null,
  upcoming: [],
  paidOffAt: null,
  settledAt: null,
  expectedAmount: 0,
  expectedDate: null,
  paysForBaskets: 0,
  ...over,
});

// The D01 example.
const debts: DebtFigures[] = [
  base({ id: 'bank', name: 'Bank loan, Afriland', lender: 'Afriland', principal: 1_000_000, left: 640_000, totalRepaid: 405_000, principalRepaid: 360_000, next: { amount: 75_000, date: d(2026, 12, 28) }, upcoming: [{ date: d(2026, 12, 28), amount: 75_000, from: 'Afriland current account', last: false }] }),
  base({ id: 'phone', name: 'Phone on credit', principal: 100_000, left: 65_000, totalRepaid: 35_000, principalRepaid: 35_000, next: { amount: 20_000, date: d(2026, 12, 1) }, upcoming: [{ date: d(2026, 12, 1), amount: 20_000, from: null, last: false }, { date: d(2027, 2, 1), amount: 25_000, from: null, last: true }] }),
  base({ id: 'family', name: 'Family loan, Uncle Peter', principal: 100_000, left: 80_000, totalRepaid: 40_000, principalRepaid: 20_000 }),
  base({ id: 'paul', name: 'Paul', direction: 'owed', principal: 50_000, left: 30_000, totalRepaid: 20_000, principalRepaid: 20_000, next: { amount: 30_000, date: d(2026, 12, 15) } }),
  base({ id: 'marie', name: 'Marie', direction: 'owed', principal: 45_000, left: 45_000 }),
  base({ id: 'sgc', name: 'Loan from SGC', status: 'planned', left: 0, expectedAmount: 500_000, expectedDate: d(2027, 1, 10), paysForBaskets: 2 }),
  base({ id: 'old', name: 'Old loan', left: 0, totalRepaid: 300_000, principalRepaid: 300_000, paidOffAt: d(2026, 6, 1) }),
  base({ id: 'tv', name: 'TV', status: 'cancelled', left: 0, settledAt: d(2026, 12, 5) }),
  base({ id: 'nh', name: 'Car loan', status: 'not_happened', left: 0, expectedAmount: 2_000_000, expectedDate: d(2026, 11, 1) }),
];

describe('Debts list (D01)', () => {
  const page = debtsPage(debts, today, fmt);

  it('the summary: owe, paid of total, the share and the next payment', () => {
    assert.equal(page.summary.owe, 785_000);
    assert.equal(page.summary.paid, 480_000);
    assert.equal(page.summary.total, 1_265_000);
    assert.equal(page.summary.percent, 38);
    assert.equal(page.summary.next?.to, 'Afriland');
    assert.deepEqual(page.summary.owed, { amount: 75_000, people: 2 });
  });

  it('the closed rows card counts', () => {
    assert.deepEqual(page.closed, { paidOff: 1, settled: 1, notHappened: 1 });
  });

  it('rows: next payment first, grey lines, overdue only turns the ring amber', () => {
    const owe = page.tabs.owe;
    assert.deepEqual(owe.map((r) => r.id), ['phone', 'bank', 'family']);
    assert.equal(owe[0].line, '20,000 due since 1 Dec');
    assert.equal(owe[0].ring.state, 'overdue');
    assert.equal(owe[1].line, 'Next 75,000 on 28 Dec');
    assert.equal(owe[1].ring.state, 'active');
    assert.equal(owe[1].ring.share, 0.36);
    assert.equal(owe[2].line, 'No plan yet');
    assert.equal(owe[2].unit, 'left');
  });

  it('owed to you and planned rows', () => {
    assert.deepEqual(page.tabs.owed.map((r) => [r.line, r.unit]), [['Due back 15 Dec', 'to come'], ['No date set', 'to come']]);
    const sgc = page.tabs.planned[0];
    assert.equal(sgc.line, 'Expected 10 Jan · pays for 2 baskets');
    assert.equal(sgc.unit, 'expected');
    assert.equal(sgc.ring.state, 'planned');
  });

  it('empty only with no debts at all', () => {
    assert.equal(page.empty, false);
    assert.equal(debtsPage([], today, fmt).empty, true);
  });

  it('See all sorts and sums', () => {
    assert.deepEqual(sortedRows(page.tabs.owe, 'amount').map((r) => r.id), ['bank', 'family', 'phone']);
    assert.deepEqual(sortedRows(page.tabs.owe, 'name').map((r) => r.id), ['bank', 'family', 'phone']);
    assert.equal(tabSummary('owe', page.tabs.owe, fmt), '3 debts, 785,000 left');
  });

  it('closed lists', () => {
    assert.equal(closedRows(debts, 'paid')[0].line, 'Paid off on 1 Jun');
    assert.equal(closedRows(debts, 'settled')[0].line, 'Cancelled on 5 Dec');
    assert.equal(closedRows(debts, 'not_happened')[0].line, 'Was expected 1 Nov');
  });

  it('percentages never say 100 while something is left', () => {
    assert.equal(percentOf(0.999, 5), 99);
    assert.equal(percentOf(0.001, 5), 1);
    assert.equal(percentOf(1, 0), 100);
  });
});

describe('Upcoming repayments (D16)', () => {
  it('groups by month with totals, overdue first in this month', () => {
    const months = upcomingRepayments(debts, today);
    assert.deepEqual(months.map((m) => [m.label, m.total]), [['December', 95_000], ['February 2027', 25_000]]);
    assert.equal(months[0].rows[0].line, 'Overdue since 1 Dec');
    assert.equal(months[0].rows[1].line, '28 Dec · from Afriland current account');
    assert.equal(months[1].rows[0].line, '1 Feb 2027'.slice(0, 5) + ' · last payment');
  });
});

const detail = (over: Partial<DetailInput>): DetailInput => ({
  name: 'Bank loan, Afriland',
  lender: 'Afriland First Bank',
  direction: 'owe',
  status: 'active',
  principal: 1_000_000,
  startDate: d(2026, 5, 28),
  interest: { rate: '12% a year', method: 'Compound', startDate: d(2026, 5, 28) },
  standing: { left: 640_000, interestAccrued: 45_000, interestPaid: 45_000, principalRepaid: 360_000, totalRepaid: 405_000 },
  hasPlan: true,
  events: [
    { key: 'a', date: d(2026, 12, 28), amount: 75_000, toInterest: 6_400, toPrincipal: 68_600, everything: false, scheduledId: null },
    { key: 'b', date: d(2027, 1, 28), amount: 75_000, toInterest: 5_714, toPrincipal: 69_286, everything: false, scheduledId: null },
    { key: 'c', date: d(2027, 2, 28), amount: 75_000, toInterest: 5_021.14, toPrincipal: 69_978.86, everything: false, scheduledId: null },
    { key: 'd', date: d(2027, 3, 28), amount: 75_000, toInterest: 4_321, toPrincipal: 70_679, everything: false, scheduledId: null },
  ],
  paidOffOn: d(2027, 8, 28),
  paidOffAt: null,
  settled: null,
  repayments: [
    { id: 'r6', date: d(2026, 11, 28), amount: 75_000, wallet: 'Afriland current account', transactionId: 't6' },
    { id: 'r5', date: d(2026, 10, 28), amount: 75_000, wallet: 'Afriland current account', transactionId: 't5' },
    { id: 'r4', date: d(2026, 9, 28), amount: 75_000, wallet: 'MTN MoMo', transactionId: 't4' },
    { id: 'r3', date: d(2026, 8, 28), amount: 60_000, wallet: null, transactionId: null },
    { id: 'r2', date: d(2026, 7, 28), amount: 60_000, wallet: null, transactionId: null },
    { id: 'r1', date: d(2026, 6, 28), amount: 60_000, wallet: null, transactionId: null },
  ],
  walletName: 'Afriland current account',
  priority: 'high',
  notes: 'For the shop fit-out.',
  reference: 'DB-7K2QXM',
  ...over,
});

describe('Debt page (D03)', () => {
  it('active: hero, tiles, where it went, coming up rounded to 100, recent', () => {
    const p = debtDetailPage(detail({}), today, fmt);
    assert.equal(p.state, 'active');
    assert.equal(p.hero.percent, '36%');
    assert.equal(p.hero.headlineAmount, 640_000);
    assert.equal(p.hero.sub, 'of 1,000,000 borrowed + 45,000 interest so far');
    assert.deepEqual(p.tiles!.map((t) => [t.value, t.sub]), [['12% a year', 'Compound'], ['75,000', '28 Dec'], ['Aug 2027', 'at this plan']]);
    assert.equal(p.where!.title, 'Repaid 405,000 in 6 payments');
    assert.deepEqual(p.comingUp.map((c) => c.line), ['68,600 loan, 6,400 interest', '69,300 loan, 5,700 interest', '70,000 loan, 5,000 interest']);
    assert.equal(p.recent.length, 3);
    assert.equal(p.recent[2].line, 'From MTN MoMo');
    assert.ok(p.details.some((r) => r.label === 'Reference' && r.mono));
  });

  it('overdue: the callout, the amber tile and the first row', () => {
    const p = debtDetailPage(detail({ events: [{ key: 'z', date: d(2026, 11, 28), amount: 75_000, toInterest: 0, toPrincipal: 75_000, everything: false, scheduledId: null }, ...detail({}).events] }), today, fmt);
    assert.equal(p.state, 'overdue');
    assert.equal(p.callout?.text, '75,000 was due on 28 Nov.');
    assert.equal(p.tiles![1].sub, 'Was due 28 Nov');
    assert.equal(p.tiles![1].late, true);
    assert.equal(p.comingUp[0].line, 'Overdue');
  });

  it('no plan', () => {
    const p = debtDetailPage(detail({ hasPlan: false, events: [], paidOffOn: null }), today, fmt);
    assert.equal(p.state, 'noPlan');
    assert.equal(p.noPlan, true);
    assert.deepEqual(p.tiles!.slice(1).map((t) => [t.value, t.sub]), [['None', 'Not planned'], ['No plan', 'Set one to see']]);
    assert.equal(p.comingUp.length, 0);
  });

  it('paid off', () => {
    const p = debtDetailPage(detail({ standing: { left: 0, interestAccrued: 82_000, interestPaid: 82_000, principalRepaid: 1_000_000, totalRepaid: 1_082_000 }, events: [], paidOffAt: d(2026, 12, 3) }), today, fmt);
    assert.equal(p.state, 'paidOff');
    assert.equal(p.hero.headline, 'Paid off');
    assert.equal(p.hero.sub, 'on 3 Dec 2026. 1,082,000 paid, 82,000 of it interest.');
    assert.equal(p.tiles, null);
    assert.deepEqual([p.actions.primary?.label, p.actions.secondary.label], ['See all repayments', 'Archive']);
  });

  it('cancelled by the lender', () => {
    const p = debtDetailPage(detail({ status: 'cancelled', settled: { kind: 'cancelled', amount: 640_000, date: d(2026, 12, 5) }, lender: 'Afriland' }), today, fmt);
    assert.equal(p.state, 'settled');
    assert.equal(p.hero.headline, 'Cancelled');
    assert.equal(p.hero.sub, 'Afriland wrote off 640,000 on 5 Dec. No wallet money moved.');
    assert.equal(p.hero.ring, 'settled');
    assert.equal(p.actions.primary, null);
    assert.equal(p.actions.secondary.label, 'Reopen');
  });

  it('owed to you', () => {
    const p = debtDetailPage(
      detail({
        name: 'Paul',
        lender: '',
        direction: 'owed',
        principal: 50_000,
        startDate: d(2026, 9, 2),
        interest: null,
        standing: { left: 30_000, interestAccrued: 0, interestPaid: 0, principalRepaid: 20_000, totalRepaid: 20_000 },
        events: [{ key: 'e', date: d(2026, 12, 15), amount: 30_000, toInterest: 0, toPrincipal: 30_000, everything: true, scheduledId: 's' }],
        repayments: [{ id: 'r', date: d(2026, 11, 3), amount: 20_000, wallet: 'MTN MoMo', transactionId: 't' }],
      }),
      today,
      fmt
    );
    assert.equal(p.hero.percent, '40%');
    assert.equal(p.hero.centre, 'received');
    assert.equal(p.hero.headlineUnit, 'to come');
    assert.equal(p.hero.sub, 'of 50,000 you lent, no interest');
    assert.deepEqual(p.tiles!.map((t) => [t.label, t.value, t.sub]), [['Interest', 'None', 'Not set'], ['Due back', '30,000', '15 Dec'], ['Lent on', '2 Sep', '2026']]);
    assert.equal(p.where!.title, 'Received 20,000 in 1 payment');
    assert.equal(p.comingUp[0].line, 'Everything left');
    assert.equal(p.recent[0].line, 'Into MTN MoMo');
    assert.equal(p.actions.primary?.label, 'Record money received');
  });

  it('rounds to the nearest 100', () => {
    assert.equal(toHundred(5_714), 5_700);
    assert.equal(toHundred(72_319.02), 72_300);
    assert.equal(toHundred(716.03), 700);
  });
});
