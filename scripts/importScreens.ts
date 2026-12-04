/**
 * The Time import end to end against the emulator (brief 3 Dec 2026, data
 * workflow, 4 to 6), with screenshots at 320, 375, 768, 1024 and 1440.
 * For each width: wipe and reseed the emulator, export the week through the
 * real card (the download is caught), copy the prompt, edit the file as an
 * AI would (move a block, add a clashing task, a Saturday task, a task with
 * Start and Estimate, a new priority), upload it, then shoot the Week tab,
 * the columns step (three renamed headers), the Week tab, the Tasks tab,
 * Ready to apply, Finished and Undo, and checks that the review's row
 * numbers are the sheet's.
 *
 * Needs the emulators (demo-dreda) and the app on http://localhost:3000
 * against them.
 *   FIRESTORE_EMULATOR_HOST=localhost:8080 FIREBASE_AUTH_EMULATOR_HOST=localhost:9099 \
 *     npx tsx scripts/importScreens.ts [outDir]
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
const CARD = 'section[aria-labelledby="plan-week-title"]';

async function reseed() {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-dreda/databases/(default)/documents`, { method: 'DELETE' });
  execFileSync('npx', ['tsx', 'scripts/seedScreens.ts'], { stdio: 'ignore', env: process.env });
}

/** The edits an AI might make to the returned file. */
function edit(path: string, out: string) {
  const wb = XLSX.read(readFileSync(path), { type: 'buffer', raw: true });
  const rows = (name: string) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' });
  const put = (name: string, data: unknown[][]) => (wb.Sheets[name] = XLSX.utils.aoa_to_sheet(data));
  const col = (head: unknown[], h: string) => head.findIndex((x) => String(x).replace(/ \(read only\)$/, '') === h);

  const tasks = rows('Tasks');
  const head = tasks[0];
  const blank = () => new Array(head.length).fill('');
  const homepage = tasks.find((r) => String(r[col(head, 'Task')]).startsWith('Draft the homepage'));
  if (homepage) {
    homepage[col(head, 'Start')] = '14:00';
    homepage[col(head, 'End')] = '15:30';
  }
  const project = String(homepage?.[col(head, 'Project ID')] ?? '');
  const add = (cells: Record<string, unknown>) => {
    const r = blank();
    for (const [k, v] of Object.entries(cells)) if (col(head, k) >= 0) r[col(head, k)] = v;
    tasks.push(r);
  };
  add({ 'Project ID': project, Task: 'Write the launch email', Date: '08/12/2026', Start: '14:30', End: '15:30' });
  add({ 'Project ID': project, Task: 'Sort the photo library', Date: '12/12/2026', Start: '10:00', End: '11:00' });
  add({ 'Project ID': project, Task: 'Call the printer', Date: '10/12/2026', Start: '09:00', 'Estimate (min)': 45 });
  add({ 'Project ID': project, Task: 'Read the contract', Date: '11/12/2026' });
  // The AI renames three headers: the columns step maps them back.
  const rename: Record<string, string> = { Start: 'Start time', End: 'Finish', Date: 'Scheduled date' };
  tasks[0] = head.map((h) => rename[String(h)] ?? h);
  put('Tasks', tasks);
  // Each task's row in the sheet, to check the review names the same row.
  const rowOf: Record<string, number> = {};
  tasks.forEach((r, i) => {
    if (i > 0) rowOf[String(r[col(head, 'Task')])] = i + 1;
  });

  if (wb.Sheets['Week priorities']) {
    const pr = rows('Week priorities');
    const r = new Array(pr[0].length).fill('');
    r[col(pr[0], 'Week')] = '2026-W50';
    r[col(pr[0], 'Rank')] = 1;
    r[col(pr[0], 'Priority')] = 'Launch the new website';
    pr.push(r);
    put('Week priorities', pr);
  }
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
  for (const width of [320, 375, 768, 1024, 1440]) {
    await reseed();
    const context = await browser.newContext({ viewport: { width, height: width < 768 ? 812 : 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`${width} ${page.url()}: ${e.message}`));
    const shot = async (name: string) => {
      await settle(page);
      const el = page.locator(CARD).first();
      if (!(await el.count())) {
        problems.push(`${name} ${width}: card missing`);
        return;
      }
      await page.addStyleTag({ content: '[data-shot-hide]{visibility:hidden!important}' });
      await page.evaluate(() => {
        for (const n of document.querySelectorAll('body *')) {
          const p = getComputedStyle(n).position;
          if (p === 'fixed' || p === 'sticky') n.setAttribute('data-shot-hide', '');
        }
      });
      await el.screenshot({ path: `${OUT}/import-${name}-${width}.png` });
      await page.evaluate(() => document.querySelectorAll('[data-shot-hide]').forEach((n) => n.removeAttribute('data-shot-hide')));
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

    await page.goto(`${BASE}/projects/plan`);
    await page.locator(CARD).waitFor({ timeout: 90_000 });
    await settle(page);
    // Next week is W50 (today in the app is the real today, so pick the week by label).
    const w50 = page.locator(`${CARD} button`, { hasText: /7 to 13 Dec/ }).first();
    if (await w50.count()) await w50.click();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.locator(`${CARD} button`, { hasText: 'Download the Time file' }).click()]);
    const file = `${OUT}/export-${width}.xlsx`;
    await download.saveAs(file);
    await settle(page);
    await page.locator(`${CARD} button`, { hasText: 'Copy prompt' }).click();
    await settle(page);
    const edited = `${OUT}/returned-${width}.xlsx`;
    const rowOf = edit(file, edited);
    await page.locator(`${CARD} input[type="file"]`).setInputFiles(edited);
    await page.locator(`${CARD} button`, { hasText: /^Continue$/ }).waitFor({ timeout: 60_000 }).catch(() => problems.push(`columns step did not open ${width}`));
    for (const [header, field] of [['Start time', 'start'], ['Finish', 'end'], ['Scheduled date', 'date']]) {
      const chosen = await page.locator(`${CARD} select[aria-label="Field for ${header}"]`).inputValue().catch(() => '');
      if (chosen !== field) problems.push(`${width}: ${header} suggested as ${chosen || 'nothing'}, not ${field}`);
    }
    await shot('0-columns');
    await page.locator(`${CARD} button`, { hasText: /^Continue$/ }).click();
    await page.locator(`${CARD} [role="tablist"]`).waitFor({ timeout: 60_000 }).catch(() => problems.push(`review did not open ${width}`));
    await shot('1-week');
    await page.locator(`${CARD} [role="tab"]`, { hasText: 'Tasks' }).click();
    await shot('2-tasks');
    // The row numbers in the review are the sheet's.
    for (const [title, n] of Object.entries(rowOf)) {
      const meta = await page.locator(`${CARD} li:has(p:text-is("${title}"))`).first().textContent().catch(() => null);
      if (meta && !meta.includes(`row ${n}`)) problems.push(`${width}: ${title} is row ${n} in the sheet but the review says ${/row \d+/.exec(meta)?.[0]}`);
    }
    await page.locator(`${CARD} button`, { hasText: /^Review \d+ row/ }).click();
    await shot('3-ready');
    await page.locator(`${CARD} button`, { hasText: /^Apply$/ }).click();
    await page.locator(`${CARD} button`, { hasText: 'Download report' }).waitFor({ timeout: 90_000 }).catch(() => problems.push(`apply did not finish ${width}`));
    await shot('4-finished');
    await page.locator(`${CARD} button`, { hasText: /^Undo$/ }).click();
    await page.locator(`${CARD} button`, { hasText: 'Import a file again' }).waitFor({ timeout: 90_000 }).catch(() => problems.push(`undo did not finish ${width}`));
    await shot('5-undone');
    await context.close();
  }
  await browser.close();
  console.log(problems.length ? problems.join('\n') : 'no page errors');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
