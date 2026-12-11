/**
 * Exports one account's data to JSON: the users/{uid} document and every
 * subcollection under it, at any depth. Read only. Timestamps become
 * { _timestamp: ISO string }, references { _ref: path }.
 *   TARGET_EMAIL=<email> npx tsx scripts/exportAccount.ts <out.json>
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { db, requireTargetUid, Timestamp } from './lib/adminApp';
import { DocumentReference } from 'firebase-admin/firestore';

type Tree = { data: unknown; collections: Record<string, Record<string, Tree>> };

function plain(v: unknown): unknown {
  if (v instanceof Timestamp) return { _timestamp: v.toDate().toISOString() };
  if (v instanceof DocumentReference) return { _ref: v.path };
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

let count = 0;
async function exportDoc(ref: FirebaseFirestore.DocumentReference): Promise<Tree> {
  const snap = await ref.get();
  if (snap.exists) count += 1;
  const collections: Tree['collections'] = {};
  for (const col of await ref.listCollections()) {
    collections[col.id] = {};
    for (const d of await col.listDocuments()) collections[col.id][d.id] = await exportDoc(d);
  }
  return { data: snap.exists ? plain(snap.data()) : null, collections };
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error('Usage: exportAccount.ts <out.json>');
  const uid = await requireTargetUid();
  const tree = await exportDoc(db.collection('users').doc(uid));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ exportedAt: new Date().toISOString(), uid, documents: count, user: tree }, null, 1));
  console.log(`Exported ${count} documents to ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
