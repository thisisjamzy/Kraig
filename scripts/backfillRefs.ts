/**
 * Gives every existing record a ref and a registry entry (brief 3 Dec 2026,
 * data workflow, section 1.2). Idempotent: a record that already has a ref
 * keeps it (and gets its missing entry, if any); a ref is never reused.
 *
 * Dry run by default: prints counts per type and five samples, writes
 * nothing.
 *   TARGET_EMAIL=<email> npx tsx scripts/backfillRefs.ts
 *   TARGET_EMAIL=<email> npx tsx scripts/backfillRefs.ts --apply
 *
 * Unaccounted money (accounts/unjustified) has the reserved ref
 * WL-000000 in the app and is left alone here.
 */

import { db, requireTargetUid, Timestamp } from './lib/adminApp';
import type { DocumentReference, QueryDocumentSnapshot, WriteBatch } from 'firebase-admin/firestore';
import { newRef, isStoredRef, type RefKind } from '../app/src/shared/refs/format';

/** Writes per batch: two per record (the record and its entry). */
const BATCH_WRITES = 450;
const UNJUSTIFIED_WALLET_ID = 'unjustified';

interface Found {
  kind: RefKind;
  doc: QueryDocumentSnapshot;
  /** The record's existing ref, if it has one. */
  existing: string | null;
}

const LABELS: Record<RefKind, string> = {
  area: 'Areas',
  folder: 'Folders',
  project: 'Projects',
  task: 'Tasks',
  recurring: 'Recurring tasks',
  weekPriority: 'Week priorities',
  wallet: 'Wallets',
  category: 'Categories',
  basket: 'Baskets',
  basketItem: 'Basket items',
  transaction: 'Transactions and transfers',
  debt: 'Debts',
};

function labelOf(kind: RefKind, d: Record<string, unknown>): string {
  const text = (d.title ?? d.name ?? d.description ?? d.kind ?? d.type ?? '') as string;
  const amount = typeof d.amount === 'number' ? ` (${d.amount})` : '';
  return `${String(text).slice(0, 40) || '(no name)'}${kind === 'transaction' ? amount : ''}`;
}

function pathUnderUser(ref: DocumentReference): string {
  return ref.path.split('/').slice(2).join('/');
}

async function main() {
  const apply = process.argv.includes('--apply');
  const uid = await requireTargetUid();
  const user = db.collection('users').doc(uid);

  const found: Found[] = [];
  const add = (kind: RefKind | ((d: Record<string, unknown>) => RefKind), docs: QueryDocumentSnapshot[]) => {
    for (const doc of docs) {
      const data = doc.data();
      const k = typeof kind === 'function' ? kind(data) : kind;
      found.push({ kind: k, doc, existing: isStoredRef(data.ref) ? (data.ref as string) : null });
    }
  };

  const [areas, folders, projects, tasks, accounts, categories, baskets, transactions, transfers, debts] = await Promise.all(
    ['areas', 'buckets', 'projects', 'tasks', 'accounts', 'categories', 'goals', 'transactions', 'transfers', 'debts'].map((c) => user.collection(c).get())
  );
  add('area', areas.docs);
  add('folder', folders.docs);
  add('project', projects.docs);
  // A repeating task is a series: RC.
  add((d) => (d.rrule ? 'recurring' : 'task'), tasks.docs);
  add('wallet', accounts.docs.filter((d) => d.id !== UNJUSTIFIED_WALLET_ID));
  add('category', categories.docs);
  add('basket', baskets.docs);
  for (const basket of baskets.docs) add('basketItem', (await basket.ref.collection('lineItems').get()).docs);
  add('transaction', transactions.docs);
  add('transaction', transfers.docs);
  add('debt', debts.docs);

  // Every ref already taken, so a new one never repeats one.
  const registry = await user.collection('refs').get();
  const taken = new Set(registry.docs.map((d) => d.id));
  // A live entry whose record lost (or never got) its ref field.
  const registered = new Map(registry.docs.filter((d) => !d.data().deletedAt).map((d) => [String(d.data().path), d.id]));

  const plan: { kind: RefKind; doc: QueryDocumentSnapshot; ref: string; writeDoc: boolean; writeEntry: boolean }[] = [];
  for (const f of found) {
    const path = pathUnderUser(f.doc.ref);
    if (f.existing) {
      if (!taken.has(f.existing)) plan.push({ kind: f.kind, doc: f.doc, ref: f.existing, writeDoc: false, writeEntry: true });
      continue;
    }
    const known = registered.get(path);
    if (known) {
      plan.push({ kind: f.kind, doc: f.doc, ref: known, writeDoc: true, writeEntry: false });
      continue;
    }
    let ref = newRef(f.kind);
    while (taken.has(ref)) ref = newRef(f.kind);
    taken.add(ref);
    plan.push({ kind: f.kind, doc: f.doc, ref, writeDoc: true, writeEntry: true });
  }

  console.log(`${apply ? 'Applying' : 'Dry run'} for ${uid.slice(0, 6)}…: ${found.length} records, ${registry.size} registry entries already.`);
  console.log('');
  console.log('Type'.padEnd(28) + 'Records'.padStart(8) + 'Have ref'.padStart(10) + 'New refs'.padStart(10) + 'Repair'.padStart(12));
  const kinds = [...new Set(found.map((f) => f.kind))];
  for (const kind of Object.keys(LABELS) as RefKind[]) {
    if (!kinds.includes(kind)) continue;
    const all = found.filter((f) => f.kind === kind);
    const p = plan.filter((x) => x.kind === kind);
    console.log(
      LABELS[kind].padEnd(28) +
        String(all.length).padStart(8) +
        String(all.filter((f) => f.existing).length).padStart(10) +
        String(p.filter((x) => x.writeDoc && x.writeEntry).length).padStart(10) +
        String(p.filter((x) => !(x.writeDoc && x.writeEntry)).length).padStart(12)
    );
  }
  const writes = plan.reduce((n, x) => n + (x.writeDoc ? 1 : 0) + (x.writeEntry ? 1 : 0), 0);
  console.log('');
  console.log(`Writes: ${writes} in ${Math.ceil(writes / BATCH_WRITES)} batches of up to ${BATCH_WRITES}.`);
  console.log('');
  console.log('Five samples:');
  const step = Math.max(1, Math.floor(plan.length / 5));
  for (let i = 0; i < plan.length && i / step < 5; i += step) {
    const x = plan[i];
    console.log(`  ${x.ref}  ${LABELS[x.kind].padEnd(28)} ${labelOf(x.kind, x.doc.data())}  (${pathUnderUser(x.doc.ref)})`);
  }

  if (!apply) {
    console.log('');
    console.log('Nothing written. Run with --apply to write.');
    return;
  }

  let batch: WriteBatch = db.batch();
  let inBatch = 0;
  let done = 0;
  const flush = async () => {
    if (!inBatch) return;
    await batch.commit();
    done += inBatch;
    console.log(`  ${done} of ${writes} writes`);
    batch = db.batch();
    inBatch = 0;
  };
  for (const x of plan) {
    if (inBatch + 2 > BATCH_WRITES) await flush();
    const ref = x.doc.ref;
    if (x.writeEntry) {
      batch.set(user.collection('refs').doc(x.ref), {
        kind: x.kind,
        collection: ref.parent.id,
        docId: ref.id,
        path: pathUnderUser(ref),
        createdAt: Timestamp.now(),
        deletedAt: null,
      });
      inBatch++;
    }
    if (x.writeDoc) {
      // updatedAt is left alone: a backfill is not a change to the record.
      batch.update(ref, { ref: x.ref });
      inBatch++;
    }
  }
  await flush();
  console.log('Done.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
