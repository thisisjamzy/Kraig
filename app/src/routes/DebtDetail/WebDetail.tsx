'use client';

// The web debt pages (src/screens/DebtsWeb) with the sheets they share
// with the phone line: Forgive or cancel and Change how it affects your
// wallets (D13, D15) on a debt; It came in, the cover steps, Change the
// date and Edit plan on a planned debt. Loaded only from 768px up.

import { SettleSheet, WalletSheet } from '@/src/phone/screens/Debts/OutcomeSheets';
import { CoverStep, DateSheet, EditSheet, ReceivedSheet, UnfundedStep } from '@/src/phone/screens/PlannedDebt/PlannedDebtScreen';
import { DebtsWebDetailScreen, type DetailTab, type OutcomeSheets } from '@/src/screens/DebtsWeb/DebtsWebDetailScreen';
import { PlannedDebtWebScreen, type PlannedSheets } from '@/src/screens/DebtsWeb/PlannedDebtWebScreen';

const OUTCOME: OutcomeSheets = {
  settle: (s, debtName, amount) => <SettleSheet s={s} debtName={debtName} amount={amount} />,
  wallet: (debtId, onClose) => <WalletSheet debtId={debtId} onClose={onClose} />,
};
const PLANNED: PlannedSheets = {
  ReceivedSheet,
  CoverStep,
  UnfundedStep,
  DateSheet,
  EditSheet,
};

export function WebDebtDetail(props: { debtId: string; tab?: DetailTab; initialWallet?: boolean }) {
  return <DebtsWebDetailScreen {...props} sheets={OUTCOME} />;
}

export function WebPlannedDebt({ debtId }: { debtId: string }) {
  return <PlannedDebtWebScreen debtId={debtId} sheets={PLANNED} />;
}
