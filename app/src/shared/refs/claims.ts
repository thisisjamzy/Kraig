// Ref claims that have not reached the server yet (brief 3 Dec 2026, data
// workflow, 1.2; owner question, 3 Dec 2026: "what happens when a record is
// created offline and its ID turns out to be taken when it syncs").
//
// A new record is written on its own and its registry entry in a second
// write, so the rules can never refuse (and Firestore never roll back) the
// record because its ref was taken. The claim is remembered here, on the
// device, until the server accepts the entry. If the entry is refused, the
// record gets a new ref and entry together; if the app closed first, the
// claim is checked again the next time it starts (resumeRefClaims).
//
// Pure apart from the storage it is given.

import type { RefKind } from './format';

export interface RefClaim {
  uid: string;
  kind: RefKind;
  /** The record's full path ("users/u/tasks/t1"). */
  path: string;
  ref: string;
  /** The ref already existed and is being pointed at this record (a split series). */
  takeOver?: boolean;
}

export interface ClaimStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = 'dreda.refClaims';

function memoryStore(): ClaimStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

let fallback: ClaimStore | null = null;
function defaultStore(): ClaimStore {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Private mode or no storage: claims live for this session only.
  }
  return (fallback ??= memoryStore());
}

export function readClaims(store: ClaimStore = defaultStore()): RefClaim[] {
  try {
    const list = JSON.parse(store.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((c) => c && typeof c.path === 'string' && typeof c.ref === 'string') : [];
  } catch {
    return [];
  }
}

function writeClaims(list: RefClaim[], store: ClaimStore) {
  try {
    store.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full: the claim still resolves while the app stays open.
  }
}

/** Remembers a claim (one per record: a newer one replaces it). */
export function addClaim(claim: RefClaim, store: ClaimStore = defaultStore()) {
  writeClaims([...readClaims(store).filter((c) => c.path !== claim.path), claim], store);
}

/** Forgets a record's claim once its entry is on the server (or the record is gone). */
export function dropClaim(path: string, ref: string | null = null, store: ClaimStore = defaultStore()) {
  writeClaims(readClaims(store).filter((c) => !(c.path === path && (ref === null || c.ref === ref))), store);
}

/** What to do with a remembered claim, from what the server holds now. */
export type ClaimCheck =
  | { action: 'drop' } // done, superseded, or the record is gone
  | { action: 'claim' } // the entry is not there: write it
  | { action: 'reassign' }; // the ref belongs to another record: give this one a new ref

export function checkClaim(
  claim: RefClaim,
  record: { exists: boolean; ref?: string | null },
  entry: { exists: boolean; path?: string | null }
): ClaimCheck {
  if (!record.exists) return { action: 'drop' };
  if (record.ref !== claim.ref) return { action: 'drop' };
  const under = claim.path.split('/').slice(2).join('/');
  if (entry.exists) return entry.path === under ? { action: 'drop' } : { action: 'reassign' };
  return { action: 'claim' };
}

// ---------------------------------------------------------------------------
// Settling every open claim (before an export, and at start)

export interface SettleIO {
  /** From the server, never the cache; throws when it cannot be reached. */
  readRecord(path: string): Promise<{ exists: boolean; ref?: string | null }>;
  readEntry(ref: string): Promise<{ exists: boolean; path?: string | null }>;
  /** Writes the claim's entry; throws when refused. */
  claim(claim: RefClaim): Promise<void>;
  /** Gives the record a new ref and entry together; throws when refused. */
  reassign(claim: RefClaim): Promise<void>;
  drop(claim: RefClaim): void;
}

export type SettleResult = { ok: true } | { ok: false; reason: 'offline' | 'refused'; pending: number };

const codeOf = (err: unknown) => (typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '');
const isOffline = (err: unknown) => ['unavailable', 'deadline-exceeded', 'failed-precondition'].includes(codeOf(err));
const isTaken = (err: unknown) => codeOf(err) === 'permission-denied';
const under = (path: string) => path.split('/').slice(2).join('/');

/**
 * Confirms every open claim with the server: done ones are forgotten, a
 * missing entry is written, a ref that belongs to another record is
 * replaced. A claim still on its way from this session can land in the
 * meantime: when writing its entry is refused, the entry is read again and
 * a ref that turns out to be this record's own is kept, not replaced.
 * `ok` only when no claim is left unconfirmed.
 */
export async function settleClaims(claims: RefClaim[], io: SettleIO): Promise<SettleResult> {
  let offline = false;
  let pending = 0;
  for (const claim of claims) {
    try {
      const [record, entry] = await Promise.all([io.readRecord(claim.path), io.readEntry(claim.ref)]);
      const check = checkClaim(claim, record, entry);
      if (check.action === 'claim') {
        try {
          await io.claim(claim);
        } catch (err) {
          if (!isTaken(err)) throw err;
          const again = await io.readEntry(claim.ref);
          if (!(again.exists && again.path === under(claim.path))) await io.reassign(claim);
        }
      } else if (check.action === 'reassign') {
        await io.reassign(claim);
      }
      io.drop(claim);
    } catch (err) {
      pending++;
      if (isOffline(err)) offline = true;
    }
  }
  if (!pending) return { ok: true };
  return { ok: false, reason: offline ? 'offline' : 'refused', pending };
}
