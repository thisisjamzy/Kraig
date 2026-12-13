import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ADD_ACTIONS, MENU_MORE, MENU_PLACES, budgetPageOf, currentPlace, hasBottomActions, menuLabel, menuModeOf } from '../app/src/shared/config/phoneMenu';
import { recentProjects } from '../app/src/viewmodels/menuProjects';

test('the Menu button names the section and page on one line', () => {
  assert.equal(menuLabel('/budget'), 'Budget · Overview');
  assert.equal(menuLabel('/budget/expenses'), 'Budget · Expenses');
  assert.equal(menuLabel('/budget/transfers'), 'Budget · Transfers');
  assert.equal(menuLabel('/payments'), 'Payments');
  assert.equal(menuLabel('/home'), 'Home');
  assert.equal(menuLabel('/statistics'), 'Insights');
  assert.equal(menuLabel('/projects'), 'Time · Today');
  assert.equal(menuLabel('/projects/calendar'), 'Time · Calendar');
  assert.equal(menuLabel('/tasks'), 'Time · Tasks');
  assert.equal(menuLabel('/projects/calendar/links'), 'Time · Scheduling');
  assert.equal(menuLabel('/projects/all'), 'Time · Projects');
  for (const p of ['/budget', '/payments', '/projects', '/tasks', '/areas']) {
    const label = menuLabel(p);
    assert.ok(!label.includes('\n'), label);
    assert.ok(!/[–—-]/.test(label), `no dash in ${label}`);
  }
});

test('the bottom buttons show where the tab bars were, not on forms', () => {
  for (const p of ['/home', '/statistics', '/budget', '/payments', '/projects', '/projects/calendar', '/tasks', '/areas']) assert.ok(hasBottomActions(p), p);
  for (const p of ['/add-transaction', '/tasks/new', '/wallets/abc', '/debts']) assert.equal(hasBottomActions(p), false, p);
  assert.equal(menuModeOf('/budget'), 'money');
  assert.equal(menuModeOf('/tasks'), 'time');
});

test('the current place and Budget page are marked', () => {
  assert.equal(currentPlace('/budget'), 'budget');
  assert.equal(currentPlace('/budget/income'), 'budget');
  assert.equal(currentPlace('/home'), 'home');
  assert.equal(currentPlace('/payments'), 'payments');
  assert.equal(currentPlace('/projects'), 'today');
  assert.equal(currentPlace('/tasks/abc'), 'tasks');
  assert.equal(currentPlace('/projects/abc'), 'projects');
  assert.equal(budgetPageOf('/budget'), 'overview');
  assert.equal(budgetPageOf('/budget/savings'), 'savings');
  assert.equal(budgetPageOf('/payments'), null);
});

test('the sheet holds four places, six More links and the add actions per mode', () => {
  assert.deepEqual(MENU_PLACES.money.map((p) => p.label), ['Home', 'Insights', 'Budget', 'Payments']);
  assert.deepEqual(MENU_PLACES.time.map((p) => p.label), ['Today', 'Calendar', 'Tasks', 'Projects']);
  assert.equal(MENU_MORE.money.length, 6);
  assert.equal(MENU_MORE.time.length, 6);
  assert.deepEqual(ADD_ACTIONS.money.map((a) => a.label), ['Add expense', 'Add income', 'Move money', 'New goal', 'New basket']);
  assert.deepEqual(ADD_ACTIONS.time.map((a) => a.label), ['New task', 'New event', 'Block time']);
});

test('Time projects: recently used first, active only, at most five', () => {
  const p = (id: string, name: string, status = 'Active') => ({ id, name, hue: 'purple', open: 1, status });
  const list = [p('a', 'Alpha'), p('b', 'Beta'), p('c', 'Gamma'), p('d', 'Delta'), p('e', 'Echo'), p('f', 'Foxtrot'), p('z', 'Zed', 'Archived')];
  const r = recentProjects(list, ['f', 'z', 'c']);
  assert.deepEqual(
    r.shown.map((x) => x.id),
    ['f', 'c', 'a', 'b', 'd']
  );
  assert.equal(r.more, true);
  assert.equal(recentProjects(list.slice(0, 2), []).more, false);
});

test('no phone code renders a tab bar any more', () => {
  const root = join(__dirname, '../app/src');
  assert.equal(existsSync(join(root, 'phone/widgets/TabBar')), false);
  const layout = readFileSync(join(__dirname, '../app/app/(mobile)/layout.tsx'), 'utf8');
  assert.ok(layout.includes('<BottomActions />'));
  assert.ok(!/BottomNav/.test(layout));
});

test('no approximations in the money planning copy', () => {
  const files = [
    '../app/src/shared/config/phoneMenu.ts',
    ...['../app/src/phone/widgets/MenuSheet', '../app/src/phone/widgets/AddSheet', '../app/src/phone/widgets/BottomActions', '../app/src/widgets/MoneyPlanning'].flatMap((d) =>
      readdirSync(join(__dirname, d))
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => `${d}/${f}`)
    ),
  ];
  for (const f of files) {
    const src = readFileSync(join(__dirname, f), 'utf8');
    // Only the text a person reads: string literals and JSX text.
    const strings = [...src.matchAll(/'([^'\n]*)'|>([^<>{}\n]+)</g)].map((m) => m[1] ?? m[2]);
    for (const s of strings) assert.ok(!/\babout\b|\baround\b|~/i.test(s), `${f}: "${s}"`);
  }
});
