/**
 * Read-only (brief "funding and planned debt", 3.1): how many debts read as
 * active and how many as settled. No migration is written: a debt without
 * `status` already reads as active, and 'planned' / 'not_happened' are new
 * values only planned debts get. Settled: written off or forgiven
 * (settledEvent) or paid off (paidOffAt, or nothing left to pay).
 *   TARGET_EMAIL=<email> npx tsx scripts/countDebtStatuses.ts
 */

import { db, requireTargetUid } from './lib/adminApp';

async function main() {
  const uid = await requireTargetUid();
  const snap = await db.collection('users').doc(uid).collection('debts').get();
  const counts: Record<string, number> = {};
  let archived = 0;
  for (const doc of snap.docs) {
    const d = doc.data();
    if (d.archivedAt) archived++;
    const kind = d.status === 'planned' || d.status === 'not_happened' ? d.status : d.settledEvent || d.status === 'forgiven' || d.status === 'cancelled' ? 'settled (written off or forgiven)' : d.paidOffAt || (d.currentBalance ?? 0) <= 0 ? 'settled (paid off)' : 'active';
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  console.log(`${snap.size} debts (${archived} archived).`);
  for (const [k, n] of Object.entries(counts)) console.log(`  ${k}: ${n}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
