// The phone's navigation (money planning brief, revision 4, section 1.1 to
// 1.3, owner 11 Dec 2026): no tab bar. Every page that used to show one
// has a Menu button that names where you are ("Budget · Overview",
// "Time · Today") and a + button. The Menu button opens a sheet with the
// Money | Time switch, the four main places, the current section's pages
// and More. Pure: no React, so the labels can be tested.

import { modeOfPath, pageForPath, type AppMode } from './pageTree';
import { navMode, timeTab } from './chromeVisibility';

export interface MenuPlace {
  id: string;
  label: string;
  href: string;
}

export interface MenuLink {
  label: string;
  href: string;
}

/** The 2 by 2 grid of main places, per mode (N2, N8). */
export const MENU_PLACES: Record<AppMode, MenuPlace[]> = {
  money: [
    { id: 'home', label: 'Home', href: '/home' },
    { id: 'insights', label: 'Insights', href: '/statistics' },
    { id: 'budget', label: 'Budget', href: '/budget' },
    { id: 'payments', label: 'Payments', href: '/payments' },
  ],
  time: [
    { id: 'today', label: 'Today', href: '/projects' },
    { id: 'calendar', label: 'Calendar', href: '/projects/calendar' },
    { id: 'tasks', label: 'Tasks', href: '/tasks' },
    { id: 'projects', label: 'Projects', href: '/projects/all' },
  ],
};

/** More, in rows of three (N2, N8). */
export const MENU_MORE: Record<AppMode, MenuLink[]> = {
  money: [
    { label: 'Transactions', href: '/transactions' },
    { label: 'Wallets', href: '/wallets' },
    { label: 'Debts', href: '/debts' },
    { label: 'People', href: '/people' },
    { label: 'Library', href: '/library' },
    { label: 'Settings', href: '/settings' },
  ],
  time: [
    { label: 'People', href: '/people' },
    { label: 'Library', href: '/library' },
    { label: 'Insights', href: '/projects/analytics' },
    { label: 'Scheduling', href: '/projects/calendar/links' },
    { label: 'Areas', href: '/areas' },
    { label: 'Settings', href: '/settings' },
  ],
};

export type BudgetPageId = 'overview' | 'expenses' | 'income' | 'savings' | 'transfers';

/**
 * Budget's pages (section 2). Only the Overview exists until Phase 2
 * builds the area pages; `BUDGET_PAGES_BUILT` lists the ones the menu shows.
 */
export const BUDGET_PAGES: { id: BudgetPageId; label: string; href: string }[] = [
  { id: 'overview', label: 'Overview', href: '/budget' },
  { id: 'expenses', label: 'Expenses', href: '/budget/expenses' },
  { id: 'income', label: 'Income', href: '/budget/income' },
  { id: 'savings', label: 'Savings', href: '/budget/savings' },
  { id: 'transfers', label: 'Transfers', href: '/budget/transfers' },
];
export const BUDGET_PAGES_BUILT: BudgetPageId[] = ['overview'];

/** The add actions until the + sheet is designed (1.3). */
export const ADD_ACTIONS: Record<AppMode, MenuLink[]> = {
  money: [
    { label: 'Add expense', href: '/add-transaction?type=expense' },
    { label: 'Add income', href: '/add-transaction?type=income' },
    { label: 'Move money', href: '/add-transaction?type=transfer' },
    // Goals arrive in Phase 4; until then a goal is a Savings basket.
    { label: 'New goal', href: '/baskets/new?type=Savings' },
    { label: 'New basket', href: '/baskets/new' },
  ],
  time: [
    { label: 'New task', href: '/tasks/new' },
    // Events and time blocks are made on the calendar.
    { label: 'New event', href: '/projects/calendar' },
    { label: 'Block time', href: '/projects/calendar' },
  ],
};

/** Whether a phone page shows the Menu and + buttons: where the tab bars were. */
export function hasBottomActions(pathname: string | null): boolean {
  return navMode(pathname) === 'money' || timeTab(pathname) !== null;
}

/** The mode the bottom buttons and the menu sheet open in. */
export function menuModeOf(pathname: string | null): AppMode {
  return timeTab(pathname) !== null || modeOfPath(pathname) === 'time' ? 'time' : 'money';
}

/** The main place a path belongs to, for the lime outline. */
export function currentPlace(pathname: string | null): string | null {
  if (!pathname) return null;
  if (menuModeOf(pathname) === 'time') {
    const tab = timeTab(pathname);
    if (tab === 'today' || tab === 'calendar' || tab === 'tasks') return tab;
    return pageForPath(pathname)?.id === 'projects' ? 'projects' : null;
  }
  const page = pageForPath(pathname);
  if (pathname === '/home') return 'home';
  if (page && ['insights', 'budget', 'payments'].includes(page.id)) return page.id;
  return null;
}

/** The Budget page a path is on, or null off Budget. */
export function budgetPageOf(pathname: string | null): BudgetPageId | null {
  if (!pathname || !(pathname === '/budget' || pathname.startsWith('/budget/'))) return null;
  return BUDGET_PAGES.find((p) => p.href !== '/budget' && (pathname === p.href || pathname.startsWith(`${p.href}/`)))?.id ?? 'overview';
}

const DOT = '·';

/**
 * The Menu button's one line: "Section · Page" ("Budget · Overview"),
 * "Time · Today", or the section alone ("Payments").
 */
export function menuLabel(pathname: string | null): string {
  if (!pathname) return 'Menu';
  if (menuModeOf(pathname) === 'time') {
    const tab = timeTab(pathname);
    const page =
      tab === 'today'
        ? 'Today'
        : tab === 'calendar'
          ? 'Calendar'
          : tab === 'tasks'
            ? 'Tasks'
            : tab === 'scheduling'
              ? 'Scheduling'
              : pathname === '/settings/planning'
                ? 'Settings'
                : (pageForPath(pathname)?.label ?? null);
    return page ? `Time ${DOT} ${page}` : 'Time';
  }
  const budget = budgetPageOf(pathname);
  if (budget) return `Budget ${DOT} ${BUDGET_PAGES.find((p) => p.id === budget)!.label}`;
  if (pathname === '/home') return 'Home';
  const page = pageForPath(pathname);
  if (!page) return 'Menu';
  return page.id === 'debt' ? 'Debts' : page.label;
}
