// Ref claims for records written offline (app/src/shared/refs/claims.ts;
// owner question, 3 Dec 2026). The record never waits on its ref: a taken
// ref gives it a new one instead of costing the record.
// Run: npx tsx --test test/refClaims.test.ts

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addClaim, checkClaim, dropClaim, readClaims, settleClaims, type ClaimStore, type RefClaim, type SettleIO } from '../app/src/shared/refs/claims';

function store(): ClaimStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

const claim: RefClaim = { uid: 'u', kind: 'task', path: 'users/u/tasks/t1', ref: 'TK-AAAAA1' };

describe('remembering claims', () => {
  test('one claim per record, dropped once settled', () => {
    const s = store();
    addClaim(claim, s);
    addClaim({ ...claim, ref: 'TK-BBBBB2' }, s);
    assert.deepEqual(readClaims(s).map((c) => c.ref), ['TK-BBBBB2']);
    dropClaim(claim.path, 'TK-AAAAA1', s);
    assert.equal(readClaims(s).length, 1);
    dropClaim(claim.path, 'TK-BBBBB2', s);
    assert.equal(readClaims(s).length, 0);
  });
  test('broken storage reads as no claims', () => {
    const s = store();
    s.setItem('dreda.refClaims', '{not json');
    assert.deepEqual(readClaims(s), []);
  });
});

describe('settling a claim at the next start', () => {
  test('entry on the server for this record: done', () => {
    assert.equal(checkClaim(claim, { exists: true, ref: 'TK-AAAAA1' }, { exists: true, path: 'tasks/t1' }).action, 'drop');
  });
  test('entry missing (the app closed before it synced): write it', () => {
    assert.equal(checkClaim(claim, { exists: true, ref: 'TK-AAAAA1' }, { exists: false }).action, 'claim');
  });
  test('the ref belongs to another record: this record gets a new ref, it is never lost', () => {
    assert.equal(checkClaim(claim, { exists: true, ref: 'TK-AAAAA1' }, { exists: true, path: 'tasks/other' }).action, 'reassign');
  });
  test('the record was deleted or already has a new ref: forget the claim', () => {
    assert.equal(checkClaim(claim, { exists: false }, { exists: false }).action, 'drop');
    assert.equal(checkClaim(claim, { exists: true, ref: 'TK-ZZZZZ9' }, { exists: true, path: 'tasks/other' }).action, 'drop');
  });
});

describe('settling every claim before an export', () => {
  const err = (code: string) => Object.assign(new Error(code), { code });
  /** A server: records and entries by path and ref, and what was done. */
  function server(over: Partial<SettleIO> = {}) {
    const records = new Map<string, { ref: string }>([[claim.path, { ref: claim.ref }]]);
    const entries = new Map<string, { path: string }>();
    const done: string[] = [];
    const io: SettleIO = {
      readRecord: async (path) => (records.has(path) ? { exists: true, ref: records.get(path)!.ref } : { exists: false }),
      readEntry: async (ref) => (entries.has(ref) ? { exists: true, path: entries.get(ref)!.path } : { exists: false }),
      claim: async (c) => {
        if (entries.has(c.ref)) throw err('permission-denied');
        entries.set(c.ref, { path: 'tasks/t1' });
        done.push('claim');
      },
      reassign: async () => {
        records.set(claim.path, { ref: 'TK-NEWNE1' });
        entries.set('TK-NEWNE1', { path: 'tasks/t1' });
        done.push('reassign');
      },
      drop: () => void done.push('drop'),
      ...over,
    };
    return { io, records, entries, done };
  }

  test('a missing entry is written and the export can go ahead', async () => {
    const s = server();
    assert.deepEqual(await settleClaims([claim], s.io), { ok: true });
    assert.deepEqual(s.done, ['claim', 'drop']);
  });
  test('a ref taken by another record: this one gets a new ref, then the export goes ahead', async () => {
    const s = server();
    s.entries.set(claim.ref, { path: 'tasks/someone-else' });
    assert.deepEqual(await settleClaims([claim], s.io), { ok: true });
    assert.deepEqual(s.done, ['reassign', 'drop']);
    assert.equal(s.records.get(claim.path)!.ref, 'TK-NEWNE1');
  });
  test('its own claim landing in the meantime is kept, not replaced', async () => {
    const s = server();
    s.io.claim = async () => {
      s.entries.set(claim.ref, { path: 'tasks/t1' });
      throw err('permission-denied');
    };
    assert.deepEqual(await settleClaims([claim], s.io), { ok: true });
    assert.deepEqual(s.done, ['drop']);
  });
  test('offline: the claim stays and the export does not go ahead', async () => {
    const s = server({ readRecord: async () => Promise.reject(err('unavailable')) });
    assert.deepEqual(await settleClaims([claim], s.io), { ok: false, reason: 'offline', pending: 1 });
    assert.deepEqual(s.done, []);
  });
  test('refused by the server: the claim stays and the export does not go ahead', async () => {
    const s = server({ reassign: async () => Promise.reject(err('permission-denied')) });
    s.entries.set(claim.ref, { path: 'tasks/someone-else' });
    assert.deepEqual(await settleClaims([claim], s.io), { ok: false, reason: 'refused', pending: 1 });
  });
});
