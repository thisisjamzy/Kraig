// The sample month of the money planning brief (2.1): 9 Dec 2026. Shared
// by test 7 and Phase 2's previews. Rates come from the Cameroon table
// plus the one user rate on SGC; no charge is typed here, every one is
// worked out by feeFor and waysToMove.

import { cameroonRates } from '@/src/shared/fees/cameroonRates';
import type { IncomeLineView } from './incomeLines';
import type { MoneyMonthInput, MonthItem } from './moneyMonth';

const d = (m: number, day: number, y = 2026) => new Date(y, m - 1, day);

const line = (id: string, name: string, kind: IncomeLineView['kind'], walletId: string, amount: number, expectedOn: Date | null, extra: Partial<IncomeLineView> = {}): IncomeLineView => ({
  id,
  name,
  kind,
  mode: 'lump_sum',
  amount,
  trickleEvery: null,
  trickleAmount: null,
  cadence: 'Monthly',
  expectedOn,
  walletId,
  currency: 'XAF',
  linkedExpenseId: null,
  legacy: false,
  legacyBucketId: null,
  archived: false,
  ...extra,
});

const bill = (id: string, name: string, planned: number, paid: number, due: Date, funding: MonthItem['funding'], walletId = 'uba'): MonthItem => ({ id, name, basketId: 'bills', basketName: 'Monthly bills', planned, paid, walletId, due, funding, paidOn: paid > 0 ? due : null, paidFromWalletId: paid > 0 ? (id === 'tv' ? 'sgc' : walletId) : null, repeatsDay: due.getDate() });

export const SAMPLE_TODAY = d(12, 9);

export function sampleMonth(): MoneyMonthInput {
  return {
    month: '2026-12',
    today: SAMPLE_TODAY,
    currency: 'XAF',
    incomeLines: [
      line('salary', 'Salary', 'salary', 'sgc', 600_000, d(11, 28)),
      line('shop', 'Shop sales', 'business', 'mtn', 310_000, null, { mode: 'trickle', trickleEvery: 'day', trickleAmount: 10_000 }),
      line('client', 'Client payment', 'freelance', 'uba', 50_000, d(12, 15), { cadence: 'Once' }),
      line('bond', 'Treasury bond coupon', 'investment_return', 'uba', 25_000, d(12, 20), { cadence: 'Once', linkedExpenseId: 'bond-buy' }),
    ],
    income: [
      { amount: 600_000, date: d(11, 28), forMonth: '2026-12', lineId: 'salary', type: 'Income' },
      { amount: 40_000, date: d(12, 3), lineId: 'shop', type: 'Income' },
      { amount: 50_000, date: d(12, 6), lineId: 'shop', type: 'Income' },
      { amount: 50_000, date: d(12, 8), lineId: 'shop', type: 'Income' },
      // The Afriland loan: borrowing, never income.
      { amount: 200_000, date: d(12, 2), lineId: null, type: 'Income', incomeSubtype: 'debt_financing', debtId: 'afriland-loan' },
    ],
    loans: [{ key: 'debt:afriland-loan', name: 'Afriland loan', walletId: 'afl', received: 200_000 }],
    items: [
      bill('rent', 'Rent', 250_000, 250_000, d(12, 1), [{ lineId: 'salary', amount: 250_000 }]),
      bill('water', 'Water', 8_000, 8_000, d(12, 2), [{ lineId: 'salary', amount: 8_000 }]),
      bill('tv', 'TV subscription', 54_000, 54_000, d(12, 3), [{ lineId: 'salary', amount: 54_000 }]),
      bill('internet', 'Internet', 50_000, 0, d(12, 12), [{ lineId: 'shop', amount: 50_000 }]),
      bill('electricity', 'Electricity', 12_000, 0, d(12, 14), [{ lineId: 'salary', amount: 12_000 }]),
      bill('phone', 'Phone plan', 146_000, 0, d(12, 15), [
        { lineId: 'salary', amount: 96_000 },
        { lineId: 'client', amount: 50_000 },
      ]),
      { id: 'food', name: 'Food', basketId: 'food', basketName: 'Food', planned: 150_000, paid: 80_000, walletId: 'mtn', due: d(12, 13), allowance: true, funding: [{ lineId: 'shop', amount: 150_000 }] },
      { id: 'stock', name: 'Shop stock', basketId: 'shop', basketName: 'Shop stock', planned: 100_000, paid: 10_000, walletId: 'mtn', due: d(12, 28), funding: [{ lineId: 'shop', amount: 100_000 }] },
    ],
    goals: [
      { id: 'ef', name: 'Emergency fund', target: 1_000_000, targetDate: d(5, 31, 2027), walletId: 'afl', sources: [{ type: 'income', incomeLineId: 'salary', amount: 100_000, mode: 'fixed' }] },
      { id: 'laptop', name: 'New laptop', target: 600_000, targetDate: d(3, 31, 2027), walletId: 'afl', sources: [] },
    ],
    contributions: [
      { goalId: 'ef', amount: 60_000, date: d(12, 1) },
      { goalId: 'ef', amount: 200_000, date: d(12, 2), debtId: 'afriland-loan' },
      { goalId: 'ef', amount: 100_000, date: d(11, 1) },
      { goalId: 'ef', amount: 60_000, date: d(10, 1) },
      { goalId: 'laptop', amount: 150_000, date: d(9, 15) },
    ],
    recordedMoves: [
      { id: 'm-30nov', fromAccountId: 'sgc', toAccountId: 'uba', amount: 270_000, date: d(11, 30), forMonth: '2026-12', charges: 400 },
      { id: 'm-1dec', fromAccountId: 'sgc', toAccountId: 'afl', amount: 60_000, date: d(12, 1), charges: 4 },
    ],
    resolutions: [{ fromWalletId: 'sgc', toWalletId: 'uba', month: '2026-12', how: 'from_wallet', amount: 54_000, itemIds: ['tv'] }],
    wallets: [
      { id: 'sgc', type: 'Bank', feeRates: { ...cameroonRates('bank', 'SGC'), source: 'user', otherProvider: [{ min: 0, max: null, fixed: 400 }] } },
      { id: 'uba', type: 'Bank', feeRates: cameroonRates('bank', 'UBA') },
      { id: 'mtn', type: 'Mobile Money', feeRates: cameroonRates('mtn_momo') },
      { id: 'afl', type: 'Savings Account', feeRates: cameroonRates('bank', 'Afriland') },
    ],
  };
}
