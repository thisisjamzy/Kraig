// Ref claims for records written offline (app/src/shared/refs/claims.ts;
// owner question, 3 Dec 2026). The record never waits on its ref: a taken
// ref gives it a new one instead of costing the record.
// Run: npx tsx --test test/refClaims.test.ts

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addClaim, checkClaim, dropClaim, readClaims, type ClaimStore, type RefClaim } from '../app/src/shared/refs/claims';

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
