/**
 * Money planning migration (brief dreda-money-planning-build-dec-10.md,
 * revision 4). Works out the plan in app/src/shared/budget/
 * moneyPlanningMigration.ts and prints its counts.
 *
 * Dry run by default: reads only, writes nothing.
 *   TARGET_EMAIL=<email> npx tsx scripts/migrateMoneyPlanning.ts
 * Writes the plan (only once the owner has seen the dry run and said so):
 *   TARGET_EMAIL=<email> npx tsx scripts/migrateMoneyPlanning.ts --apply
 *
 * --apply copies income lines (same ids), moves loan funding to
 * { debtId } and marks each debt fundingMovedAt. Nothing is deleted.
 * The old Income baskets are archived only with --archive-income-baskets,
 * once Phase 2's screens read incomeLines: today's funding picker and month
 * budget skip archived baskets, so archiving earlier would hide income.
 * Savings baskets, locked wallets and
 * Plan a transfer records are only counted: Phase 2 offers them to the
 * user.
 */

import { db, requireTargetUid, Timestamp } from './lib/adminApp';
import { migrationCounts, planMoneyPlanningMigration } from '../app/src/shared/budget/moneyPlanningMigration';

const BATCH_WRITES = 450;

async function main() {
  const apply = process.argv.includes('--apply');
  const archive = process.argv.includes('--archive-income-baskets');
  const uid = await requireTargetUid();
  const user = db.collection('users').doc(uid);

  const [basketSnap, debtSnap, accountSnap, lineSnap] = await Promise.all([user.collection('goals').get(), user.collection('debts').get(), user.collection('accounts').get(), user.collection('incomeLines').get()]);
  const baskets = basketSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const items: Record<string, { id: string; [k: string]: unknown }[]> = {};
  for (const b of basketSnap.docs) {
    const snap = await b.ref.collection('lineItems').get();
    items[b.id] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  const plan = planMoneyPlanningMigration({
    baskets,
    items,
    debts: debtSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    accounts: accountSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    existingIncomeLineIds: new Set(lineSnap.docs.map((d) => d.id)),
  });

  console.log(apply ? 'Applying the money planning migration\n' : 'Dry run (nothing written)\n');
  for (const [label, n] of Object.entries(migrationCounts(plan))) console.log(`${String(n).padStart(6)}  ${label}`);
  for (const b of plan.savingsBasketsToOffer) console.log(`        offer as goal: basket ${b.name}`);
  for (const w of plan.lockedWalletsToOffer) console.log(`        offer as goal: wallet ${w.name} (${w.lockedAmount} locked)`);
  if (!apply) return;

  const now = Timestamp.now();
  const writes: ((batch: FirebaseFirestore.WriteBatch) => void)[] = [];
  for (const l of plan.incomeLines) writes.push((b) => b.set(user.collection('incomeLines').doc(l.id), { ...l.data, createdAt: now, updatedAt: now }));
  for (const r of plan.fundingRewrites) writes.push((b) => b.update(user.collection('goals').doc(r.bucketId).collection('lineItems').doc(r.itemId), { ...r.set, updatedAt: now }));
  for (const d of plan.debtsMoved) writes.push((b) => b.update(user.collection('debts').doc(d.debtId), { fundingMovedAt: now, updatedAt: now }));
  if (archive) for (const id of plan.incomeBasketsToArchive) writes.push((b) => b.update(user.collection('goals').doc(id), { archived: true, updatedAt: now }));
  for (let i = 0; i < writes.length; i += BATCH_WRITES) {
    const batch = db.batch();
    writes.slice(i, i + BATCH_WRITES).forEach((w) => w(batch));
    await batch.commit();
  }
  console.log(`\nWrote ${writes.length} changes.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
