// Plain stand-ins for Firestore's server time and array append in a planned
// write. A Time file import plans every write before the first one and
// keeps them in its log (importLog.ts), which must hold plain data so the
// import can be resumed after a crash. The hook turns the markers into
// serverTimestamp() and arrayUnion() as it commits.
//
// Pure.

import type { PatchValues } from '@/src/shared/tasks/taskPatches';
import { Timestamp } from 'firebase/firestore';

import { SERVER_TIME } from './serverTimeMarker';

export { SERVER_TIME };

export function appendMarker(...values: unknown[]) {
  return { __write: 'arrayUnion', values };
}

/** The patch builders' values for a planned write. */
export function markerValues(pushable: PatchValues['pushable'], now: () => Timestamp = () => Timestamp.now()): PatchValues {
  return { serverTime: SERVER_TIME, append: appendMarker, pushable, now };
}

type Marker = { __write: 'serverTime' } | { __write: 'arrayUnion'; values: unknown[] };

function isMarker(v: unknown): v is Marker {
  return typeof v === 'object' && v !== null && '__write' in v;
}

/** Replaces every marker in a write's data (at any depth of plain objects). */
export function resolveMarkers(data: Record<string, unknown>, real: { serverTime: () => unknown; arrayUnion: (...values: unknown[]) => unknown }): Record<string, unknown> {
  const walk = (v: unknown): unknown => {
    if (isMarker(v)) return v.__write === 'serverTime' ? real.serverTime() : real.arrayUnion(...v.values);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(data) as Record<string, unknown>;
}
