/**
 * Test data for screenshots, in the Firebase emulator only (never a real
 * project): one signed-up user with an area, folder, project, tasks for
 * next week (a block, an overdue task, a task with no day, a repeating
 * standup), a wallet, a category, a transaction, a basket and a basket
 * item, every record with its ref and registry entry.
 *
 * Run with the emulators up (project demo-dreda):
 *   FIRESTORE_EMULATOR_HOST=localhost:8080 FIREBASE_AUTH_EMULATOR_HOST=localhost:9099 \
 *     npx tsx scripts/seedScreens.ts
 *
 * Prints the ids the screenshot script needs as JSON.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp, FieldValue } from 'firebase-admin/firestore';
import { checkChar } from '../app/src/shared/refs/format';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('Refusing to run: FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST must point at the emulator.');
  process.exit(1);
}

export const PROJECT = 'demo-dreda';
export const EMAIL = 'screens@example.test';
// A throwaway password for the local emulator's test user only.
export const PASSWORD = 'screens-test-only';

initializeApp({ projectId: PROJECT });
const db = getFirestore();
const auth = getAuth();

/** A fixed, valid ref per record so screenshots are stable. */
const ref = (prefix: string, body: string) => `${prefix}-${body}${checkChar(body)}`;
/** A Douala (UTC+1) wall time as a Timestamp. */
const at = (y: number, m: number, d: number, h = 0, min = 0) => Timestamp.fromMillis(Date.UTC(y, m - 1, d, h - 1, min));

async function main() {
  let uid: string;
  try {
    uid = (await auth.getUserByEmail(EMAIL)).uid;
  } catch {
    uid = (await auth.createUser({ uid: 'screens-user', email: EMAIL, password: PASSWORD, displayName: 'Sam Screens' })).uid;
  }
  const user = db.collection('users').doc(uid);
  const batch = db.batch();
  const set = (path: string, data: Record<string, unknown>) => batch.set(user.collection(path.split('/')[0]).doc(path.split('/').slice(1).join('/')), data);
  const registry = (r: string, kind: string, collection: string, docId: string, path: string) =>
    set(`refs/${r}`, { kind, collection, docId, path, createdAt: FieldValue.serverTimestamp(), deletedAt: null });
  const now = Timestamp.now();

  batch.set(user, { email: EMAIL, name: 'Sam Screens', archived: false, createdAt: now, lastLoginAt: now });
  set('settings/app', { defaultCurrency: 'XAF', displayCurrency: 'XAF', timezone: 'Africa/Douala', householdName: "Sam's ledger" });
  set('settings/insights', { workStart: '08:00', workEnd: '18:00', capacityHours: 8 });
  for (const [code, rateToBase] of [['XAF', 1], ['EUR', 655.957], ['USD', 605]] as const) set(`exchangeRates/${code}`, { rateToBase, notes: '', updatedAt: now });

  // ---- Time ----
  const R = {
    area: ref('AR', '1EWG7'),
    folder: ref('FD', '2ABCD'),
    project: ref('PJ', '3XYZQ'),
    t1: ref('TK', 'AAAA1'),
    t2: ref('TK', 'BBBB2'),
    t3: ref('TK', 'CCCC3'),
    t4: ref('TK', 'DDDD4'),
    s1: ref('RC', '7K2QX'),
    wallet: ref('WL', 'MTN01'),
    category: ref('CT', 'TRNS1'),
    tx: ref('TX', 'PVES7'),
    basket: ref('BK', 'CAR01'),
    item: ref('BI', 'KGDHZ'),
  };
  set('areas/a1', { ref: R.area, name: 'Work', emoji: null, color: 'blue', description: 'Paid work', archived: false, createdAt: now, updatedAt: now });
  registry(R.area, 'area', 'areas', 'a1', 'areas/a1');
  set('buckets/f1', { ref: R.folder, name: 'Clients', emoji: null, color: 'blue', description: 'Client work', areaId: 'a1', archived: false, createdAt: now, updatedAt: now });
  registry(R.folder, 'folder', 'buckets', 'f1', 'buckets/f1');
  set('projects/p1', {
    ref: R.project, name: 'Website relaunch', emoji: null, areaId: 'a1', bucketId: 'f1', color: 'blue', priority: 'High',
    startDate: at(2026, 11, 16), endDate: at(2026, 12, 18), originalEndDate: at(2026, 12, 18), rescheduleCount: 0, status: 'Active',
    description: 'The new public site', createdAt: now, updatedAt: now,
  });
  registry(R.project, 'project', 'projects', 'p1', 'projects/p1');
  const task = (id: string, r: string, extra: Record<string, unknown>) => {
    set(`tasks/${id}`, {
      ref: r, title: 'Task', emoji: null, type: 'ToDo', priority: 'Medium', projectId: 'p1', areaId: 'a1', bucketId: 'f1', parentTaskId: null,
      done: false, status: 'Pending', startTime: null, dueDate: null, allDay: false, originalDueDate: null, rescheduleCount: 0, completedAt: null,
      calendarEventId: null, dependsOnTaskId: null, estimatedCost: null, linkedTransactionId: null, notes: '', tags: [], archived: false,
      createdBy: uid, createdAt: now, updatedAt: now, ...extra,
    });
    registry(r, extra.rrule ? 'recurring' : 'task', 'tasks', id, `tasks/${id}`);
  };
  task('t1', R.t1, { title: 'Draft the homepage copy', startTime: at(2026, 12, 8, 10), dueDate: at(2026, 12, 8, 11, 30), timeMode: 'blocked', deadline: '2026-12-11', priority: 'High', notes: 'Hero, three sections, footer.' });
  task('t2', R.t2, { title: 'Send the November invoice', dueDate: at(2026, 12, 4, 17) });
  task('t3', R.t3, { title: 'Write the launch report', dueDate: at(2026, 11, 25, 17), rescheduleCount: 2 });
  task('t4', R.t4, { title: 'Ask the printer for a quote' });
  task('s1', R.s1, { title: 'Team standup', type: 'Meeting', rrule: 'FREQ=WEEKLY;BYDAY=MO', startTime: at(2026, 11, 2, 9), dueDate: at(2026, 11, 2, 9, 30), timeMode: 'blocked' });

  // ---- Money ----
  set('accounts/acc1', { ref: R.wallet, name: 'MTN MoMo', type: 'Mobile money', currency: 'XAF', startingBalance: 250_000, currentBalance: 246_000, notes: '', archived: false, createdAt: now, updatedAt: now });
  registry(R.wallet, 'wallet', 'accounts', 'acc1', 'accounts/acc1');
  set('categories/c1', { ref: R.category, name: 'Transport', transactionType: 'Expense', group: null, archived: false, createdAt: now });
  registry(R.category, 'category', 'categories', 'c1', 'categories/c1');
  set('transactions/tx1', {
    ref: R.tx, date: at(2026, 12, 2, 8, 15), type: 'Expense', description: 'Douala to Limbe commute', accountId: 'acc1', categoryId: 'c1',
    amount: 4000, direction: 'Outflow', signedAmount: -4000, currency: 'XAF', month: '2026-12', createdBy: uid, createdAt: now, updatedAt: now,
  });
  registry(R.tx, 'transaction', 'transactions', 'tx1', 'transactions/tx1');
  set('goals/g1', {
    ref: R.basket, name: 'Buy a new car', description: 'For family trips', totalAmount: 1_000_000, lineItemCount: 1, completedLineItemCount: 0,
    amountCompleted: 0, currency: 'XAF', deadline: at(2027, 4, 1), archived: false, createdAt: now, updatedAt: now,
  });
  registry(R.basket, 'basket', 'goals', 'g1', 'goals/g1');
  set('goals/g1/lineItems/i1', {
    ref: R.item, goalId: 'g1', name: 'Final payment', description: '', amount: 600_000, accountId: 'acc1', dueDate: at(2026, 12, 20), rank: 1,
    priority: 'High', necessity: 'MustHave', completed: false, completedAt: null, expenseId: null, createdAt: now, updatedAt: now,
  });
  registry(R.item, 'basketItem', 'lineItems', 'i1', 'goals/g1/lineItems/i1');

  await batch.commit();
  console.log(JSON.stringify({ uid, refs: R }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
