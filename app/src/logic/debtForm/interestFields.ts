'use client';

// The interest fields (docs/screens/debts/phone D04-3, D04P-3, the Edit
// debt interest sheet): "This debt has interest", rate, per, simple or
// compound, compounds (compound only), interest starts. Shared by New
// debt, Plan a debt and Edit debt, phone and web.

import { useState } from 'react';
import type { InterestTerms, RatePeriod, Compounding } from '@/src/viewmodels/debtInterest';
import type { DebtInterestInput } from '@/src/shared/firestore/aggregation';
import type { FirestoreDebtInterest } from '@/src/shared/firestore/types';

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromIso = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const RATE_PERIODS: { value: RatePeriod; label: string }[] = [
  { value: 'year', label: 'Year' },
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
];
export const METHODS: { value: 'simple' | 'compound'; label: string; hint: string }[] = [
  { value: 'simple', label: 'Simple', hint: 'Simple charges interest on what is left of the loan only.' },
  { value: 'compound', label: 'Compound', hint: 'Compound adds interest to the balance, so interest is charged on interest.' },
];
export const COMPOUNDINGS: { value: Compounding; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

export function useInterestFields() {
  const [on, setOn] = useState(false);
  const [rate, setRateRaw] = useState('');
  const [per, setPer] = useState<RatePeriod>('year');
  const [method, setMethod] = useState<'simple' | 'compound'>('compound');
  const [compounding, setCompounding] = useState<Compounding>('monthly');
  // Empty: the debt's own start date (it follows "Date taken" until changed).
  const [startIso, setStartIso] = useState('');

  function seed(stored: FirestoreDebtInterest | null | undefined) {
    setOn(Boolean(stored && stored.rate > 0));
    if (!stored) return;
    setRateRaw(String(stored.rate));
    setPer(stored.ratePeriod);
    setMethod(stored.method);
    setCompounding(stored.compounding ?? 'monthly');
    setStartIso(isoDay(stored.startDate.toDate()));
  }

  /** The terms as worked out on screen, or null when off or with no rate. */
  function terms(debtStart: Date): InterestTerms | null {
    const r = Number(rate);
    if (!on || !(r > 0)) return null;
    return { rate: r, ratePeriod: per, method, compounding: method === 'compound' ? compounding : null, startDate: startIso ? fromIso(startIso) : debtStart };
  }

  return {
    on,
    setOn,
    rate,
    setRate: (v: string) => setRateRaw(v.replace(/[^0-9.]/g, '')),
    per,
    setPer,
    method,
    setMethod,
    compounding,
    setCompounding,
    startIso,
    setStartIso,
    seed,
    terms,
    /** As the writes take it (createDebt, createPlannedDebt, updateDebtInterest). */
    value(debtStart: Date): DebtInterestInput | null {
      const t = terms(debtStart);
      return t ? { rate: t.rate, ratePeriod: t.ratePeriod, method: t.method, compounding: t.compounding, startDate: t.startDate } : null;
    },
    filled: on || rate !== '',
  };
}

export type InterestFields = ReturnType<typeof useInterestFields>;
