/**
 * The 24 Nov task import end to end against the emulator: wipe and reseed,
 * upload a task list in the template's format at /settings/import, start
 * the import, then check in Firestore that the log completed and every
 * created task, project, folder and area has a ref with its registry entry.
 *
 * Needs the emulators (demo-dreda) and the app on http://localhost:3000.
 *   FIRESTORE_EMULATOR_HOST=localhost:8080 FIREBASE_AUTH_EMULATOR_HOST=localhost:9099 \
 *     npx tsx scripts/taskImportCheck.ts [outDir]
 */
import { chromium } from 'playwright';
import * as XLSX from 'xlsx';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('Refusing to run: the emulator hosts must be set.');
  process.exit(1);
}
const BASE = 'http://localhost:3000';
const OUT = process.argv[2] ?? 'screens';
const UID = 'screens-user';

async function main() {
  mkdirSync(OUT, { recursive: true });
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-dreda/databases/(default)/documents`, { method: 'DELETE' });
  execFileSync('npx', ['tsx', 'scripts/seedScreens.ts'], { stdio: 'ignore', env: process.env });

  const file = `${OUT}/task-list.xlsx`;
  const rows = [
    ['Area', 'Folder', 'Project', 'Task', 'Due date', 'Start time', 'End time', 'Priority', 'Status', 'Repeats', 'Notes', 'Subtasks', 'Tags'],
    ['Home', 'House', 'Garden', 'Plant the hedge', '14/12/2026', '09:00', '10:00', 'High', 'To do', '', '', 'Dig; Plant', 'outside'],
    ['Home', 'House', 'Garden', 'Water the lawn', '15/12/2026', '', '', 'Low', 'To do', 'weekly on Tuesday', '', '', ''],
    ['Home', 'House', 'Kitchen', 'Fix the tap', '16/12/2026', '', '', 'Medium', 'To do', '', 'Washer', '', ''],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Tasks');
  writeFileSync(file, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  await page.goto(BASE);
  await page.locator('input[type="email"]').waitFor({ timeout: 90_000 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(1500);
  await page.fill('input[type="email"]', 'screens@example.test');
  await page.fill('input[type="password"]', 'screens-test-only');
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => u.pathname !== '/' && !u.pathname.startsWith('/sign-in'), { timeout: 60_000 });
  await page.goto(`${BASE}/settings/import`);
  await page.locator('input[type="file"]').first().waitFor({ state: 'attached', timeout: 90_000 });
  await page.waitForTimeout(1500);
  await page.locator('input[type="file"]').first().setInputFiles(file);
  const next = page.locator('button', { hasText: /^Next: \d+ task/ });
  await next.waitFor({ timeout: 60_000 });
  await page.screenshot({ path: `${OUT}/task-import-review.png`, fullPage: true });
  await next.click();
  await page.locator('button', { hasText: 'Start import' }).click();

  initializeApp({ projectId: 'demo-dreda' });
  const db = getFirestore();
  let log: FirebaseFirestore.DocumentData | undefined;
  for (let i = 0; i < 60; i++) {
    const logs = await db.collection(`users/${UID}/settings`).get();
    log = logs.docs.map((d) => d.data()).find((d) => d.kind === 'taskImport' && ['completed', 'failed', 'stopped'].includes(d.status));
    if (log) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/task-import-finished.png`, fullPage: true });
  await browser.close();

  const problems: string[] = [];
  if (!log) problems.push('the import log never finished');
  else if (log.status !== 'completed') problems.push(`log status ${log.status}: ${JSON.stringify(log).slice(0, 300)}`);
  const titles = ['Plant the hedge', 'Water the lawn', 'Fix the tap'];
  const tasks = (await db.collection(`users/${UID}/tasks`).get()).docs.filter((d) => titles.includes(d.data().title));
  if (tasks.length !== 3) problems.push(`expected 3 tasks, found ${tasks.length}`);
  const checkRef = async (coll: string, docs: FirebaseFirestore.QueryDocumentSnapshot[]) => {
    for (const d of docs) {
      const ref = d.data().ref as string | undefined;
      if (!ref) {
        problems.push(`${coll}/${d.id} has no ref`);
        continue;
      }
      const entry = await db.doc(`users/${UID}/refs/${ref}`).get();
      if (!entry.exists) problems.push(`${ref} has no registry entry`);
      else if (entry.data()!.docId !== d.id || !entry.data()!.createdAt?.toDate) problems.push(`${ref} entry is wrong: ${JSON.stringify(entry.data())}`);
    }
  };
  await checkRef('tasks', tasks);
  const named = async (coll: string, names: string[]) => (await db.collection(`users/${UID}/${coll}`).get()).docs.filter((d) => names.includes(d.data().name));
  await checkRef('projects', await named('projects', ['Garden', 'Kitchen']));
  await checkRef('buckets', await named('buckets', ['House']));
  await checkRef('areas', await named('areas', ['Home']));
  console.log(JSON.stringify({ log: log?.status, tasks: tasks.map((t) => `${t.data().ref} ${t.data().title}${t.data().rrule ? ' (repeats)' : ''}`), problems, pageErrors: errors }, null, 2));
  process.exit(problems.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
