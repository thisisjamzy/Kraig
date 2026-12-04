# Separate fixes

Problems found while building something else, kept here so they are fixed
on their own and not folded into unrelated work. Remove an entry when it
is fixed.

## Recurring tasks: the "listing rules" test fails

- Test: `test/recurringTasks.test.ts:238`, "listing rules: a day lists its
  occurrence, undated lists stay short".
- Expected `['2023-05-09']`, got `['2023-05-02', '2023-05-09']`: a day's
  list includes the previous week's occurrence as well.
- Fails on main too (seen 3 Dec 2026), so it is older than the data
  workflow branch.

## Hydration warning in the app shell

- Where: `app/(mobile)/layout.tsx:46`,
  `<div className={isWide ? undefined : styles.shell}>`, which depends on
  `useLayout()`, known only in the browser.
- The server's HTML has a different element where the shell's wrapper is
  (React's diff: `<div className="…shell">` against `<Suspense>`), and React
  reports "Hydration failed because the server rendered HTML didn't match
  the client".
- The same diff also shows `data-theme` and `hidden` differing on the
  theme wrapper (set on the client only).
- Seen on `/projects/plan` at 320, 375, 1024 and 1440, not on every load
  (Playwright on the emulator, 3 and 4 Dec 2026). The page recovers, but
  React re-renders the whole tree on the client.
- A fix would keep the first client render the same as the server's (for
  example, decide `isWide` after mount, or give both shells the same
  wrapper element and switch with a data attribute and CSS).

## Router error right after signing in

- "Internal Next.js error: Router action dispatched before initialization",
  on `/sign-in` at 320px (Playwright on the emulator, 3 Dec 2026), once.
- Looks like a navigation fired by the sign-in form before the router has
  finished starting, on a slow first load. Sign-in still succeeded.
- Also seen once on `/settings/data` at 768 and at 1440 (4 Dec 2026, Playwright,
  right after sign-in), so it is not specific to the sign-in page.
- Not yet reproduced by hand.

## Full restore: the summary disappears straight after the import

- Where: `/settings/import?mode=restore` (`src/screens/ImportData/FullRestore.tsx`,
  `src/logic/importData/useLogic.ts`), the same code as main.
- After Continue, "Import complete." shows for a moment, then the page is
  back on "Choose a file": the side menu switches from the Money group to
  the Plan group at the same time, so the page is remounted and its state
  (the summary) is lost. The records are written (checked in the emulator,
  4 Dec 2026, at 1440).
- Likely the app shell choosing its menu group from data that arrives
  during the import, and remounting the route when it changes.
- A fix would keep the restore page mounted (no key change on the shell's
  content), or keep the summary in the URL or session storage.
