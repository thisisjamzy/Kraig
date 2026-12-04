/**
 * The Money file end to end against the emulator (brief 3 Dec 2026, data
 * workflow, Money and 6.3), with screenshots at 320, 375, 768, 1024 and
 * 1440. For each width: wipe and reseed, open Settings > Data, export
 * the Money months (the download is caught), edit the file as an AI would
 * (a transaction's amount, a new transaction by names, a basket item's
 * amount, Amount renamed Value), import it, then shoot the columns step,
 * the review tabs, Ready to apply, Finished and Undo. It checks the wallet
 * balance in the emulator after Apply and after Undo, and that the review's
 * row numbers are the sheet's. At 1440 it also takes a Full backup from
 * the Data page and runs it through Full restore.
 *
 * Needs the emulators (demo-dreda) and the app on http://localhost:3000
 * against them.
 *   FIRESTORE_EMULATOR_HOST=localhost:8080 FIREBASE_AUTH_EMULATOR_HOST=localhost:9099 \
 *     npx tsx scripts/moneyScreens.ts [outDir]
 */
import { chromium, type Page } from 'playwright';
import * as XLSX from 'xlsx';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('Refusing to run: the emulator hosts must be set.');
  process.exit(1);
}

const BASE = 'http://localhost:3000';
const OUT = process.argv[2] ?? 'screens';
const EMAIL = 'screens@example.test';
const PASSWORD = 'screens-test-only';
const DB = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-dreda/databases/(default)/documents`;

async function reseed() {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-dreda/databases/(default)/documents`, { method: 'DELETE' });
  execFileSync('npx', ['tsx', 'scripts/seedScreens.ts'], { stdio: 'ignore', env: process.env });
}

/** A document's field, read past the rules (emulator only). */
async function field(path: string, name: string): Promise<number | string | null> {
  const res = await fetch(`${DB}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  if (!res.ok) return null;
  const f = ((await res.json()) as { fields?: Record<string, Record<string, string>> }).fields?.[name];
  if (!f) return null;
  return f.integerValue !== undefined ? Number(f.integerValue) : f.doubleValue !== undefined ? Number(f.doubleValue) : (f.stringValue ?? null);
}
async function raw(path: string): Promise<Record<string, Record<string, unknown>> | null> {
  const res = await fetch(`${DB}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  return res.ok ? (((await res.json()) as { fields?: Record<string, Record<string, unknown>> }).fields ?? {}) : null;
}
async function count(collection: string): Promise<number> {
  const res = await fetch(`${DB}/${collection}?pageSize=300`, { headers: { Authorization: 'Bearer owner' } });
  return ((await res.json()) as { documents?: unknown[] }).documents?.length ?? 0;
}

/** The edits an AI might make to the Money file. */
function edit(path: string, out: string) {
  const wb = XLSX.read(readFileSync(path), { type: 'buffer', raw: true });
  const rows = (name: string) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' });
  const put = (name: string, data: unknown[][]) => (wb.Sheets[name] = XLSX.utils.aoa_to_sheet(data));
  const col = (head: unknown[], h: string) => head.findIndex((x) => String(x).replace(/ \(read only\)$/, '') === h);

  const tx = rows('Transactions');
  const head = tx[0];
  const commute = tx.find((r) => String(r[col(head, 'Description')]).startsWith('Douala to Limbe'));
  if (commute) commute[col(head, 'Amount')] = 4500;
  const r = new Array(head.length).fill('');
  const cells: Record<string, unknown> = { Date: '03/12/2026', Time: '12:00', Type: 'Expense', Amount: 2500, Wallet: 'MTN MoMo', Category: 'Transport', Description: 'Taxi to the market' };
  for (const [k, v] of Object.entries(cells)) r[col(head, k)] = v;
  tx.push(r);
  const rowOf: Record<string, number> = {};
  tx.forEach((x, i) => {
    if (i > 0) rowOf[String(x[col(head, 'Description')])] = i + 1;
  });
  tx[0] = head.map((h) => (h === 'Amount' ? 'Value' : h));
  put('Transactions', tx);

  const items = rows('Basket items');
  const final = items.find((x) => String(x[col(items[0], 'Item')]) === 'Final payment');
  if (final) final[col(items[0], 'Amount')] = 650000;
  put('Basket items', items);
  writeFileSync(out, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  return rowOf;
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForFunction(() => !document.querySelector('[role="status"] .animate-spin'), undefined, { timeout: 60_000 }).catch(() => undefined);
  await page.waitForTimeout(1000);
  const later = page.locator('[aria-label="Later"]').first();
  if (await later.isVisible().catch(() => false)) await later.click({ force: true }).catch(() => undefined);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const problems: string[] = [];
  const notes: string[] = [];
  for (const width of (process.env.WIDTHS ?? '320,375,768,1024,1440').split(',').map(Number)) {
    await reseed();
    const context = await browser.newContext({ viewport: { width, height: width < 768 ? 812 : 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`${width} ${page.url()}: ${e.message}`));
    const shot = async (name: string) => {
      await settle(page);
      await page.screenshot({ path: `${OUT}/money-${name}-${width}.png`, fullPage: true });
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      await page.goto(BASE);
      await page.locator('input[type="email"]').waitFor({ timeout: 90_000 });
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.waitForTimeout(1500);
      await page.fill('input[type="email"]', EMAIL);
      await page.fill('input[type="password"]', PASSWORD);
      await page.click('button[type="submit"]');
      if (await page.waitForURL((u) => u.pathname !== '/' && !u.pathname.startsWith('/sign-in'), { timeout: 60_000 }).then(() => true).catch(() => false)) break;
      if (attempt === 1) problems.push(`sign-in failed ${width}`);
    }
    await settle(page);

    // Settings > Data.
    await page.goto(`${BASE}/settings/data`);
    await page.getByText('Export months').first().waitFor({ timeout: 90_000 });
    await shot('0-data');
    const exportButton = page.locator('button', { hasText: /^Export$/ }).first();
    await page.waitForFunction((el) => !(el as HTMLButtonElement).disabled, await exportButton.elementHandle(), { timeout: 90_000 }).catch(() => problems.push(`export stayed disabled ${width}`));
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), exportButton.click()]);
    const file = `${OUT}/money-export-${width}.xlsx`;
    await download.saveAs(file);
    notes.push(`${width}: exported ${download.suggestedFilename()}`);
    const edited = `${OUT}/money-returned-${width}.xlsx`;
    const rowOf = edit(file, edited);

    // Import it.
    await page.goto(`${BASE}/settings/money-import`);
    await page.locator('input[type="file"]').waitFor({ state: 'attached', timeout: 90_000 });
    await settle(page);
    await page.locator('input[type="file"]').setInputFiles(edited);
    await page.locator('button', { hasText: /^Continue$/ }).waitFor({ timeout: 60_000 }).catch(() => problems.push(`columns step did not open ${width}`));
    const chosen = await page.locator('select[aria-label="Field for Value"]').inputValue().catch(() => '');
    if (chosen !== 'amount') problems.push(`${width}: Value suggested as ${chosen || 'nothing'}, not Amount`);
    await shot('1-columns');
    await page.locator('button', { hasText: /^Continue$/ }).click();
    await page.locator('[role="tablist"]').waitFor({ timeout: 60_000 }).catch(() => problems.push(`review did not open ${width}`));
    await shot('2-transactions');
    for (const [title, n] of Object.entries(rowOf)) {
      const meta = await page.locator(`li:has(p:text-is("${title}"))`).first().textContent({ timeout: 2000 }).catch(() => null);
      if (meta && !meta.includes(`row ${n}`)) problems.push(`${width}: ${title} is row ${n} in the sheet but the review says ${/row \d+/.exec(meta)?.[0]}`);
    }
    await page.locator('[role="tab"]', { hasText: 'Basket items' }).click();
    await shot('3-items');
    await page.locator('button', { hasText: /^Review \d+ row/ }).click();
    await shot('4-ready');
    await page.locator('button', { hasText: /^Apply$/ }).click();
    await page.locator('button', { hasText: 'Download report' }).waitFor({ timeout: 90_000 }).catch(() => problems.push(`apply did not finish ${width}`));
    await shot('5-finished');
    const uid = 'screens-user';
    const after = await field(`users/${uid}/accounts/acc1`, 'currentBalance');
    const amount = await field(`users/${uid}/goals/g1/lineItems/i1`, 'amount');
    if (after !== 243000) problems.push(`${width}: wallet after Apply is ${after}, expected 243000 (246000 - 500 - 2500)`);
    if (amount !== 650000) problems.push(`${width}: Final payment amount after Apply is ${amount}, expected 650000`);
    const txCount = await count(`users/${uid}/transactions`);
    if (txCount !== 2) problems.push(`${width}: ${txCount} transactions after Apply, expected 2`);
    await page.locator('button', { hasText: /^Undo$/ }).click();
    await page.locator('button', { hasText: 'Import a file again' }).waitFor({ timeout: 90_000 }).catch(() => problems.push(`undo did not finish ${width}`));
    await shot('6-undone');
    const undone = await field(`users/${uid}/accounts/acc1`, 'currentBalance');
    const back = await field(`users/${uid}/goals/g1/lineItems/i1`, 'amount');
    if (undone !== 246000) problems.push(`${width}: wallet after Undo is ${undone}, expected 246000`);
    if (back !== 600000) problems.push(`${width}: Final payment amount after Undo is ${back}, expected 600000`);
    const txBack = await count(`users/${uid}/transactions`);
    if (txBack !== 1) problems.push(`${width}: ${txBack} transactions after Undo, expected 1`);
    notes.push(`${width}: wallet ${after} after Apply, ${undone} after Undo; item ${amount} then ${back}; transactions ${txCount} then ${txBack}`);

    // Delete a transaction from the file, then Undo: the same document and TX ID come back.
    if (width === 1440) {
      await page.goto(`${BASE}/settings/data`);
      await page.getByText('Export months').first().waitFor({ timeout: 90_000 });
      await settle(page);
      const [again] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.locator('button', { hasText: /^Export$/ }).first().click()]);
      const again1 = `${OUT}/money-export-delete.xlsx`;
      await again.saveAs(again1);
      const wb = XLSX.read(readFileSync(again1), { type: 'buffer', raw: true });
      const tx = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Transactions'], { header: 1, raw: true, defval: '' });
      const head = tx[0] as string[];
      const commute = tx.find((r) => String(r[head.indexOf('Description')]).startsWith('Douala to Limbe'))!;
      const txRef = String(commute[0]);
      commute[head.findIndex((h) => String(h).startsWith('Action'))] = 'Delete';
      wb.Sheets['Transactions'] = XLSX.utils.aoa_to_sheet(tx);
      const deleteFile = `${OUT}/money-returned-delete.xlsx`;
      writeFileSync(deleteFile, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
      await page.goto(`${BASE}/settings/money-import`);
      await page.locator('input[type="file"]').waitFor({ state: 'attached', timeout: 90_000 });
      await settle(page);
      await page.locator('input[type="file"]').setInputFiles(deleteFile);
      await page.locator('button', { hasText: /^Review \d+ row/ }).click({ timeout: 60_000 });
      await page.locator('button', { hasText: /^Apply$/ }).click();
      await page.locator('button', { hasText: 'Download report' }).waitFor({ timeout: 90_000 });
      const gone = await raw(`users/${uid}/transactions/tx1`);
      const entryDeleted = (await raw(`users/${uid}/refs/${txRef}`))?.deletedAt;
      if (gone) problems.push('delete: tx1 still there after Apply');
      if (!entryDeleted || 'nullValue' in entryDeleted) problems.push('delete: registry entry not marked deleted');
      await page.locator('button', { hasText: /^Undo$/ }).click();
      await page.locator('button', { hasText: 'Import a file again' }).waitFor({ timeout: 90_000 });
      await shot('9-delete-undone');
      const back = await raw(`users/${uid}/transactions/tx1`);
      const entry = await raw(`users/${uid}/refs/${txRef}`);
      const backRef = back?.ref?.stringValue;
      if (!back) problems.push('delete undo: tx1 not back');
      if (backRef !== txRef) problems.push(`delete undo: ref ${backRef}, expected ${txRef}`);
      if (!entry || !('nullValue' in (entry.deletedAt ?? {}))) problems.push(`delete undo: registry deletedAt is ${JSON.stringify(entry?.deletedAt)}`);
      if (entry?.docId?.stringValue !== 'tx1') problems.push('delete undo: registry no longer points at tx1');
      const bal = await field(`users/${uid}/accounts/acc1`, 'currentBalance');
      if (bal !== 246000) problems.push(`delete undo: wallet ${bal}, expected 246000`);
      notes.push(`delete: tx1 ${back ? 'back' : 'missing'} with ${backRef}; registry deletedAt ${JSON.stringify(entry?.deletedAt)}; wallet ${bal}; description ${back?.description?.stringValue}`);
    }

    // Full backup and Full restore, once.
    if (width === 1440) {
      await page.goto(`${BASE}/settings/data`);
      await page.getByText('Full backup').first().waitFor({ timeout: 90_000 });
      await settle(page);
      const [backup] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.locator('button', { hasText: /^Excel$/ }).first().click()]);
      const backupFile = `${OUT}/full-backup.xlsx`;
      await backup.saveAs(backupFile);
      await page.goto(`${BASE}/settings/import?mode=restore`);
      await page.locator('input[type="file"]').waitFor({ state: 'attached', timeout: 90_000 });
      await settle(page);
      await page.locator('input[type="file"]').setInputFiles(backupFile);
      await page.locator('button', { hasText: /^Continue$/ }).waitFor({ timeout: 60_000 }).catch(() => problems.push('restore review did not open'));
      await shot('7-restore-review');
      await page.locator('button', { hasText: /^Continue$/ }).click();
      await page.getByText('Import complete.').waitFor({ timeout: 120_000 }).catch(() => problems.push('restore did not finish'));
      await shot('8-restore-done');
      const summary = await page.locator('p', { hasText: /created/ }).allTextContents().catch(() => []);
      notes.push(`restore: ${summary.join(' | ')}`);
    }
    await context.close();
  }
  await browser.close();
  console.log(notes.join('\n'));
  console.log(problems.length ? problems.join('\n') : 'no problems');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
