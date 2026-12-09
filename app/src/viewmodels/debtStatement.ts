// The debt PDFs (docs/screens/debts/pdf P1 and P2; brief "Debts rebuild",
// Phase 7), as data for receiptPdf.ts's statementPdf:
//   - P1 Debt statement: the details, the summary (borrowed, interest so
//     far, repaid, paid off by), Left to pay, the schedule at this plan
//     (payment, interest, left after) and the repayments so far.
//   - P2 Planned debt: the details, expected against assigned, To repay in
//     total, what it pays for and the planned repayments.
// Built from the same figures the screens use. Pure; tested in
// test/debtStatement.test.ts.

import type { StatementDoc } from '@/src/logic/planningBucket/receiptPdf';
import { interestWords, type InterestTerms } from './debtInterest';
import { ukDate } from './debtsPage';

type Format = (n: number) => string;

const longDay = (d: Date) => ukDate(d, { day: 'numeric', month: 'short', year: 'numeric' });
const dayMonth = (d: Date) => ukDate(d, { day: 'numeric', month: 'short' });
const monthYear = (d: Date) => ukDate(d, { month: 'short', year: 'numeric' });
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toHundred = (n: number) => Math.round(n / 100) * 100;
/** A file name without characters phones and Windows refuse. */
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Debt';

/** "12% a year, compound monthly", or "None". */
export function interestLine(terms: InterestTerms | null): string {
  if (!terms) return 'None';
  const w = interestWords(terms);
  return [w.rate, [w.method.toLowerCase(), w.compounding?.toLowerCase()].filter(Boolean).join(' ')].join(', ');
}

export interface StatementInput {
  name: string;
  owed: boolean;
  lender: string;
  currency: string;
  startDate: Date;
  terms: InterestTerms | null;
  /** Where the money landed (or left, owed to you); null for record only. */
  wallet: string | null;
  principal: number;
  interestSoFar: number;
  repaid: number;
  left: number;
  paidOffOn: Date | null;
  schedule: { date: Date; amount: number; toInterest: number; balanceAfter: number }[];
  repayments: { date: Date; amount: number; wallet: string | null }[];
  today: Date;
  qr: string | null;
}

/** P1 */
export function debtStatement(i: StatementInput, format: Format): StatementDoc {
  const owe = !i.owed;
  const hasInterest = Boolean(i.terms);
  const sorted = [...i.repayments].sort((a, b) => a.date.getTime() - b.date.getTime());
  const schedule = i.schedule.filter((e) => e.amount > 0.005);
  return {
    title: 'Debt statement',
    name: i.name,
    lines: [[owe ? 'Money you owe' : 'Money owed to you', i.lender].filter(Boolean).join(' · '), `Amounts in ${i.currency}`],
    details: [
      { label: 'Statement date', value: longDay(i.today) },
      { label: owe ? 'Taken on' : 'Lent on', value: longDay(i.startDate) },
      { label: 'Interest', value: interestLine(i.terms) },
      { label: owe ? 'Landed in' : 'Left from', value: i.wallet ?? 'Not in a wallet' },
    ],
    summary: [
      { label: owe ? 'Borrowed' : 'Lent', value: format(i.principal) },
      ...(hasInterest ? [{ label: 'Interest so far', value: format(toHundred(i.interestSoFar)) }] : []),
      { label: owe ? 'Repaid' : 'Received', value: format(i.repaid) },
      { label: owe ? 'Paid off by' : 'Paid back by', value: i.left <= 0.005 ? 'Paid off' : i.paidOffOn ? monthYear(i.paidOffOn) : 'No plan yet' },
    ],
    total: { label: owe ? 'Left to pay' : 'Left to receive', value: format(Math.max(0, i.left)) },
    tables: [
      ...(schedule.length
        ? [
            {
              label: 'Schedule at this plan',
              columns: [
                { title: 'Date', align: 'left' as const },
                { title: 'Payment', align: 'right' as const },
                ...(hasInterest ? [{ title: 'Interest', align: 'right' as const, grey: true }] : []),
                { title: 'Left after', align: 'right' as const },
              ],
              rows: schedule.map((e) => [
                longDay(e.date),
                format(e.amount),
                ...(hasInterest ? [format(toHundred(e.toInterest))] : []),
                format(e.balanceAfter <= 0.5 ? 0 : toHundred(e.balanceAfter)),
              ]),
            },
          ]
        : []),
      {
        label: owe ? 'Repayments so far' : 'Received so far',
        columns: [
          { title: 'Date', align: 'left' },
          { title: owe ? 'From' : 'Into', align: 'left', grey: true },
          { title: 'Amount', align: 'right' },
        ],
        rows: sorted.map((r) => [longDay(r.date), r.wallet ?? 'Record only', format(r.amount)]),
        empty: owe ? 'Nothing repaid yet.' : 'Nothing received yet.',
      },
    ],
    footer: ['Scan to open this debt in Dreda.', `Exported ${longDay(i.today)} · page {page} of {pages}`],
    qr: i.qr,
    fileName: `${safeName(i.name)} statement ${isoDay(i.today)}.pdf`,
    docTitle: `${i.name}, debt statement`,
  };
}

export interface PlanInput {
  name: string;
  lender: string;
  currency: string;
  expectedDate: Date | null;
  /** "Likely" */
  sure: string;
  wallet: string | null;
  terms: InterestTerms | null;
  expected: number;
  items: { bucketName: string; name: string; due: Date | null; amount: number }[];
  repayments: { date: Date; amount: number }[];
  today: Date;
  qr: string | null;
}

/** P2's planned repayments: the first two, then equal ones folded ("9 payments of 48,000"). */
function planRows(list: { date: Date; amount: number }[], format: Format): string[][] {
  const sorted = [...list].sort((a, b) => a.date.getTime() - b.date.getTime());
  const rows = sorted.slice(0, 2).map((r, k) => [longDay(r.date), k === 0 ? 'First repayment' : 'Then', format(r.amount)]);
  if (sorted.length >= 2) {
    const days = Math.round((sorted[1].date.getTime() - sorted[0].date.getTime()) / 86_400_000);
    if (days >= 27 && days <= 32) rows[1][1] = 'Monthly';
    else if (days >= 6 && days <= 8) rows[1][1] = 'Weekly';
  }
  const rest = sorted.slice(2);
  if (rest.length >= 2 && rest.every((r) => Math.abs(r.amount - rest[0].amount) < 0.005)) {
    rows.push([`${dayMonth(rest[0].date)} to ${dayMonth(rest[rest.length - 1].date)}`, `${rest.length} payments of ${format(rest[0].amount)}`, format(rest.reduce((s, r) => s + r.amount, 0))]);
  } else rest.forEach((r) => rows.push([longDay(r.date), '', format(r.amount)]));
  return rows;
}

/** P2 */
export function plannedStatement(i: PlanInput, format: Format): StatementDoc {
  const assigned = i.items.reduce((s, x) => s + x.amount, 0);
  const toRepay = i.repayments.reduce((s, r) => s + r.amount, 0);
  return {
    title: 'Planned debt',
    name: i.name,
    lines: [['Expected, not received yet', i.lender].filter(Boolean).join(' · '), `Amounts in ${i.currency}`],
    details: [
      { label: 'Plan date', value: longDay(i.today) },
      { label: 'Expected on', value: i.expectedDate ? longDay(i.expectedDate) : 'No date' },
      { label: 'How sure', value: i.sure },
      { label: 'Into', value: i.wallet ?? 'Not chosen' },
      { label: 'Interest', value: interestLine(i.terms) },
    ],
    summary: [
      { label: 'Expected', value: format(i.expected) },
      { label: 'Assigned to items', value: format(assigned) },
      { label: 'Not assigned yet', value: format(Math.max(0, i.expected - assigned)) },
    ],
    total: toRepay > 0 ? { label: 'To repay in total', value: format(toRepay) } : { label: 'Expected', value: format(i.expected) },
    tables: [
      {
        label: 'When it comes in, it pays for',
        columns: [
          { title: 'Item', align: 'left' },
          { title: 'Due', align: 'right' },
          { title: 'Amount', align: 'right' },
        ],
        rows: i.items.map((x) => [`${x.bucketName}: ${x.name}`, x.due ? dayMonth(x.due) : '', format(x.amount)]),
        empty: 'Nothing assigned yet.',
      },
      ...(i.repayments.length
        ? [
            {
              label: 'Planned repayments',
              columns: [
                { title: 'Date', align: 'left' as const },
                { title: 'Note', align: 'left' as const, grey: true },
                { title: 'Amount', align: 'right' as const },
              ],
              rows: planRows(i.repayments, format),
            },
          ]
        : []),
    ],
    footer: ['Scan to open this plan in Dreda. A planned debt is not counted as received until you mark it as come in.', `Exported ${longDay(i.today)} · page {page} of {pages}`],
    qr: i.qr,
    fileName: `${safeName(i.name)} plan ${isoDay(i.today)}.pdf`,
    docTitle: `${i.name}, planned debt`,
  };
}
