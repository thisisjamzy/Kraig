// The ref registry (brief 3 Dec 2026, data workflow, section 1.2):
// users/{uid}/refs/{ref} = { kind, collection, docId, path, createdAt,
// deletedAt? }. One entry per ref. Money records claim theirs inside their
// own transaction (online only); every other new record claims it in a
// write of its own, right after the record (see setDocWithRef and
// claims.ts), so a taken ref can never cost a record made offline.
//
// A ref is never reused: deleting a record only sets deletedAt on its
// entry. A collision with an existing ref is refused by the Firestore rules
// (an entry's createdAt can never change, and a fresh set() carries a new
// one); the record then gets a new ref.
//
// `path` is the record's path under users/{uid} ("goals/g1/lineItems/i1"),
// so a basket item, which lives under its basket, is found from its ref
// alone. A record that moves (an item to another basket, the part of a
// repeating task that carries on after a split) keeps its ref and has its
// entry pointed at the new place.

import {
  doc,
  getDoc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
  setDoc,
  waitForPendingWrites,
  writeBatch,
  type Firestore,
  type DocumentData,
  type DocumentReference,
  type Timestamp,
  type Transaction,
  type WriteBatch,
} from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { newRef, type RefKind } from './format';
import { SERVER_TIME } from '@/src/shared/import/serverTimeMarker';
import { addClaim, dropClaim, readClaims, settleClaims, type RefClaim, type SettleResult } from './claims';

export interface RefEntry {
  kind: RefKind;
  /** The record's collection id ("tasks", "lineItems"). */
  collection: string;
  docId: string;
  /** The record's path under users/{uid}. */
  path: string;
  createdAt: Timestamp;
  deletedAt?: Timestamp | null;
}

/** Anything that can set and update in one commit: a WriteBatch or a Transaction. */
export type RefWriter = Pick<WriteBatch, 'set' | 'update'> | Pick<Transaction, 'set' | 'update'>;

export function refEntryRef(uid: string, ref: string): DocumentReference<DocumentData> {
  return doc(getFirebaseFirestore(), 'users', uid, 'refs', ref);
}

/** "users/u1/goals/g1/lineItems/i1" → "goals/g1/lineItems/i1". */
export function pathUnderUser(docRef: DocumentReference): string {
  const parts = docRef.path.split('/');
  return parts.slice(2).join('/');
}

/** A registry entry's data for a record at `path` (under users/{uid}). */
export function refEntryData(kind: RefKind, collection: string, docId: string, path: string) {
  return { kind, collection, docId, path, createdAt: serverTimestamp(), deletedAt: null };
}

function entryFor(kind: RefKind, docRef: DocumentReference) {
  return refEntryData(kind, docRef.parent.id, docRef.id, pathUnderUser(docRef));
}

/**
 * Refs for a plan of writes (the import runner): a new ref per record and
 * its entry. The entry's createdAt is a plain marker, not serverTimestamp(),
 * because the plan is kept in the import's log, which Firestore only takes
 * as plain data; the commit puts the server's time in its place.
 */
export const planRefs = {
  next: (kind: RefKind) => newRef(kind),
  entry: (kind: RefKind, collection: string, docId: string, path: string) => ({ ...refEntryData(kind, collection, docId, path), createdAt: SERVER_TIME }),
};

/**
 * Gives a record about to be written its ref: adds the registry entry to
 * `writer` and returns the ref for the caller to put on the record's own
 * data. Pass `ref` to write an entry for a ref chosen ahead of time (an
 * import plan, the backfill).
 */
export function stampRef(writer: RefWriter, uid: string, kind: RefKind, docRef: DocumentReference, ref: string = newRef(kind)): string {
  (writer as WriteBatch).set(refEntryRef(uid, ref), entryFor(kind, docRef));
  return ref;
}

function isCollision(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === 'permission-denied';
}

/**
 * setDoc for a new record, with its ref. Returns the ref.
 *
 * The record is written on its own and its registry entry separately
 * (shared/refs/claims.ts), so a ref that turns out to be taken, even when
 * the record was made offline and only syncs later, can never cause the
 * record to be refused and rolled back. A refused entry gives the record a
 * new ref and entry; a claim still open when the app closes is checked at
 * the next start (resumeRefClaims).
 *
 * `takeOver`: a ref that already exists and now belongs to this new record
 * (the part of a repeating task that carries on after a split). Its entry
 * is pointed here instead of a new ref being made.
 */
export async function setDocWithRef<T extends DocumentData>(
  uid: string,
  kind: RefKind,
  docRef: DocumentReference<T> | DocumentReference<DocumentData>,
  data: T | DocumentData,
  takeOver?: string | null
): Promise<string> {
  const target = docRef as DocumentReference;
  const ref = takeOver ?? newRef(kind);
  const claim: RefClaim = { uid, kind, path: target.path, ref, ...(takeOver ? { takeOver: true } : {}) };
  addClaim(claim);
  // Queued first, so the record always reaches the server before its entry.
  const record = setDoc(target, { ...data, ref });
  void settleClaim(claim);
  await record;
  return ref;
}

/** Writes a claim's entry; if the ref is taken (or a taken-over entry is gone), a new ref for the record. */
async function settleClaim(claim: RefClaim): Promise<void> {
  const db = getFirebaseFirestore();
  const target = doc(db, claim.path);
  try {
    const batch = writeBatch(db);
    if (claim.takeOver) moveRef(batch, claim.uid, claim.ref, target);
    else batch.set(refEntryRef(claim.uid, claim.ref), entryFor(claim.kind, target));
    await batch.commit();
    dropClaim(claim.path, claim.ref);
  } catch (err) {
    if (!isCollision(err) && !isMissing(err)) return; // kept; tried again at the next start
    try {
      await assignNewRef(claim.uid, claim.kind, target);
      dropClaim(claim.path, claim.ref);
    } catch (again) {
      if (isMissing(again)) dropClaim(claim.path, claim.ref); // the record was deleted meanwhile
    }
  }
}

function isMissing(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === 'not-found';
}

/**
 * Confirms this user's open ref claims with the server (claims.ts
 * settleClaims): at start, when the device comes back online, and before
 * an export, which only goes ahead when every claim is confirmed.
 */
const FLUSH_TIMEOUT_MS = 15_000;

export async function settleRefClaims(uid: string): Promise<SettleResult> {
  const claims = readClaims().filter((c) => c.uid === uid);
  if (!claims.length) return { ok: true };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { ok: false, reason: 'offline', pending: claims.length };
  const db = getFirebaseFirestore();
  // Records still on their way up would read as missing: wait for this
  // device's writes to reach the server first.
  const flushed = await Promise.race([
    waitForPendingWrites(db).then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), FLUSH_TIMEOUT_MS)),
  ]);
  if (!flushed) return { ok: false, reason: 'offline', pending: claims.length };
  return settleClaims(claims, {
    async readRecord(path) {
      const snap = await getDocFromServer(doc(db, path));
      return { exists: snap.exists(), ref: snap.exists() ? (snap.data().ref as string | null | undefined) : null };
    },
    async readEntry(ref) {
      const snap = await getDocFromServer(refEntryRef(uid, ref));
      return { exists: snap.exists(), path: snap.exists() ? (snap.data().path as string | null | undefined) : null };
    },
    async claim(claim) {
      const batch = writeBatch(db);
      const target = doc(db, claim.path);
      if (claim.takeOver) moveRef(batch, uid, claim.ref, target);
      else batch.set(refEntryRef(uid, claim.ref), entryFor(claim.kind, target));
      await batch.commit();
    },
    async reassign(claim) {
      await assignNewRef(uid, claim.kind, doc(db, claim.path));
    },
    drop: (claim) => dropClaim(claim.path, claim.ref),
  });
}

/** At start and on reconnect; whatever is left stays for next time. */
export async function resumeRefClaims(uid: string): Promise<void> {
  await settleRefClaims(uid).catch(() => undefined);
}

/**
 * runTransaction for writes that claim refs (stampRef inside a money
 * transaction). Transactions only run online, so a taken ref refuses the
 * whole transaction and nothing is written; this runs it again with new
 * refs (stampRef makes a fresh one each run), up to three times.
 */
export async function runRefTransaction<T>(db: Firestore, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      return await runTransaction(db, fn);
    } catch (err) {
      lastError = err;
      if (!isCollision(err)) throw err;
    }
  }
  throw lastError;
}

/**
 * Gives an existing record a new ref (one written before refs existed, or
 * the ended part of a split series whose ref moved on). Returns the ref.
 */
export async function assignNewRef(uid: string, kind: RefKind, docRef: DocumentReference): Promise<string> {
  let lastError: unknown;
  for (let i = 0; i < 3; i++) {
    const batch = writeBatch(getFirebaseFirestore());
    const ref = stampRef(batch, uid, kind, docRef);
    batch.update(docRef, { ref });
    try {
      await batch.commit();
      return ref;
    } catch (err) {
      lastError = err;
      if (!isCollision(err)) throw err;
    }
  }
  throw lastError;
}

/** Records per batch in ensureRefs: each takes two writes (the record and its entry). */
const ENSURE_BATCH = 200;

/**
 * Gives every listed record that has no ref one, in batches (before an
 * export, so every row in the file has an ID). Returns docRef.path → ref
 * for the ones written. A batch refused for a taken ref is retried with new
 * refs, up to three times.
 */
export async function ensureRefs(uid: string, items: { kind: RefKind; docRef: DocumentReference }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < items.length; i += ENSURE_BATCH) {
    const chunk = items.slice(i, i + ENSURE_BATCH);
    let lastError: unknown;
    let done = false;
    for (let attempt = 0; attempt < 3 && !done; attempt++) {
      const batch = writeBatch(getFirebaseFirestore());
      const refs = chunk.map(({ kind, docRef }) => {
        const ref = stampRef(batch, uid, kind, docRef);
        batch.update(docRef, { ref });
        return ref;
      });
      try {
        await batch.commit();
        chunk.forEach(({ docRef }, k) => out.set(docRef.path, refs[k]));
        done = true;
      } catch (err) {
        lastError = err;
        if (!isCollision(err)) throw err;
      }
    }
    if (!done) throw lastError;
  }
  return out;
}

/** Marks a deleted record's ref as deleted, in the delete's own commit. */
export function markRefDeleted(writer: RefWriter, uid: string, ref: string | null | undefined): void {
  if (!ref) return;
  (writer as WriteBatch).update(refEntryRef(uid, ref), { deletedAt: serverTimestamp() });
}

/** A deleted record brought back (an import's Undo): its entry is live again. */
export function markRefRestored(writer: RefWriter, uid: string, ref: string | null | undefined): void {
  if (!ref) return;
  (writer as WriteBatch).update(refEntryRef(uid, ref), { deletedAt: null });
}

/** The ref for a record being written: the one it had (restored), or a new one. */
export function stampOrRestoreRef(writer: RefWriter, uid: string, kind: RefKind, docRef: DocumentReference, restore?: string | null): string {
  if (restore) {
    markRefRestored(writer, uid, restore);
    return restore;
  }
  return stampRef(writer, uid, kind, docRef);
}

/** The registry fields that change when a record moves to `to`. */
export function movedEntry(to: DocumentReference) {
  return { collection: to.parent.id, docId: to.id, path: pathUnderUser(to) };
}

/** Points a ref at the record's new place (same ref, new path). */
export function moveRef(writer: RefWriter, uid: string, ref: string | null | undefined, to: DocumentReference): void {
  if (!ref) return;
  (writer as WriteBatch).update(refEntryRef(uid, ref), movedEntry(to));
}

/** Reads registry entries for a set of refs; a ref with no entry maps to null. */
export async function lookupRefs(uid: string, refs: Iterable<string>): Promise<Map<string, RefEntry | null>> {
  const unique = [...new Set(refs)];
  const out = new Map<string, RefEntry | null>();
  const CHUNK = 50;
  for (let i = 0; i < unique.length; i += CHUNK) {
    const part = unique.slice(i, i + CHUNK);
    const snaps = await Promise.all(part.map((r) => getDoc(refEntryRef(uid, r))));
    snaps.forEach((s, j) => out.set(part[j], s.exists() ? (s.data() as RefEntry) : null));
  }
  return out;
}
