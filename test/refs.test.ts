// Record refs (app/src/shared/refs/format.ts; brief 3 Dec 2026, data
// workflow, sections 1.1 and 10.1).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ALPHABET, REF_PREFIXES, checkChar, isStoredRef, newRef, occurrenceRef, parseRef, type RefKind } from '../app/src/shared/refs/format';

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    return s / 2 ** 31;
  };
}

describe('ref format', () => {
  test('a new ref has the prefix, a hyphen and six Crockford characters', () => {
    for (const kind of Object.keys(REF_PREFIXES) as RefKind[]) {
      const ref = newRef(kind);
      assert.match(ref, /^[A-Z]{2}-[0-9A-HJKMNP-TV-Z]{6}$/);
      assert.equal(ref.slice(0, 2), REF_PREFIXES[kind]);
      const parsed = parseRef(ref);
      assert.ok(parsed.ok);
      if (parsed.ok) assert.equal(parsed.kind, kind);
    }
  });

  test('the body never holds I, L, O or U', () => {
    const random = seeded(7);
    for (let i = 0; i < 2000; i++) assert.doesNotMatch(newRef('task', random).slice(3), /[ILOU]/);
  });

  test('modes follow the prefix', () => {
    const time = parseRef(newRef('project'));
    const money = parseRef(newRef('transaction'));
    assert.ok(time.ok && time.mode === 'time');
    assert.ok(money.ok && money.mode === 'money');
  });
});

describe('check character', () => {
  test('every single mistyped character is caught', () => {
    const random = seeded(42);
    for (let n = 0; n < 200; n++) {
      const ref = newRef('project', random);
      const chars = ref.slice(3).split('');
      for (let i = 0; i < chars.length; i++) {
        for (const c of ALPHABET) {
          if (c === chars[i]) continue;
          const typo = [...chars];
          typo[i] = c;
          const parsed = parseRef(`PJ-${typo.join('')}`);
          assert.equal(parsed.ok, false, `PJ-${typo.join('')} from ${ref}`);
        }
      }
    }
  });

  test('a swap of two neighbouring body characters is caught', () => {
    const random = seeded(3);
    let swaps = 0;
    for (let n = 0; n < 500; n++) {
      const body = newRef('task', random).slice(3, 8);
      for (let i = 0; i < body.length - 1; i++) {
        if (body[i] === body[i + 1]) continue;
        const swapped = body.slice(0, i) + body[i + 1] + body[i] + body.slice(i + 2);
        // Luhn mod 32 misses only one swap: two characters whose doubled scores
        // match (0 and Z, the first and last characters). Count those apart.
        if (checkChar(swapped) === checkChar(body)) {
          assert.ok(new Set([body[i], body[i + 1]]).has('0') && new Set([body[i], body[i + 1]]).has('Z'));
          continue;
        }
        swaps++;
      }
    }
    assert.ok(swaps > 1500);
  });
});

describe('reading a typed ref', () => {
  const ref = newRef('project', seeded(11));
  const body = ref.slice(3);

  test('lower case, spaces and a missing hyphen are accepted', () => {
    for (const typed of [ref.toLowerCase(), `PJ${body}`, ` pj ${body.toLowerCase()} `, `PJ_${body}`]) {
      const parsed = parseRef(typed);
      assert.ok(parsed.ok, typed);
      if (parsed.ok) assert.equal(parsed.ref, ref);
    }
  });

  test('O reads as 0 and I or L as 1, in the body only', () => {
    const withZeroOne = 'PJ-' + '01' + 'ABC';
    const full = withZeroOne + checkChar('01ABC');
    const typed = full.replace('PJ-0', 'PJ-O').replace('PJ-O1', 'PJ-OI');
    const parsed = parseRef(typed);
    assert.ok(parsed.ok);
    if (parsed.ok) assert.equal(parsed.ref, full);
    const l = parseRef(full.replace('PJ-01', 'PJ-0l'));
    assert.ok(l.ok);
    // BI and WL keep their letters.
    const item = newRef('basketItem');
    assert.ok(parseRef(item).ok);
    const wallet = newRef('wallet');
    assert.ok(parseRef(wallet.toLowerCase()).ok);
  });

  test('problems are named', () => {
    assert.deepEqual(parseRef(''), { ok: false, problem: 'empty', text: '' });
    assert.equal((parseRef('Website') as { problem: string }).problem, 'format');
    assert.equal((parseRef(`ZZ-${body}`) as { problem: string }).problem, 'prefix');
    const wrongCheck = ref.slice(0, 8) + (ref[8] === 'A' ? 'B' : 'A');
    assert.equal((parseRef(wrongCheck) as { problem: string }).problem, 'check');
    assert.equal((parseRef('PJ-ABCDU1') as { problem: string }).problem, 'format');
  });

  test('a copy of a repeating task carries its date', () => {
    const series = newRef('recurring', seeded(5));
    const parsed = parseRef(occurrenceRef(series, '2026-12-08'));
    assert.ok(parsed.ok);
    if (parsed.ok) {
      assert.equal(parsed.ref, series);
      assert.equal(parsed.occurrenceKey, '2026-12-08');
    }
    // Only a series can have copies.
    assert.equal(parseRef(`${ref}@2026-12-08`).ok, false);
  });

  test('isStoredRef only takes the stored form', () => {
    assert.ok(isStoredRef(ref));
    assert.equal(isStoredRef(ref.toLowerCase()), false);
    assert.equal(isStoredRef(42), false);
  });
});
