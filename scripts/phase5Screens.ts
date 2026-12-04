/**
 * Phase 5 of the data workflow (brief 3 Dec 2026): the CSV .zip, Copy for
 * AI and the phone pass, against the emulator, with screenshots at 320,
 * 375, 768, 1024 and 1440. For each width: Settings > Data (Copy for AI and
 * CSV for Money, the zip opened and checked), Plan your week (Copy for AI
 * and CSV for Time), Today (the Plan your week suggestion, Friday to
 * Sunday) and Budget (on a phone: the Money files row and its sheet).
 *
 *   FIRESTORE_EMULATOR_HOST=localhost:8080 FIREBASE_AUTH_EMULATOR_HOST=localhost:9099 \
 *     npx tsx scripts/phase5Screens.ts [outDir]
 */
import { chromium, type Page } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import JSZip from 'jszip';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('Refusing to run: the emulator hosts must be set.');
  process.exit(1);
}

const BASE = process.env.BASE ?? 'http://localhost:3000';
const OUT = process.argv[2] ?? 'screens';
const EMAIL = 'screens@example.test';
const PASSWORD = 'screens-test-only';

async function reseed() {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-dreda/databases/(default)/documents`, { method: 'DELETE' });
  execFileSync('npx', ['tsx', 'scripts/seedScreens.ts'], { stdio: 'ignore', env: process.env });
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
    const context = await browser.newContext({ viewport: { width, height: width < 768 ? 812 : 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`${width} ${page.url()}: ${e.message}`));
    const shot = async (name: string) => {
      await settle(page);
      await page.screenshot({ path: `${OUT}/p5-${name}-${width}.png`, fullPage: true });
    };
    const clip = () => page.evaluate(() => navigator.clipboard.readText());
    const zipCheck = async (path: string, want: string[], label: string) => {
      const zip = await JSZip.loadAsync(readFileSync(path));
      const names = Object.keys(zip.files);
      for (const w of want) if (!names.includes(w)) problems.push(`${width} ${label}: ${w} missing from the zip (${names.join(', ')})`);
      notes.push(`${width} ${label}: ${names.length} files`);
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

    // Settings > Data: Money Copy for AI and CSV.
    await page.goto(`${BASE}/settings/data`);
    await page.getByText('Export months').first().waitFor({ timeout: 90_000 });
    await settle(page);
    const copyBtn = page.locator('button', { hasText: /^Copy for AI$/ }).first();
    await page.waitForFunction((el) => !(el as HTMLButtonElement).disabled, await copyBtn.elementHandle(), { timeout: 90_000 }).catch(() => problems.push(`${width} money copy stayed disabled`));
    await shot('0-data');
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await copyBtn.click();
    await page.getByText(/^Copied with/).first().waitFor({ timeout: 90_000 }).catch(() => problems.push(`${width} money copy: no toast`));
    const moneyText = await clip();
    if (!moneyText.includes('## Instructions for AI') || !moneyText.includes('## Transactions')) problems.push(`${width} money copy: clipboard holds ${moneyText.slice(0, 60)}`);
    else notes.push(`${width} money copy: ${moneyText.length} characters`);
    await shot('1-data-copied');
    const [csv] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.locator('button', { hasText: /^CSV \(\.zip\)$/ }).first().click()]);
    const moneyZip = `${OUT}/p5-money-${width}.zip`;
    await csv.saveAs(moneyZip);
    if (!csv.suggestedFilename().endsWith('-csv.zip')) problems.push(`${width} money csv name ${csv.suggestedFilename()}`);
    await zipCheck(moneyZip, ['about.csv', 'transactions.csv', 'basket-items.csv', 'debts.csv'], 'money zip');

    // Plan your week: Time Copy for AI and CSV.
    await page.goto(`${BASE}/projects/plan`);
    await page.getByText('Download the Time file').first().waitFor({ timeout: 90_000 }).catch(() => problems.push(`${width} plan your week did not open on step 1`));
    await shot('2-plan-week');
    const [tcsv] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.locator('button', { hasText: /^CSV files \(\.zip\)$/ }).first().click()]);
    const timeZip = `${OUT}/p5-time-${width}.zip`;
    await tcsv.saveAs(timeZip);
    await zipCheck(timeZip, ['about.csv', 'tasks.csv', 'week-priorities.csv'], 'time zip');
    // A CSV export moves on to the prompt step as any export does; back to step 1.
    await page.locator('button', { hasText: /^Start again$/ }).first().click({ timeout: 60_000 }).catch(() => problems.push(`${width} plan your week: no Start again after CSV`));
    await page.getByText('Download the Time file').first().waitFor({ timeout: 90_000 }).catch(() => undefined);
    await settle(page);
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.locator('button', { hasText: /^Copy for AI$/ }).first().click();
    await page.getByText(/^Copied with/).first().waitFor({ timeout: 90_000 }).catch(() => problems.push(`${width} time copy: no toast`));
    const timeText = await clip();
    if (!timeText.includes('## Tasks')) problems.push(`${width} time copy: clipboard holds ${timeText.slice(0, 60)}`);
    else notes.push(`${width} time copy: ${timeText.length} characters`);
    await shot('3-plan-week-copied');

    // Today: the suggestion (today is a Friday to Sunday, or an import is waiting).
    await page.goto(`${BASE}/projects`);
    await settle(page);
    const nudge = page.locator('section[aria-label="Plan your week"], section[aria-label="Import your plan"]').first();
    if (!(await nudge.isVisible().catch(() => false))) problems.push(`${width} Today: no Plan your week suggestion`);
    else notes.push(`${width} Today: ${await nudge.getAttribute('aria-label')}`);
    await shot('4-today');

    // Budget: on a phone, the Money files row and its sheet.
    await page.goto(`${BASE}/budget`);
    await settle(page);
    const row = page.locator('button', { hasText: /^Money files$/ }).first();
    if (width < 768) {
      await row.scrollIntoViewIfNeeded().catch(() => undefined);
      if (!(await row.isVisible().catch(() => false))) problems.push(`${width} Budget: no Money files row`);
      else {
        await shot('5-budget');
        await row.click();
        await page.getByText('Download the Money file').first().waitFor({ timeout: 90_000 }).catch(() => problems.push(`${width} Money files sheet did not open`));
        await settle(page);
        await page.screenshot({ path: `${OUT}/p5-6-money-files-${width}.png` });
        const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.locator('button', { hasText: /^Download the Money file$/ }).first().click()]);
        notes.push(`${width} Budget sheet download: ${dl.suggestedFilename()}`);
      }
    } else {
      await shot('5-budget');
    }
    await context.close();
  }
  await browser.close();
  console.log(notes.join('\n'));
  console.log(problems.length ? `problems:\n${problems.join('\n')}` : 'no problems');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
