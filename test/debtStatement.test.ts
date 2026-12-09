import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { debtStatement, interestLine, plannedStatement } from '../app/src/viewmodels/debtStatement';
import { statementPdf } from '../app/src/logic/planningBucket/receiptPdf';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const terms = { rate: 12, ratePeriod: 'year' as const, method: 'compound' as const, compounding: 'monthly' as const, startDate: d(2026, 5, 28) };

const p1 = () =>
  debtStatement(
    {
      name: 'Bank loan, Afriland',
      owed: false,
      lender: 'Afriland First Bank',
      currency: 'XAF',
      startDate: d(2026, 5, 28),
      terms,
      wallet: 'Afriland current account',
      principal: 1_000_000,
      interestSoFar: 45_020,
      repaid: 405_000,
      left: 640_000,
      paidOffOn: d(2027, 8, 28),
      schedule: [
        { date: d(2026, 12, 28), amount: 75_000, toInterest: 6_420, balanceAfter: 571_420 },
        { date: d(2027, 8, 28), amount: 72_300, toInterest: 700, balanceAfter: 0.2 },
      ],
      repayments: [
        { date: d(2026, 7, 28), amount: 75_000, wallet: 'Afriland current account' },
        { date: d(2026, 6, 28), amount: 30_000, wallet: 'MTN MoMo' },
      ],
      today: d(2026, 12, 8),
      qr: 'https://example.test/debts/bank',
    },
    fmt
  );

test('P1 reads as the design', () => {
  const s = p1();
  assert.equal(s.title, 'Debt statement');
  assert.deepEqual(s.lines, ['Money you owe · Afriland First Bank', 'Amounts in XAF']);
  assert.deepEqual(s.details[2], { label: 'Interest', value: '12% a year, compound monthly' });
  assert.deepEqual(
    s.summary.map((x) => [x.label, x.value]),
    [
      ['Borrowed', '1,000,000'],
      ['Interest so far', '45,000'],
      ['Repaid', '405,000'],
      ['Paid off by', 'Aug 2027'],
    ]
  );
  assert.deepEqual(s.total, { label: 'Left to pay', value: '640,000' });
  assert.deepEqual(s.tables[0].rows[0], ['28 Dec 2026', '75,000', '6,400', '571,400']);
  assert.deepEqual(s.tables[0].rows[1], ['28 Aug 2027', '72,300', '700', '0']);
  assert.deepEqual(s.tables[1].rows[0], ['28 Jun 2026', 'MTN MoMo', '30,000']);
  assert.equal(s.fileName, 'Bank loan, Afriland statement 2026-12-08.pdf');
  assert.equal(interestLine(null), 'None');
});

test('P2 reads as the design', () => {
  const s = plannedStatement(
    {
      name: 'Loan from SGC',
      lender: 'Société Générale Cameroun',
      currency: 'XAF',
      expectedDate: d(2027, 1, 10),
      sure: 'Likely',
      wallet: 'SGC current account',
      terms,
      expected: 500_000,
      items: [
        { bucketName: 'Shop stock', name: 'First order', due: d(2027, 1, 12), amount: 150_000 },
        { bucketName: 'Shop stock', name: 'Second order', due: d(2027, 1, 26), amount: 150_000 },
        { bucketName: 'Rent', name: 'January rent', due: d(2027, 1, 15), amount: 150_000 },
      ],
      repayments: Array.from({ length: 11 }, (_, k) => ({ date: d(2027, 2 + k, 10), amount: 48_000 })),
      today: d(2026, 12, 8),
      qr: null,
    },
    fmt
  );
  assert.deepEqual(
    s.summary.map((x) => x.value),
    ['500,000', '450,000', '50,000']
  );
  assert.deepEqual(s.total, { label: 'To repay in total', value: '528,000' });
  assert.deepEqual(s.tables[0].rows[0], ['Shop stock: First order', '12 Jan', '150,000']);
  assert.deepEqual(s.tables[1].rows, [
    ['10 Feb 2027', 'First repayment', '48,000'],
    ['10 Mar 2027', 'Monthly', '48,000'],
    ['10 Apr to 10 Dec', '9 payments of 48,000', '432,000'],
  ]);
});

test('the statement PDF builds with the receipt fonts and logo', async () => {
  const root = new URL('../app/public/', import.meta.url);
  const bytes = await statementPdf(p1(), [readFileSync(new URL('fonts/JetBrainsMono-Regular.ttf', root)), readFileSync(new URL('fonts/JetBrainsMono-Bold.ttf', root)), readFileSync(new URL('brand/dreda-full.png', root))]);
  assert.ok(bytes.length > 5_000);
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
  if (process.env.STATEMENT_OUT) (await import('node:fs')).writeFileSync(process.env.STATEMENT_OUT, bytes);
});
