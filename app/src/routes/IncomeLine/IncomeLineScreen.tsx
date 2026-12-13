'use client';

// Income lines (money planning brief, revision 4, 3.2). The phone layout
// on every width for now: the brief has no wide design for B6 or B11 to
// B13, so wide screens show it in the content column.

import { IncomeLineScreen as PhoneIncomeLine } from '@/src/phone/screens/IncomeLine/IncomeLineScreen';
import { IncomeLineForm as PhoneIncomeLineForm } from '@/src/phone/screens/IncomeLine/IncomeLineForm';

export function IncomeLineScreen({ lineId }: { lineId: string }) {
  return <PhoneIncomeLine lineId={lineId} />;
}

export function IncomeLineForm({ lineId }: { lineId?: string }) {
  return <PhoneIncomeLineForm lineId={lineId} />;
}
