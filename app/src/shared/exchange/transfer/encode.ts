// The one encoder for a Firestore document in a Dredda transfer (dreda-
// transfer v1, docs/DREDA-TRANSFER-FORMAT.md), and its decoder.
//
//   - A Firestore Timestamp becomes {"$ts":"<ISO with milliseconds>"}, with
//     "$ns" (the full nanoseconds, 0 to 999999999) added only when the
//     time has digits below the millisecond, so nothing is rounded away.
//   - A DocumentReference becomes {"$ref":"<path>"}.
//   - null stays null; a missing field stays missing; key order is kept.
//   - Anything else that is not plain JSON (a Date, bytes, a GeoPoint, a
//     class instance, NaN, Infinity, undefined in an array, or a plain
//     object that already has a "$ts" or "$ref" key) throws, so nothing is
//     ever lost or changed without a word.
//
// Pure: Timestamps and references are recognised by their shape, and the
// decoder is handed the functions that make them, so no Firebase here.

export type Encoded = null | boolean | number | string | Encoded[] | { [key: string]: Encoded };

export class TransferEncodeError extends Error {
  constructor(
    message: string,
    readonly at: string
  ) {
    super(`${message} at ${at || 'the top'}`);
  }
}

interface TimestampLike {
  seconds: number;
  nanoseconds: number;
  toDate(): Date;
}
interface ReferenceLike {
  type: 'document';
  path: string;
  firestore: unknown;
}

const isTimestamp = (v: object): v is TimestampLike =>
  typeof (v as TimestampLike).toDate === 'function' && typeof (v as TimestampLike).seconds === 'number' && typeof (v as TimestampLike).nanoseconds === 'number';
const isReference = (v: object): v is ReferenceLike => (v as ReferenceLike).type === 'document' && typeof (v as ReferenceLike).path === 'string' && 'firestore' in v;
const isPlain = (v: object) => {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** The ISO time (milliseconds) and, when there are digits below the millisecond, the nanoseconds. */
export function timestampParts(seconds: number, nanoseconds: number): { $ts: string; $ns?: number } {
  const iso = new Date(seconds * 1000 + Math.floor(nanoseconds / 1e6)).toISOString();
  return nanoseconds % 1e6 === 0 ? { $ts: iso } : { $ts: iso, $ns: nanoseconds };
}

/** Any value read from Firestore, as JSON. Throws on anything it cannot write back exactly. */
export function encodeValue(value: unknown, at = ''): Encoded {
  if (value === null) return null;
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value;
    case 'number':
      if (!Number.isFinite(value)) throw new TransferEncodeError(`The number ${value} cannot be written`, at);
      return value;
    case 'object':
      break;
    default:
      throw new TransferEncodeError(`A ${typeof value} cannot be written`, at);
  }
  const v = value as object;
  if (Array.isArray(v)) {
    return v.map((item, i) => {
      if (item === undefined) throw new TransferEncodeError('An empty slot in a list cannot be written', `${at}[${i}]`);
      return encodeValue(item, `${at}[${i}]`);
    });
  }
  if (isTimestamp(v)) return timestampParts(v.seconds, v.nanoseconds);
  if (isReference(v)) return { $ref: v.path };
  if (!isPlain(v)) throw new TransferEncodeError(`A ${v.constructor?.name ?? 'non-plain'} value cannot be written`, at);
  if ('$ts' in v || '$ref' in v) throw new TransferEncodeError('A map with a "$ts" or "$ref" key cannot be told apart from a time or a reference', at);
  const out: { [key: string]: Encoded } = {};
  for (const [key, item] of Object.entries(v)) {
    if (item === undefined) continue; // Missing stays missing.
    out[key] = encodeValue(item, at ? `${at}.${key}` : key);
  }
  return out;
}

/** A whole document as the Record cell: compact JSON, key order kept. */
export function encodeRecord(data: Record<string, unknown>): string {
  return JSON.stringify(encodeValue(data));
}

export interface DecodeMakers<T, R> {
  timestamp: (seconds: number, nanoseconds: number) => T;
  reference: (path: string) => R;
}

/** The plain form when no makers are given: what came in, left as it is. */
const KEEP: DecodeMakers<unknown, unknown> = {
  timestamp: (seconds, nanoseconds) => ({ ...timestampParts(seconds, nanoseconds) }),
  reference: (path) => ({ $ref: path }),
};

/** The value back, with Timestamps and references made by `makers`. */
export function decodeValue<T = unknown, R = unknown>(value: Encoded, makers: DecodeMakers<T, R> = KEEP as DecodeMakers<T, R>): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => decodeValue(item, makers));
  const keys = Object.keys(value);
  if (typeof value.$ts === 'string' && keys.every((k) => k === '$ts' || k === '$ns')) {
    const ms = Date.parse(value.$ts);
    if (Number.isNaN(ms)) throw new Error(`"${value.$ts}" is not a time`);
    const seconds = Math.floor(ms / 1000);
    const millis = ms - seconds * 1000;
    const nanoseconds = typeof value.$ns === 'number' ? value.$ns : millis * 1e6;
    return makers.timestamp(seconds, nanoseconds);
  }
  if (typeof value.$ref === 'string' && keys.length === 1) return makers.reference(value.$ref);
  const out: Record<string, unknown> = {};
  for (const key of keys) out[key] = decodeValue(value[key], makers);
  return out;
}

/** A Record cell back to the document. */
export function decodeRecord<T = unknown, R = unknown>(cell: string, makers?: DecodeMakers<T, R>): Record<string, unknown> {
  return decodeValue(JSON.parse(cell) as Encoded, makers) as Record<string, unknown>;
}
