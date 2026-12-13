// Built-in Cameroon rates (money planning brief, Appendix A3), version
// 2026-12-07. A wallet only gets these when the user picks its provider or
// accepts the one-time offer; Dreda never applies them silently.
//
// Sources: MTN Mobile Money and Orange Money tariff grids (October 2026);
// BEAC limits on mobile money operations (21 January 2016); finance law
// 2022 (0.2% tax on mobile money transfers, not on bank transfers); finance
// law 2025 and the Minister of Finance's letter of 2 July 2025 (4 FCFA levy
// on bank withdrawals and transfers).
//
// Bank rates and Orange Money's same-provider and to-bank rates are not
// published grids: they carry the `approximate` flag, which wallet settings
// show as "Check with your provider". The word itself is never shown.
// A missing list means no default (the user is asked once); an empty list
// means free. Bands: inclusive of `min`, exclusive of `max`.

import type { FeeProvider, FeeRates, RateBand } from '@/src/shared/firestore/types';

export const CAMEROON_RATES_VERSION = '2026-12-07';

const FREE: RateBand[] = [];
const flat = (fixed: number): RateBand[] => [{ min: 0, max: null, fixed }];
const pct = (percent: number, fixed = 0): RateBand[] => [{ min: 0, max: null, percent, fixed }];

/** The table's rates for a provider (a copy: safe to edit). */
export function cameroonRates(provider: FeeProvider, bankName?: string | null): FeeRates {
  const base = { provider, source: 'dreda' as const, tableVersion: CAMEROON_RATES_VERSION, ...(bankName ? { bankName } : {}) };
  switch (provider) {
    case 'mtn_momo':
      return {
        ...base,
        withdrawal: [
          { min: 100, max: 4_167, fixed: 54 },
          { min: 4_167, max: 333_333, percent: 1.2, fixed: 4 },
          { min: 333_333, max: null, fixed: 4_004 },
        ],
        deposit: FREE,
        payment: FREE,
        sameProvider: pct(0.2, 4),
        limits: { withdrawalPerOp: 500_000, withdrawalPerDay: 750_000, transferPerOp: 1_000_000, transferPerDay: 1_500_000 },
      };
    case 'orange_money':
      return {
        ...base,
        withdrawal: [
          { min: 0, max: 3_334, fixed: 54 },
          { min: 3_334, max: 266_667, percent: 1.5, fixed: 4 },
          { min: 266_667, max: null, fixed: 4_004 },
        ],
        deposit: FREE,
        payment: FREE,
        sameProvider: pct(1.2, 4),
        toBank: pct(2.38),
        approximate: ['sameProvider', 'toBank'],
      };
    case 'bank':
      return {
        ...base,
        withdrawal: flat(4),
        deposit: FREE,
        sameProvider: flat(4),
        toMobile: pct(2.38),
        payment: flat(4),
        approximate: ['withdrawal', 'deposit', 'sameProvider', 'toMobile', 'payment'],
      };
    case 'cash':
      return { ...base, withdrawal: FREE, deposit: FREE, sameProvider: FREE, otherProvider: FREE, toBank: FREE, toMobile: FREE, payment: FREE };
    default:
      return { ...base };
  }
}
