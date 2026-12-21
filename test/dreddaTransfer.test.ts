// "Move to Dredda" (dreda-transfer v1, docs/DREDA-TRANSFER-FORMAT.md):
// the encoder and its decoder, the CSV, the manifest's counts, hashes,
// controls and warnings, and the golden package Dredda's import is tested
// against (test/fixtures/dreda-transfer-v1).
// Run: npx tsx --tsconfig app/tsconfig.json --test test/dreddaTransfer.test.ts
// Rewrite the golden package after a deliberate format change:
//   UPDATE_GOLDEN=1 npx tsx --tsconfig app/tsconfig.json --test test/dreddaTransfer.test.ts

process.env.TZ = 'Africa/Douala';

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { initializeApp } from 'firebase/app';
import { doc, getFirestore, Timestamp, DocumentReference } from 'firebase/firestore';
import { decodeRecord, decodeValue, encodeRecord, encodeValue, type Encoded } from '../app/src/shared/exchange/transfer/encode';
import { parseTransferCsv, toTransferCsv, TRANSFER_COLUMNS } from '../app/src/shared/exchange/transfer/csv';
import { buildTransfer, placeOf, TRANSFER_COLLECTIONS, type TransferInput } from '../app/src/shared/exchange/transfer/build';
import { transferWarnings, type Docs, type TransferDoc } from '../app/src/shared/exchange/transfer/manifest';
import { crc32 } from '../app/src/shared/exchange/transfer/zip';

const db = getFirestore(initializeApp({ projectId: 'dreda-transfer-test', apiKey: 'test' }, 'dreda-transfer-test'));
const MAKERS = { timestamp: (s: number, n: number) => new Timestamp(s, n), reference: (path: string) => doc(db, path) };
const FIXTURE = join(__dirname, 'fixtures', 'dreda-transfer-v1');
const PACKAGE = join(FIXTURE, 'package');

interface Source {
  exportId: string;
  exportedAt: string;
  appVersion: string;
  docs: { path: string; data: Encoded }[];
}
const source = JSON.parse(readFileSync(join(FIXTURE, 'source.json'), 'utf8')) as Source;
const sourceInput = (): TransferInput => ({
  docs: source.docs.map((d) => ({ path: d.path, data: decodeValue(d.data, MAKERS) as Record<string, unknown> })),
  exportId: source.exportId,
  exportedAt: new Date(source.exportedAt),
  appVersion: source.appVersion,
});

/** Same value, Timestamps and references compared by what they hold. */
function sameValue(a: unknown, b: unknown, at = ''): void {
  if (a instanceof Timestamp || b instanceof Timestamp) {
    assert.ok(a instanceof Timestamp && b instanceof Timestamp && a.isEqual(b), `time differs at ${at}`);
    return;
  }
  if (a instanceof DocumentReference || b instanceof DocumentReference) {
    assert.ok(a instanceof DocumentReference && b instanceof DocumentReference && a.path === b.path, `reference differs at ${at}`);
    return;
  }
  if (Array.isArray(a)) {
    assert.ok(Array.isArray(b) && a.length === b.length, `list differs at ${at}`);
    a.forEach((x, i) => sameValue(x, (b as unknown[])[i], `${at}[${i}]`));
    return;
  }
  if (a && typeof a === 'object') {
    assert.ok(b && typeof b === 'object', `map differs at ${at}`);
    assert.deepEqual(Object.keys(a), Object.keys(b as object), `keys or their order differ at ${at}`);
    for (const k of Object.keys(a)) sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`);
    return;
  }
  assert.equal(a, b, `value differs at ${at}`);
}

describe('encoder', () => {
  // Every value shape types.ts uses: strings, numbers, booleans, null,
  // missing, nested maps, maps keyed by month, lists of maps holding
  // Timestamps, lists of strings, an unknown plan, and a reference.
  const shapes: Record<string, unknown> = {
    name: 'Café "Chez Paul", Douala',
    amount: 150000.5,
    negative: -25000,
    zero: 0,
    archived: false,
    paidOffAt: null,
    date: new Timestamp(1793088000, 0),
    createdAt: new Timestamp(1793088000, 123456789),
    beforeEpoch: new Timestamp(-86401, 500000000),
    bucketItem: { bucketId: 'g-bills', itemId: 'li-rent', month: '2026-11' },
    changesFrom: { '2026-12': { amount: 160000, funding: [{ lineId: 'li-salary', amount: null }, { debtId: 'd-loan', amount: 40000 }] } },
    plannedRepayments: [{ date: new Timestamp(1793088000, 0), amount: 20000 }, { date: new Timestamp(1795766400, 0), amount: 20000 }],
    times: [new Timestamp(1, 0), new Timestamp(2, 1000000)],
    tags: ['food', 'cash'],
    reportedBalances: { cash: 25000, unjustified: 500 },
    plan: { moved: ['2026-12'], deep: { deeper: [[1, 2], []] } },
    empty: {},
    emptyList: [],
    link: doc(db, 'users/u1/accounts/momo'),
    nullProto: Object.assign(Object.create(null), { a: 1 }),
  };

  test('every shape decodes back to the same document, key order kept', () => {
    const cell = encodeRecord(shapes);
    sameValue(decodeRecord(cell, MAKERS), shapes);
    // And encoding the decoded document gives the same cell.
    assert.equal(encodeRecord(decodeRecord(cell, MAKERS)), cell);
  });

  test('Timestamps: ISO with milliseconds, $ns only below the millisecond', () => {
    assert.deepEqual(encodeValue(new Timestamp(1793088000, 0)), { $ts: '2026-10-27T08:00:00.000Z' });
    assert.deepEqual(encodeValue(new Timestamp(1793088000, 123000000)), { $ts: '2026-10-27T08:00:00.123Z' });
    assert.deepEqual(encodeValue(new Timestamp(1793088000, 123456789)), { $ts: '2026-10-27T08:00:00.123Z', $ns: 123456789 });
    assert.deepEqual(encodeValue(doc(db, 'users/u1/debts/d1')), { $ref: 'users/u1/debts/d1' });
  });

  test('missing stays missing, null stays null', () => {
    const cell = encodeRecord({ a: null, b: undefined, c: 1 });
    assert.equal(cell, '{"a":null,"c":1}');
    assert.deepEqual(decodeRecord(cell), { a: null, c: 1 });
  });

  test('anything not plain throws, naming where', () => {
    assert.throws(() => encodeRecord({ when: new Date() }), /Date value cannot be written at when/);
    assert.throws(() => encodeRecord({ n: NaN }), /NaN cannot be written at n/);
    assert.throws(() => encodeRecord({ n: Infinity }), /cannot be written at n/);
    assert.throws(() => encodeRecord({ bytes: new Uint8Array([1]) }), /Uint8Array value cannot be written at bytes/);
    assert.throws(() => encodeRecord({ list: [1, undefined] }), /empty slot in a list cannot be written at list\[1\]/);
    assert.throws(() => encodeRecord({ deep: { x: { $ts: 'not mine' } } }), /cannot be told apart .* at deep\.x/);
    assert.throws(() => encodeRecord({ f: () => 1 }), /function cannot be written at f/);
    assert.throws(() => encodeRecord({ big: BigInt(1) }), /bigint cannot be written/);
  });
});

describe('CSV', () => {
  test('byte order mark, CRLF, every cell quoted, quotes doubled; commas, new lines and accents survive', () => {
    const rows = [['a,b', 'say "hi"', 'line one\nline two', 'Café à Yaoundé', 12.5, '']];
    const text = toTransferCsv(rows, ['One', 'Two', 'Three', 'Four', 'Five', 'Six']);
    assert.ok(text.startsWith('\ufeff"One","Two"'));
    assert.ok(text.includes('"a,b","say ""hi""","line one\nline two","Café à Yaoundé","12.5",""\r\n'));
    assert.ok(text.endsWith('\r\n'));
    assert.deepEqual(parseTransferCsv(text), [['One', 'Two', 'Three', 'Four', 'Five', 'Six'], ['a,b', 'say "hi"', 'line one\nline two', 'Café à Yaoundé', '12.5', '']]);
  });

  test('an empty collection is the header alone', () => {
    assert.equal(toTransferCsv([]), '\ufeff' + TRANSFER_COLUMNS.map((c) => `"${c}"`).join(',') + '\r\n');
  });
});

describe('paths', () => {
  test('collection, id and parent come from the path', () => {
    assert.deepEqual(placeOf('accounts/momo'), { path: 'accounts/momo', collection: 'accounts', id: 'momo', parentId: null });
    assert.deepEqual(placeOf('goals/g1/lineItems/li1'), { path: 'goals/g1/lineItems/li1', collection: 'goals/lineItems', id: 'li1', parentId: 'g1' });
    assert.throws(() => placeOf('accounts'), /not a document path/);
  });

  test('an unknown collection throws, so nothing is dropped quietly', async () => {
    await assert.rejects(buildTransfer({ docs: [{ path: 'mystery/x', data: {} }], exportId: 'x', exportedAt: new Date(0), appVersion: 't' }), /"mystery" is not a collection/);
  });
});

describe('manifest', () => {
  test('counts and SHA-256 match the files; every collection has a file', async () => {
    const pkg = await buildTransfer(sourceInput());
    const byName = new Map(pkg.files.map((f) => [f.name, f.bytes]));
    for (const entry of pkg.manifest.files) {
      const bytes = byName.get(entry.path)!;
      assert.equal(entry.sha256, createHash('sha256').update(bytes).digest('hex'), entry.path);
      assert.equal(parseTransferCsv(new TextDecoder().decode(bytes)).length - 1, entry.count, entry.path);
    }
    assert.deepEqual(pkg.manifest.files.map((f) => f.collection), TRANSFER_COLLECTIONS.map((c) => c.collection));
    assert.equal(pkg.manifest.format, 'dreda-transfer');
    assert.equal(pkg.manifest.version, 1);
    assert.equal(pkg.manifest.timeZone, 'Africa/Douala');
    assert.deepEqual(pkg.manifest.currency, { default: 'XAF', display: 'XAF' });
    assert.equal(pkg.fileName, 'dreda-transfer-2026-12-21.zip');
  });

  test('controls: wallets, debts, months, baskets and stats', async () => {
    const { controls } = (await buildTransfer(sourceInput())).manifest;
    assert.deepEqual(controls.wallets.momo, { startingBalance: 100000, currentBalance: 218900, transactions: 7, transfers: 2 });
    assert.deepEqual(controls.debts['d-aunt'], { principalAmount: 50000, currentBalance: 0, totalRepaid: 50000, repayments: 2 });
    assert.deepEqual(controls.months['2026-11'], {
      income: { count: 2, total: 400000 },
      expense: { count: 4, total: 259500 },
      savings: { count: 1, total: 10000 },
      transfers: { count: 2, total: 16000 },
      excluded: { count: 0, total: 0 },
    });
    assert.deepEqual(controls.months['2026-06'].excluded, { count: 1, total: 50000 });
    assert.deepEqual(controls.baskets, { 'g-bills': { lineItems: 2 }, 'g-debtplans': { lineItems: 1 }, 'g-income': { lineItems: 1 }, 'g-old': { lineItems: 0 } });
    assert.deepEqual(Object.keys(controls.stats.statsMonthly), ['2026-11']);
    assert.deepEqual(controls.stats.stats.home, { totalBalance: 255400, updatedAt: { $ts: '2026-11-30T08:00:00.000Z' } });
  });

  test('the fixture is clean but for its record with no ref', async () => {
    const { warnings } = (await buildTransfer(sourceInput())).manifest;
    assert.deepEqual(warnings, [{ kind: 'no_ref', path: 'transactions/t-market', field: 'ref', detail: 'This record has no ref yet.' }]);
  });

  test('settings other than app, finance, moves and notifications, and Time refs, are left out', async () => {
    const pkg = await buildTransfer(sourceInput());
    const csv = (name: string) => parseTransferCsv(new TextDecoder().decode(pkg.files.find((f) => f.name === name)!.bytes)).slice(1);
    assert.deepEqual(csv('settings.csv').map((r) => r[0]), ['settings/app', 'settings/finance', 'settings/moves', 'settings/notifications']);
    assert.ok(!csv('refs.csv').some((r) => r[0].startsWith('refs/PJ-')));
    assert.equal(csv('refs.csv').length, 3);
  });
});

describe('warnings', () => {
  const docsOf = (list: { path: string; data: Record<string, unknown> }[]): Docs => {
    const out: Docs = new Map();
    for (const d of list) {
      const td: TransferDoc = { ...placeOf(d.path), data: d.data };
      out.set(td.collection, [...(out.get(td.collection) ?? []), td]);
    }
    return out;
  };
  const wallet = { ref: 'WL-X', name: 'MoMo', startingBalance: 0, currentBalance: 0, balanceAdjustments: 0, archived: false };

  test('a wallet whose stored balance differs from the ledger', () => {
    const w = transferWarnings(docsOf([{ path: 'accounts/momo', data: { ...wallet, currentBalance: 900 } }, { path: 'transactions/t1', data: { ref: 'TX-1', accountId: 'momo', amount: 1000, direction: 'Inflow', signedAmount: 1000 } }]));
    assert.deepEqual(w, [{ kind: 'balance_mismatch', path: 'accounts/momo', field: 'currentBalance', detail: 'Stored 900, the ledger gives 1000 (difference 100).' }]);
  });

  test('every link that points at a missing record', () => {
    const w = transferWarnings(
      docsOf([
        { path: 'accounts/momo', data: wallet },
        { path: 'transactions/t1', data: { ref: 'TX-1', accountId: 'momo', amount: 0, signedAmount: 0, bucketItem: { bucketId: 'gone', itemId: 'gone-item' }, linkedDebtId: 'no-debt', fundingLineId: 'no-line', incomeLineId: 'no-income', pairedTransferId: 'no-transfer' } },
        { path: 'transfers/tr1', data: { ref: 'TX-2', fromAccountId: 'momo', toAccountId: 'nowhere', amount: 0, fundingLineId: 'debt:no-loan' } },
        { path: 'debts/d1', data: { ref: 'DB-1', totalRepaid: 0, borrowingTransactionId: 'no-tx', incomeLineId: 'no-line' } },
        { path: 'debts/d1/repayments/r1', data: { amount: 0, transactionId: 'no-tx' } },
        { path: 'goals/g1/lineItems/li1', data: { ref: 'BI-1', goalId: 'g-missing', funding: [{ debtId: 'no-loan' }, { lineId: 'no-line' }] } },
      ])
    );
    const fields = w.filter((x) => x.kind === 'missing_link').map((x) => `${x.path} ${x.field}`);
    assert.deepEqual(fields.sort(), [
      'debts/d1 borrowingTransactionId',
      'debts/d1 incomeLineId',
      'debts/d1/repayments/r1 transactionId',
      'goals/g1/lineItems/li1 funding[0].debtId',
      'goals/g1/lineItems/li1 funding[1].lineId',
      'goals/g1/lineItems/li1 goalId',
      'transactions/t1 bucketItem.bucketId',
      'transactions/t1 bucketItem.itemId',
      'transactions/t1 fundingLineId',
      'transactions/t1 incomeLineId',
      'transactions/t1 linkedDebtId',
      'transactions/t1 pairedTransferId',
      'transfers/tr1 fundingLineId',
      'transfers/tr1 toAccountId',
    ]);
  });

  test('a debt whose totalRepaid differs from its repayments', () => {
    const w = transferWarnings(docsOf([{ path: 'debts/d1', data: { ref: 'DB-1', totalRepaid: 30000 } }, { path: 'debts/d1/repayments/r1', data: { amount: 25000 } }]));
    assert.deepEqual(w, [{ kind: 'repaid_mismatch', path: 'debts/d1', field: 'totalRepaid', detail: 'Stored 30000, its 1 repayment adds up to 25000.' }]);
  });

  test('a record with no ref (the Unaccounted wallet has a reserved one)', () => {
    const w = transferWarnings(docsOf([{ path: 'categories/c1', data: { name: 'Food' } }, { path: 'accounts/unjustified', data: { ...wallet, ref: undefined, isSystemWallet: true } }]));
    assert.deepEqual(w, [{ kind: 'no_ref', path: 'categories/c1', field: 'ref', detail: 'This record has no ref yet.' }]);
  });
});

describe('golden package (test/fixtures/dreda-transfer-v1)', () => {
  test('the fixture has a record in every collection', () => {
    const collections = new Set(source.docs.map((d) => placeOf(d.path).collection));
    for (const c of TRANSFER_COLLECTIONS) assert.ok(collections.has(c.collection), `no ${c.collection} in the fixture`);
  });

  test('the build gives exactly the committed bytes', async () => {
    const pkg = await buildTransfer(sourceInput());
    if (process.env.UPDATE_GOLDEN) {
      if (existsSync(PACKAGE)) rmSync(PACKAGE, { recursive: true });
      mkdirSync(PACKAGE, { recursive: true });
      for (const f of pkg.files) writeFileSync(join(PACKAGE, f.name), f.bytes);
      for (const old of readdirSync(FIXTURE).filter((n) => n.endsWith('.zip'))) rmSync(join(FIXTURE, old));
      writeFileSync(join(FIXTURE, pkg.fileName), pkg.zip);
    }
    assert.deepEqual(readdirSync(PACKAGE).sort(), pkg.files.map((f) => f.name).sort());
    for (const f of pkg.files) assert.ok(Buffer.from(f.bytes).equals(readFileSync(join(PACKAGE, f.name))), `${f.name} differs from the golden package`);
    assert.ok(Buffer.from(pkg.zip).equals(readFileSync(join(FIXTURE, pkg.fileName))), 'the zip differs from the golden one');
  });

  test('the zip stores every file as it is, with its CRC', () => {
    const zipBytes = readFileSync(join(FIXTURE, 'dreda-transfer-2026-12-21.zip'));
    const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
    let at = 0;
    const names: string[] = [];
    while (view.getUint32(at, true) === 0x04034b50) {
      assert.equal(view.getUint16(at + 8, true), 0, 'stored, no compression');
      const crc = view.getUint32(at + 14, true);
      const size = view.getUint32(at + 18, true);
      const nameLength = view.getUint16(at + 26, true);
      const name = zipBytes.subarray(at + 30, at + 30 + nameLength).toString('utf8');
      const body = zipBytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
      assert.equal(crc, crc32(body), name);
      assert.ok(body.equals(readFileSync(join(PACKAGE, name))), name);
      names.push(name);
      at += 30 + nameLength + size;
    }
    assert.equal(names[0], 'manifest.json');
    assert.equal(names.length, readdirSync(PACKAGE).length);
  });

  test('decoding every Record gives back the source document', () => {
    const byPath = new Map(source.docs.map((d) => [d.path, decodeValue(d.data, MAKERS)]));
    let n = 0;
    for (const name of readdirSync(PACKAGE).filter((x) => x.endsWith('.csv'))) {
      const [header, ...rows] = parseTransferCsv(readFileSync(join(PACKAGE, name), 'utf8'));
      assert.deepEqual(header, [...TRANSFER_COLUMNS], name);
      assert.deepEqual(rows.map((r) => r[0]), rows.map((r) => r[0]).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), `${name} is sorted by Path`);
      for (const r of rows) {
        sameValue(decodeRecord(r[8], MAKERS), byPath.get(r[0]), r[0]);
        n++;
      }
    }
    assert.equal(n, 55); // 60 documents, less settings/insights, one Time ref and the 3 stats docs.
  });
});
