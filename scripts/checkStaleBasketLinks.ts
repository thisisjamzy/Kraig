/**
 * Read-only check (brief 2 Dec 2026, Task 2): counts transactions and
 * transfers whose basket link names a month other than the month of their
 * date. Once totals are derived from the date, these move to the month of
 * their date. Changes nothing.
 *   TARGET_EMAIL=<email> npx tsx scripts/checkStaleBasketLinks.ts
 */

import { db, requireTargetUid } from './lib/adminApp';
import { staleLinks, type LinkedRecord } from '../app/src/shared/budget/staleLinks';

const DEFAULT_TIME_ZONE = 'Africa/Douala';

async function main() {
  const uid = await requireTargetUid();
  const user = db.collection('users').doc(uid);
  const settings = (await user.collection('settings').doc('app').get()).data() as { timezone?: string } | undefined;
  const timeZone = settings?.timezone || DEFAULT_TIME_ZONE;
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' });
  const monthOf = (date: Date) => fmt.format(date).slice(0, 7);

  const records: LinkedRecord[] = [];
  let linked = 0;
  for (const [collection, kind] of [['transactions', 'transaction'], ['transfers', 'transfer']] as const) {
    const snap = await user.collection(collection).get();
    for (const doc of snap.docs) {
      const d = doc.data();
      if (!d.date || !d.bucketItem) continue;
      linked++;
      records.push({ id: doc.id, kind, date: d.date.toDate(), description: d.description, amount: d.amount, bucketItem: d.bucketItem });
    }
  }
  const stale = staleLinks(records, monthOf);
  const names = new Map<string, string>();
  for (const s of stale.slice(0, 10)) {
    const item = await user.collection('baskets').doc(s.bucketId).collection('lineItems').doc(s.itemId).get();
    names.set(s.itemId, (item.data()?.name as string | undefined) ?? '(deleted item)');
  }
  console.log(`Time zone ${timeZone}. ${linked} linked records, ${stale.length} whose link month differs from the month of their date.`);
  const byShift = new Map<string, number>();
  for (const s of stale) byShift.set(`${s.storedMonth} -> ${s.dateMonth}`, (byShift.get(`${s.storedMonth} -> ${s.dateMonth}`) ?? 0) + 1);
  for (const [shift, n] of [...byShift.entries()].sort()) console.log(`  ${shift}: ${n}`);
  console.log('Examples:');
  for (const s of stale.slice(0, 10)) {
    console.log(`  ${s.kind} ${s.id} dated ${s.date.toISOString().slice(0, 10)}, ${s.amount}, "${s.description}", item "${names.get(s.itemId)}": linked to ${s.storedMonth}, counts in ${s.dateMonth}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
