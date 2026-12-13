// Security Rules tests (firestore.rules) — the real access boundary now
// (PRD-FIREBASE.md section 9), so this is the thing actually worth testing,
// not any particular screen's code. Run against the Firestore emulator via
// `npm run test:rules` at the repo root (spins the emulator up and down via
// `firebase emulators:exec`).
//
// Every ledger collection (accounts, categories, transactions, transfers,
// budgetRules, settings, exchangeRates, stats*) is a subcollection of
// users/{uid} — each account's data is private, never shared with any other
// account (see firestore.rules' and refs.ts's headers). Every test below
// reaches into a specific uid's own subtree, `users/{uid}/accounts/...`
// etc., never a top-level collection.

import { after, before, beforeEach, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';

let testEnv: RulesTestEnvironment;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'dreda-rules-test',
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

const ACTIVE_UID = 'active-user';
const ARCHIVED_UID = 'archived-user';
const OTHER_UID = 'other-user';

async function seedActiveUser(uid: string, archived = false) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users', uid), {
      email: `${uid}@example.com`,
      name: 'Test User',
      archived,
    });
  });
}

async function seedAccount(uid: string, id: string, extra: Record<string, unknown> = {}) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users', uid, 'accounts', id), {
      name: 'Wallet',
      type: 'Wallet',
      currency: 'XAF',
      startingBalance: 0,
      currentBalance: 1000,
      notes: '',
      archived: false,
      ...extra,
    });
  });
}

describe('activeUser() gate — signed out / not yet an active user', () => {
  it('denies every read and write with no auth at all', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'users', ACTIVE_UID, 'accounts', 'acc1')));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'accounts', 'acc1'), { name: 'x' }));
  });

  it('denies reads/writes for a signed-in user with no users/{uid} doc yet', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(getDoc(doc(db, 'users', ACTIVE_UID, 'accounts', 'acc1')));
    await assertFails(
      setDoc(doc(db, 'users', ACTIVE_UID, 'transactions', 'txn1'), {
        amount: 10,
        direction: 'Outflow',
        accountId: 'acc1',
        createdBy: ACTIVE_UID,
      })
    );
  });

  it('denies everything for an archived user', async () => {
    await seedActiveUser(ARCHIVED_UID, true);
    await seedAccount(ARCHIVED_UID, 'acc1');
    const db = testEnv.authenticatedContext(ARCHIVED_UID).firestore();
    await assertFails(getDoc(doc(db, 'users', ARCHIVED_UID, 'accounts', 'acc1')));
  });
});

describe('per-user isolation — one account can never reach another\'s subtree', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
    await seedActiveUser(OTHER_UID);
  });

  it('denies reading another user\'s accounts/categories/transactions/budgetRules', async () => {
    await seedAccount(OTHER_UID, 'acc1');
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(getDoc(doc(db, 'users', OTHER_UID, 'accounts', 'acc1')));
    await assertFails(getDoc(doc(db, 'users', OTHER_UID, 'categories', 'cat1')));
    await assertFails(getDoc(doc(db, 'users', OTHER_UID, 'transactions', 'txn1')));
    await assertFails(getDoc(doc(db, 'users', OTHER_UID, 'budgetRules', 'rule1')));
  });

  it('denies writing into another user\'s accounts, even though the caller is active', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'users', OTHER_UID, 'accounts', 'acc1'), {
        name: 'Hijacked',
        type: 'Wallet',
        currency: 'XAF',
        startingBalance: 0,
        currentBalance: 0,
        notes: '',
        archived: false,
      })
    );
  });
});

describe('accounts', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  it('lets an active user read and create their own', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'users', ACTIVE_UID, 'accounts', 'acc1'), {
        name: 'Wallet',
        type: 'Wallet',
        currency: 'XAF',
        startingBalance: 0,
        currentBalance: 0,
        notes: '',
        archived: false,
      })
    );
    await assertSucceeds(getDoc(doc(db, 'users', ACTIVE_UID, 'accounts', 'acc1')));
  });

  it('allows a client update that changes currentBalance (Spark plan: client-maintained, see firestore.rules header)', async () => {
    await seedAccount(ACTIVE_UID, 'acc1', { currentBalance: 1000 });
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, 'users', ACTIVE_UID, 'accounts', 'acc1'), { currentBalance: 2000 }));
  });

  it('never allows delete, even for the account\'s own active user', async () => {
    await seedAccount(ACTIVE_UID, 'acc1');
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'users', ACTIVE_UID, 'accounts', 'acc1')));
  });
});

describe('transactions', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  it('rejects create with amount <= 0', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'users', ACTIVE_UID, 'transactions', 'txn1'), {
        amount: 0,
        direction: 'Outflow',
        accountId: 'acc1',
        createdBy: ACTIVE_UID,
      })
    );
  });

  it('rejects create where createdBy is not the caller', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'users', ACTIVE_UID, 'transactions', 'txn1'), {
        amount: 10,
        direction: 'Outflow',
        accountId: 'acc1',
        createdBy: OTHER_UID,
      })
    );
  });

  it('accepts a well-formed create, deliberately without signedAmount/month', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'users', ACTIVE_UID, 'transactions', 'txn1'), {
        amount: 10,
        direction: 'Outflow',
        accountId: 'acc1',
        categoryId: 'cat1',
        createdBy: ACTIVE_UID,
      })
    );
  });

  it('allows delete for the account\'s own active user', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', ACTIVE_UID, 'transactions', 'txn1'), {
        amount: 10,
        direction: 'Outflow',
        accountId: 'acc1',
        createdBy: ACTIVE_UID,
      });
    });
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'users', ACTIVE_UID, 'transactions', 'txn1')));
  });
});

describe('budgetRules (legacy — PRD-BUDGETS-V2.md)', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', ACTIVE_UID, 'budgetRules', 'rule1'), {
        budgetedAmount: 100,
        frequency: 'Monthly',
        archived: true,
      });
    });
  });

  it('stays readable as history', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'users', ACTIVE_UID, 'budgetRules', 'rule1')));
  });

  it('rejects every client write', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'users', ACTIVE_UID, 'budgetRules', 'rule2'), { budgetedAmount: 100, frequency: 'Monthly' })
    );
    await assertFails(deleteDoc(doc(db, 'users', ACTIVE_UID, 'budgetRules', 'rule1')));
  });
});

describe('allocations (PRD-BUDGETS-V2.md section 4.4)', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  const valid = {
    month: '2026-09',
    months: ['2026-09'],
    from: { kind: 'pool' },
    to: { kind: 'item', bucketId: 'b1', itemId: 'i1', month: '2026-09' },
    amount: 50,
    currency: 'XAF',
    reason: 'cover_overspend',
    transferId: null,
    note: '',
    createdBy: ACTIVE_UID,
  };

  it('lets an active user create, read and revert their own, but never delete', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const ref = doc(db, 'users', ACTIVE_UID, 'allocations', 'a1');
    await assertSucceeds(setDoc(ref, valid));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(setDoc(ref, { ...valid, revertedAt: new Date() }));
    await assertFails(deleteDoc(ref));
  });

  it('rejects a non-positive amount or a missing months list', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'allocations', 'a2'), { ...valid, amount: 0 }));
    const { months: _months, ...withoutMonths } = valid;
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'allocations', 'a3'), withoutMonths));
  });

  it('denies another user', async () => {
    const db = testEnv.authenticatedContext(OTHER_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'allocations', 'a4'), { ...valid, createdBy: OTHER_UID }));
  });
});

describe('projects', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  it('lets an active user delete their own project for good', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const ref = doc(db, 'users', ACTIVE_UID, 'projects', 'p1');
    await assertSucceeds(setDoc(ref, { name: 'Trip', status: 'Active', description: 'x' }));
    await assertSucceeds(deleteDoc(ref));
  });

  it('denies another user deleting it', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users', ACTIVE_UID, 'projects', 'p2'), { name: 'Trip', status: 'Active', description: 'x' });
    });
    const db = testEnv.authenticatedContext(OTHER_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'users', ACTIVE_UID, 'projects', 'p2')));
  });
});

describe('refs (record ID registry, brief 3 Dec 2026)', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  const entry = () => ({ kind: 'project', collection: 'projects', docId: 'p1', path: 'projects/p1', createdAt: serverTimestamp(), deletedAt: null });

  it('lets an active user register a new ref', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'refs', 'PJ-7K2QX0'), entry()));
  });

  it('refuses a second set() on a taken ref, so a ref is never reused', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const ref = doc(db, 'users', ACTIVE_UID, 'refs', 'PJ-7K2QX0');
    await assertSucceeds(setDoc(ref, entry()));
    await assertFails(setDoc(ref, { ...entry(), docId: 'p2', path: 'projects/p2' }));
  });

  it('allows marking deleted and moving, never changing kind or deleting the entry', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const ref = doc(db, 'users', ACTIVE_UID, 'refs', 'PJ-7K2QX0');
    await assertSucceeds(setDoc(ref, entry()));
    await assertSucceeds(updateDoc(ref, { deletedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { docId: 'p9', path: 'projects/p9' }));
    await assertFails(updateDoc(ref, { kind: 'task' }));
    await assertFails(deleteDoc(ref));
  });

  it('denies another user', async () => {
    const db = testEnv.authenticatedContext(OTHER_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'refs', 'PJ-7K2QX0'), entry()));
  });
});

describe('weekPriorities and exports (Time file, brief 3 Dec 2026)', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  it('keeps a week priority ranked 1 to 3', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const ref = doc(db, 'users', ACTIVE_UID, 'weekPriorities', 'w1');
    await assertSucceeds(setDoc(ref, { week: '2026-W50', rank: 1, title: 'Ship the site', status: 'Open' }));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'weekPriorities', 'w2'), { week: '2026-W50', rank: 4, title: 'Too many', status: 'Open' }));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(deleteDoc(ref));
  });

  it('lets an export snapshot change only its Plan your week stage', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const ref = doc(db, 'users', ACTIVE_UID, 'exports', 'e1');
    await assertSucceeds(setDoc(ref, { mode: 'time', schema: 'dreda-time/1', week: '2026-W50', timeZone: 'Africa/Douala', sheets: { tasks: [] }, stage: 'exported', createdAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { stage: 'promptCopied', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { sheets: { tasks: [{ id: 'TK-AAAAA1', values: {} }] } }));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'exports', 'e2'), { mode: 'both', sheets: {} }));
  });

  it('keeps a long export snapshot in pages that never change', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const part = doc(db, 'users', ACTIVE_UID, 'exports', 'm1', 'parts', 'p000');
    await assertSucceeds(setDoc(part, { sheet: 'transactions', index: 0, rows: [{ id: 'TX-AAAAA1', values: { amount: 4500 } }] }));
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'exports', 'm1'), { mode: 'money', schema: 'dreda-money/1', timeZone: 'Africa/Douala', sheets: {}, parts: 1, createdAt: serverTimestamp() }));
    await assertSucceeds(getDoc(part));
    await assertFails(updateDoc(part, { rows: [] }));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'exports', 'm1', 'parts', 'p001'), { sheet: 'transactions', index: 1, rows: [], extra: true }));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'exports', 'm1', 'parts', 'p002'), { sheet: 'transactions', index: '2', rows: [] }));
    const other = testEnv.authenticatedContext(OTHER_UID).firestore();
    await assertFails(getDoc(doc(other, 'users', ACTIVE_UID, 'exports', 'm1', 'parts', 'p000')));
    await assertFails(setDoc(doc(other, 'users', ACTIVE_UID, 'exports', 'm1', 'parts', 'p009'), { sheet: 'transactions', index: 9, rows: [] }));
  });

  it('denies another user', async () => {
    const db = testEnv.authenticatedContext(OTHER_UID).firestore();
    await assertFails(getDoc(doc(db, 'users', ACTIVE_UID, 'exports', 'e1')));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'weekPriorities', 'w1'), { week: '2026-W50', rank: 1, title: 'x', status: 'Open' }));
  });
});

describe('overspendJustifications (Cover or justify)', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  const valid = {
    month: '2026-09',
    bucketId: 'b1',
    itemId: 'i1',
    currency: 'XAF',
    overspendAmount: 12000,
    coveredByAdjustments: 8000,
    externalSources: [{ source: 'savings_outside_plan', amount: 4000 }],
    uncoveredAmount: 0,
    items: [{ itemId: 'i1', overspend: 12000, covered: 8000, external: 4000, uncovered: 0 }],
    adjustmentIds: ['a1'],
    reason: 'price_increase',
    awareness: 'discovered_later',
    noticedOn: new Date(),
    avoidability: 'partly',
    note: '',
    attachments: [],
    status: 'settled',
    followsUp: [],
    createdBy: ACTIVE_UID,
  };

  it('lets an active user create, read and revert their own, but never delete', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const ref = doc(db, 'users', ACTIVE_UID, 'overspendJustifications', 'j1');
    await assertSucceeds(setDoc(ref, valid));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(setDoc(ref, { ...valid, status: 'reverted', revertedAt: new Date() }));
    await assertFails(deleteDoc(ref));
  });

  it('rejects an unknown reason, awareness, avoidability or status', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const ref = (id: string) => doc(db, 'users', ACTIVE_UID, 'overspendJustifications', id);
    await assertFails(setDoc(ref('j2'), { ...valid, reason: 'because' }));
    await assertFails(setDoc(ref('j3'), { ...valid, awareness: 'never' }));
    await assertFails(setDoc(ref('j4'), { ...valid, avoidability: 'maybe' }));
    await assertFails(setDoc(ref('j5'), { ...valid, status: 'deleted' }));
    await assertFails(setDoc(ref('j6'), { ...valid, overspendAmount: 0 }));
  });

  it('denies another user', async () => {
    const db = testEnv.authenticatedContext(OTHER_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'overspendJustifications', 'j7'), { ...valid, createdBy: OTHER_UID }));
  });
});

describe('materialized stats — client-maintained (Spark plan, see firestore.rules header)', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  it('lets an active user read and write their own stats/statsMonthly', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'stats', 'home'), { totalBalanceBase: 999 }));
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'statsMonthly', '2026-08'), { totalIncome: 999 }));
    // statsBudgetProgress is legacy and read-only now (PRD-BUDGETS-V2.md).
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'statsBudgetProgress', '2026-08'), { rule1: {} }));
  });

  it('denies reading or writing another user\'s stats', async () => {
    await seedActiveUser(OTHER_UID);
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', OTHER_UID, 'stats', 'home'), { totalBalanceBase: 0 });
    });
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(getDoc(doc(db, 'users', OTHER_UID, 'stats', 'home')));
    await assertFails(setDoc(doc(db, 'users', OTHER_UID, 'stats', 'home'), { totalBalanceBase: 999 }));
  });

  it('still blocks a non-active (archived) user from writing their own stats', async () => {
    await seedActiveUser(ARCHIVED_UID, true);
    const db = testEnv.authenticatedContext(ARCHIVED_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', ARCHIVED_UID, 'stats', 'home'), { totalBalanceBase: 999 }));
  });
});

describe('calendarEvents (Google Calendar sync mirrors)', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  const mirror = (extra: Record<string, unknown> = {}) => ({
    googleEventId: 'g1',
    title: 'Client call',
    kind: 'meeting',
    source: 'google',
    allDay: false,
    blocksTime: true,
    startAt: new Date('2026-09-29T10:00:00Z'),
    endAt: new Date('2026-09-29T11:00:00Z'),
    ...extra,
  });

  it('lets an active user write, edit app fields on, and delete their own mirrors', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    const ref = doc(db, 'users', ACTIVE_UID, 'calendarEvents', 'g1');
    await assertSucceeds(setDoc(ref, mirror()));
    await assertSucceeds(updateDoc(ref, { notes: 'Bring the plan', linkedTaskId: 't1', linkedProjectId: null }));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(deleteDoc(ref));
  });

  it('rejects a mirror with wrong field types', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'calendarEvents', 'g2'), mirror({ startAt: '2026-09-29' })));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'calendarEvents', 'g3'), mirror({ kind: 'party' })));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'calendarEvents', 'g4'), mirror({ notes: 42 })));
  });

  it('denies another user\'s mirrors', async () => {
    await seedActiveUser(OTHER_UID);
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', OTHER_UID, 'calendarEvents', 'g1'), mirror()));
    await assertFails(getDoc(doc(db, 'users', OTHER_UID, 'calendarEvents', 'g1')));
  });
});

describe('settings and exchangeRates', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
  });

  it('lets an active user read/write their own settings/exchangeRates', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'users', ACTIVE_UID, 'settings', 'app'), {
        totalBudget: 0,
        defaultCurrency: 'XAF',
        displayCurrency: 'XAF',
        timezone: 'UTC',
        householdName: 'Test',
      })
    );
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'exchangeRates', 'XAF'), { rateToBase: 1 }));
  });

  it('denies reading another user\'s settings', async () => {
    await seedActiveUser(OTHER_UID);
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', OTHER_UID, 'settings', 'app'), { defaultCurrency: 'XAF' });
    });
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(getDoc(doc(db, 'users', OTHER_UID, 'settings', 'app')));
  });
});

describe('users/{uid}', () => {
  it('lets a signed-in user read their own doc even before it exists', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'users', ACTIVE_UID)));
  });

  it('denies reading another user\'s doc', async () => {
    await seedActiveUser(OTHER_UID);
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(getDoc(doc(db, 'users', OTHER_UID)));
  });

  it('lets a signed-in user create their own doc, non-archived only (Spark plan: no onCreate trigger, see src/shared/firestore/ensureUserDoc.ts)', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID), { email: 'x', name: 'x', archived: false }));
  });

  it('never lets a client create their own doc pre-archived', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID), { email: 'x', name: 'x', archived: true }));
  });

  it('never lets a client create a doc for a different uid', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', OTHER_UID), { email: 'x', name: 'x', archived: false }));
  });

  it('allows updating only name/lastLoginAt, never archived', async () => {
    await seedActiveUser(ACTIVE_UID);
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, 'users', ACTIVE_UID), { name: 'New Name' }));
    await assertFails(updateDoc(doc(db, 'users', ACTIVE_UID), { archived: true }));
  });

  it('denies updating a different user\'s doc', async () => {
    await seedActiveUser(OTHER_UID);
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(updateDoc(doc(db, 'users', OTHER_UID), { name: 'Hijacked' }));
  });

  it('lets an active user read and write their own private/pin doc (Spark plan: client-side bcrypt now, see src/shared/config/pinCallable.ts)', async () => {
    await seedActiveUser(ACTIVE_UID);
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'private', 'pin'), { pinHash: 'x' }));
    await assertSucceeds(getDoc(doc(db, 'users', ACTIVE_UID, 'private', 'pin')));
  });

  it('denies reading or writing another user\'s private/pin doc', async () => {
    await seedActiveUser(ACTIVE_UID);
    await seedActiveUser(OTHER_UID);
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', OTHER_UID, 'private', 'pin'), { pinHash: 'x' });
    });
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(getDoc(doc(db, 'users', OTHER_UID, 'private', 'pin')));
    await assertFails(setDoc(doc(db, 'users', OTHER_UID, 'private', 'pin'), { pinHash: 'y' }));
  });

  it('denies an archived user reading or writing even their own private/pin doc', async () => {
    await seedActiveUser(ARCHIVED_UID, true);
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', ARCHIVED_UID, 'private', 'pin'), { pinHash: 'x' });
    });
    const db = testEnv.authenticatedContext(ARCHIVED_UID).firestore();
    await assertFails(getDoc(doc(db, 'users', ARCHIVED_UID, 'private', 'pin')));
    await assertFails(setDoc(doc(db, 'users', ARCHIVED_UID, 'private', 'pin'), { pinHash: 'y' }));
  });
});

describe('debt repayments', () => {
  const path = ['users', ACTIVE_UID, 'debts', 'debt1', 'repayments', 'rep1'] as const;
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), ...path), { debtId: 'debt1', amount: 75000, notes: '', transactionId: null, toInterest: 6400, toPrincipal: 68600 });
    });
  });

  it('allows the interest split to be worked out again', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, ...path), { toInterest: 5000, toPrincipal: 70000 }));
  });

  it('allows its note to be edited (D08R)', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, ...path), { notes: 'Paid at the branch' }));
  });

  it('never allows the amount to change', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(updateDoc(doc(db, ...path), { amount: 1 }));
  });

  it('lets its own user delete it (Undo, Delete repayment), and nobody else', async () => {
    await seedActiveUser(OTHER_UID);
    await assertFails(deleteDoc(doc(testEnv.authenticatedContext(OTHER_UID).firestore(), ...path)));
    await assertSucceeds(deleteDoc(doc(testEnv.authenticatedContext(ACTIVE_UID).firestore(), ...path)));
  });
});

describe('money planning collections (brief dec 10, rev 4): owner only', () => {
  beforeEach(async () => {
    await seedActiveUser(ACTIVE_UID);
    await seedActiveUser(OTHER_UID);
  });

  it('lets the owner write income lines, savings goals and move resolutions, and nobody else', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'incomeLines', 'salary'), { name: 'Salary', amount: 600000, kind: 'salary', mode: 'lump_sum', walletId: 'sgc' }));
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'savingsGoals', 'ef'), { name: 'Emergency fund', target: 1000000, walletId: 'afl', sources: [] }));
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'moveResolutions', 'r1'), { fromWalletId: 'sgc', toWalletId: 'uba', month: '2026-12', how: 'from_wallet', amount: 54000 }));
    await assertFails(setDoc(doc(db, 'users', OTHER_UID, 'incomeLines', 'x'), { name: 'X', amount: 1 }));
    await assertFails(getDoc(doc(db, 'users', OTHER_UID, 'savingsGoals', 'x')));
    await assertFails(setDoc(doc(db, 'users', OTHER_UID, 'moveResolutions', 'x'), { month: '2026-12', amount: 1 }));
  });

  it('refuses malformed documents and deleting lines and goals (they archive)', async () => {
    const db = testEnv.authenticatedContext(ACTIVE_UID).firestore();
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'incomeLines', 'bad'), { name: 'No amount' }));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'savingsGoals', 'bad'), { name: 'No target', walletId: 'afl' }));
    await assertFails(setDoc(doc(db, 'users', ACTIVE_UID, 'moveResolutions', 'bad'), { month: '2026-12', amount: 0 }));
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'incomeLines', 'salary'), { name: 'Salary', amount: 1 }));
    await assertFails(deleteDoc(doc(db, 'users', ACTIVE_UID, 'incomeLines', 'salary')));
    await assertSucceeds(setDoc(doc(db, 'users', ACTIVE_UID, 'moveResolutions', 'r1'), { month: '2026-12', amount: 1 }));
    await assertSucceeds(deleteDoc(doc(db, 'users', ACTIVE_UID, 'moveResolutions', 'r1')));
  });
});
