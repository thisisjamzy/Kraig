'use client';

// Move money (money planning brief, revision 4, 5.2). The phone layout on
// every width: the brief has no wide design for B2, B15 or B3.

import { MoveScreen as PhoneMove } from '@/src/phone/screens/Move/MoveScreen';

export function MoveScreen({ moveKey }: { moveKey: string }) {
  return <PhoneMove moveKey={moveKey} />;
}
