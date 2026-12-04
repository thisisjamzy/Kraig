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

## Router error while signing in at 320px

- "Internal Next.js error: Router action dispatched before initialization",
  on `/sign-in` at 320px (Playwright on the emulator, 3 Dec 2026), once.
- Looks like a navigation fired by the sign-in form before the router has
  finished starting, on a slow first load. Sign-in still succeeded.
- Not yet reproduced by hand.
