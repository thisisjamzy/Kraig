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
  `src/logic/importData/useLogic.ts`).
- On main too: checked 4 Dec 2026 by running main (4fed636) on port 3001
  against the same emulator and backup file. "Import complete." shows,
  then is gone within 5 seconds, exactly as on the branch.
- After Continue, "Import complete." shows for a moment, then the page is
  back on "Choose a file": the side menu switches from the Money group to
  the Plan group at the same time, so the page is remounted and its state
  (the summary) is lost. The records are written (checked in the emulator,
  4 Dec 2026, at 1440).
- Likely the app shell choosing its menu group from data that arrives
  during the import, and remounting the route when it changes.
- A fix would keep the restore page mounted (no key change on the shell's
  content), or keep the summary in the URL or session storage.

## Lint: 27 react-hooks/set-state-in-effect errors

- `npx eslint .` in `app/` reports 27 errors, all
  `react-hooks/set-state-in-effect` (state set inside a useEffect, usually
  seeding a form from loaded data). Counted 4 Dec 2026; none are in the
  data workflow files.
- A fix per file: derive the value during render, key the form on the
  record id, or seed state in the loader instead of an effect.
- Where:
  - `src/logic/addTransaction/useLogic.ts:280`
  - `src/logic/addTransaction/useLogic.ts:304`
  - `src/logic/addTransaction/useLogic.ts:411`
  - `src/logic/addTransaction/useLogic.ts:424`
  - `src/logic/addTransaction/useLogic.ts:699`
  - `src/logic/addTransaction/useLogic.ts:730`
  - `src/logic/areaForm/useLogic.ts:42`
  - `src/logic/auditReportDetail/useLogic.ts:27`
  - `src/logic/auditReports/useLogic.ts:67`
  - `src/logic/backfillBatches/useLogic.ts:36`
  - `src/logic/categoryEdit/useLogic.ts:36`
  - `src/logic/createTransactionTemplate/useLogic.ts:118`
  - `src/logic/createTransactionTemplate/useLogic.ts:154`
  - `src/logic/editTransaction/useLogic.ts:118`
  - `src/logic/editTransfer/useLogic.ts:89`
  - `src/logic/onboarding/useLogic.ts:42`
  - `src/logic/onboarding/useLogic.ts:61`
  - `src/logic/projectForm/useLogic.ts:80`
  - `src/logic/projectForm/useLogic.ts:104`
  - `src/logic/reconciliation/useLogic.ts:48`
  - `src/logic/sectionEdit/useLogic.ts:37`
  - `src/logic/taskEdit/useLogic.ts:312`
  - `src/logic/walletEdit/useLogic.ts:70`
  - `src/shared/firestore/hooks.ts:35`
  - `src/shared/firestore/hooks.ts:67`
  - `src/shared/firestore/hooks.ts:106`
  - `src/shared/hooks/useBucketLineItemsByBucket.ts:32`
