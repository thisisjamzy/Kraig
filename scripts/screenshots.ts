/**
 * Screenshots of the data workflow screens against the emulator (brief 3
 * Dec 2026): the Plan your week card's three steps, Today's "Import your
 * plan" prompt and the ID rows, at 375px and 1440px, Light and Dark.
 *
 * Needs: the emulators (project demo-dreda) seeded by scripts/seedScreens.ts,
 * and the app running against them on http://localhost:3000.
 *   FIRESTORE_EMULATOR_HOST=localhost:8080 npx tsx scripts/screenshots.ts [outDir]
 */
import { chromium, type Page } from 'playwright';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { mkdirSync } from 'node:fs';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Refusing to run: FIRESTORE_EMULATOR_HOST must point at the emulator.');
  process.exit(1);
}

const BASE = 'http://localhost:3000';
const OUT = process.argv[2] ?? 'screens';
// The emulator test user from scripts/seedScreens.ts.
const EMAIL = 'screens@example.test';
const PASSWORD = 'screens-test-only';
const UID = 'screens-user';

initializeApp({ projectId: 'demo-dreda' });
const db = getFirestore();
const exportDoc = db.doc(`users/${UID}/exports/e1`);

async function setStage(stage: 'none' | 'exported' | 'promptCopied') {
  if (stage === 'none') {
    await exportDoc.delete();
    return;
  }
  await exportDoc.set({
    mode: 'time',
    schema: 'dreda-time/1',
    week: '2026-W50',
    range: null,
    timeZone: 'Africa/Douala',
    weekHours: 'Mon to Fri 08:00 to 18:00, Sat to Sun off',
    sheets: { tasks: [] },
    counts: { Tasks: 5 },
    stage,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  // Every loading spinner (ScreenState's role="status" with a spinning icon) gone.
  await page.waitForFunction(() => !document.querySelector('[role="status"] .animate-spin'), undefined, { timeout: 60_000 }).catch(() => undefined);
  await page.waitForTimeout(1200);
  // The once-a-session notifications sheet (phone): "Later".
  const later = page.locator('[aria-label="Later"]').first();
  if (await later.isVisible().catch(() => false)) {
    await later.click({ force: true }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const problems: string[] = [];
  for (const width of [375, 1440]) {
    for (const scheme of ['light', 'dark'] as const) {
      const context = await browser.newContext({ viewport: { width, height: width < 768 ? 812 : 900 }, colorScheme: scheme });
      // The app's saved appearance (ThemeProvider), as if chosen in Settings.
      await context.addInitScript((value) => {
        localStorage.setItem('theme-appearance', value);
        localStorage.setItem('theme-scheme', value);
      }, scheme);
      const page = await context.newPage();
      page.on('pageerror', (e) => problems.push(`${width} ${scheme} ${page.url()}: ${e.message}`));
      const shot = async (name: string, selector?: string) => {
        await settle(page);
        const file = `${OUT}/${name}-${width}-${scheme}.png`;
        if (selector) {
          const el = page.locator(selector).first();
          if (await el.count()) {
            // Fixed bars would be stitched over a tall element's capture: hide them for it.
            const style = await page.addStyleTag({ content: '[data-shot-hide]{visibility:hidden!important}' });
            await page.evaluate(() => {
              for (const n of document.querySelectorAll('body *')) {
                const p = getComputedStyle(n).position;
                if (p === 'fixed' || p === 'sticky') n.setAttribute('data-shot-hide', '');
              }
            });
            await el.scrollIntoViewIfNeeded();
            await el.screenshot({ path: file });
            await page.evaluate(() => document.querySelectorAll('[data-shot-hide]').forEach((n) => n.removeAttribute('data-shot-hide')));
            await style.evaluate((n) => n.remove());
            return;
          }
          problems.push(`${name} ${width} ${scheme}: ${selector} not found at ${page.url()}`);
        }
        await page.screenshot({ path: file, fullPage: true });
      };

      // Sign in, once the form is ready; tried twice.
      for (let attempt = 0; attempt < 2; attempt++) {
        await page.goto(BASE);
        await page.locator('input[type="email"]').waitFor({ timeout: 90_000 });
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await page.waitForTimeout(1500);
        await page.fill('input[type="email"]', EMAIL);
        await page.fill('input[type="password"]', PASSWORD);
        await page.click('button[type="submit"]');
        const left = await page.waitForURL((u) => u.pathname !== '/' && !u.pathname.startsWith('/sign-in'), { timeout: 60_000 }).then(() => true).catch(() => false);
        if (left) break;
        if (attempt === 1) problems.push(`sign-in failed ${width} ${scheme}`);
      }
      await settle(page);

      const card = 'section[aria-labelledby="plan-week-title"]';
      await setStage('none');
      await page.goto(`${BASE}/projects/plan`);
      await page.locator(card).waitFor({ timeout: 90_000 }).catch(() => problems.push(`plan card missing ${width} ${scheme}`));
      await shot('plan-1-export', card);
      // The two folded sections open, for the record.
      await settle(page);
      for (const s of await page.locator(`${card} details summary`).all()) await s.click({ timeout: 10_000 }).catch(() => problems.push(`could not open a section ${width} ${scheme}`));
      await shot('plan-1-export-open', card);

      await setStage('exported');
      await page.reload();
      await shot('plan-2-prompt', card);

      await setStage('promptCopied');
      await page.reload();
      await shot('plan-3-import', card);

      await page.goto(`${BASE}/projects`);
      await shot('today-import', 'section[aria-label="Import your plan"]');
      await shot('today-page');

      await page.goto(`${BASE}/tasks/t1/edit`);
      await shot('id-task');
      await page.goto(`${BASE}/transactions/tx1`);
      await shot('id-transaction');
      await page.goto(`${BASE}/budget/item/g1/i1`);
      await shot('id-basket-item');
      await context.close();
    }
  }
  await setStage('none');
  await browser.close();
  console.log(problems.length ? problems.join('\n') : 'no page errors');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
