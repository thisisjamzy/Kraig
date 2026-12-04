Builds the data workflow brief (`docs/briefs/dreda-data-workflow-dec-03.md`, now the only copy) in five phases. Each phase was checked and approved by the owner before the next. The Money analysis sheets (Month summary, Spending, Unplanned, Accountability) were dropped and are not built.

## What each phase does

**1. Record IDs.** Every record gets a short ID (`TX-PVES7N`, `WL-…`, `RC-…`) with a check character, written at every create. A registry in `users/{uid}/refs/{ref}` keeps each ID unique and points to its record. Deletes mark the entry `deletedAt` and IDs are never reused. Search finds records by ID, and record pages show an ID row. IDs made offline are claimed and settled with the server before any export. `scripts/backfillRefs.ts` gives existing records an ID (dry run by default).

**2. Time workbook and Plan your week.** A Time workbook export (Areas, Folders, Projects, Tasks, Recurring, Week priorities, plus About, Instructions for AI and Lists) built from one schema per sheet. Tasks get an optional `deadline` field for the Due column, and overdue and due-soon read it first. Plan your week on `/projects/plan` is a guided flow: export, a prompt for your AI chat, then import. Progress is kept on the export document. Today suggests it from Friday to Sunday and shows "Import your plan" until the import is done.

**3. Time import.** Reads the returned file against the export snapshot, with a column mapping step for renamed headers. The review shows the week as a calendar (clashes and block checks) and every change by sheet, with sheet row numbers. Apply writes through the same functions as the task form and Calendar drag. Undo restores only records unchanged since the import. Recurring has End (no Pause); Week priorities have Drop.

**4. Money export and import, Settings > Data.** A Money workbook (Categories, Baskets, Basket items, Transactions, Debts, with wallets and Unaccounted money `WL-000000`) for any range of months. The import review covers conflicts, duplicates, the single wallet rule and plan changes from an Applies from month. An export's snapshot (every row's exported values, for the conflict checks) stays in the export document when small; past 400 KB its rows go into pages in `exports/{id}/parts`, so a 24-month export never meets Firestore's 1 MiB limit. Steps run one at a time through the app's Money functions, so balances move as they do by hand. Undo runs the inverse steps, restores a deleted transaction with the same document and TX ID, and skips records changed since the import. Settings > Data now has Time and Money cards, Full backup and Full restore. The old download-template page is removed. Budget's menu has Review your month and Plan next month, with plan changes applying from the month after the export.
- Duplicate rule: a new transaction with the same wallet, type, amount, day (user's zone) and description as one in Dreda starts unticked; ticking it adds it. Identical new rows within one file are both added, each noted "Same as row N in this file."
- Debts are deleted in Dreda only (no Delete in the file).

**5. CSV zip, Copy for AI, phone.** Each workbook can also be downloaded as CSV files in a `.zip` (about.csv first), or copied for an AI chat (instructions, About, Lists and every sheet as tables). The `.xlsx` stays the way back in. Phone Budget gets a Money files row (download, Copy for AI, Import), and phone Today shows the Plan your week suggestion.

## Commits

- `58ba475` Record IDs: refs on every record, the registry, search and the ID row (phase 1)
- `4aff1c3` Time workbook export and Plan your week, steps 1 to 3 (phase 2)
- `8bedfb6` Settle ID claims before export, test tooling, screens
- `82a2595` Keep the import log plain: planned registry entries carry a marker, not serverTimestamp() (also fixes the 24 Nov task import)
- `b20513a` Time file import: review the week, apply, undo (phase 3)
- `c4f3410` Money export and import, Settings > Data (phase 4)
- `3ae4915` Money import: duplicates can go through, Undo restores deletes and skips changed records
- `cd5d686` CSV zip, Copy for AI, phone Money files (phase 5)
- `b3e4ccd` Money import: note identical new transaction rows in one file
- `e6dda65` Brief: owner's edits to the data workflow brief
- `8e668a7` Keep this description in docs/briefs
- The latest commit: export snapshots in pages past 400 KB; one copy of the brief in docs/briefs

## New Firestore fields and collections

All new fields are optional; existing records read as before.

| Where | What |
|---|---|
| `users/{uid}/refs/{ref}` (new) | Registry: `kind`, `collection`, `docId`, `path`, `createdAt`, `deletedAt`. Create needs all but `deletedAt`; update may change only `deletedAt`, `collection`, `docId`, `path`; no deletes. |
| `users/{uid}/weekPriorities/{id}` (new) | `week`, `rank`, `title`, `doneWhen`, `linkedRefs`, `status` (Open, Done, Dropped), `ref`. |
| `users/{uid}/exports/{id}` (new) | Export snapshot: `mode`, `schema`, `week`, `range`, `from`, `to`, `appliesFrom`, `timeZone`, `weekHours`, `sheets`, `parts`, `counts`, `stage`. `sheets` is empty and `parts` is the page count when the rows are paged. |
| `users/{uid}/exports/{id}/parts/{p000…}` (new) | A long export's snapshot pages: `sheet`, `index`, `rows`. Written once (no updates). |
| `ref` on accounts, categories, transactions, transfers, buckets, bucket line items, debts, areas, sections, projects, tasks | The record's ID. |
| `deadline` on tasks | The Due column. |
| `users/{uid}/settings/import-{id}` | Import log gains kind `moneyImport` and per-step `steps.s{i}`. |

## Steps for the owner

1. `npm run phone:approve`: phone files changed in this branch, including `ProjectsScreen.tsx`, `BucketsScreen.tsx`, `BudgetTab.tsx`, `PlanningTabs.module.css` and the removed download-template page.
2. Take a Full backup of the real account.
3. Deploy the rules and the app together. The app writes to `refs`, `weekPriorities`, `exports` and `exports/{id}/parts`, which the old rules refuse.
4. Run the backfill: `TARGET_EMAIL=<email> npx tsx scripts/backfillRefs.ts` (dry run), then with `--apply`.

Not done by Claude: no backfill with `--apply`, no rules deploy.

## Checks

- `test:exchange` 70 (including a 24-month Money export of 3,000 transactions: paged under 1 MiB, conflicts still found), `test:import` 42, `test:refs` 21, `test:time` 29, rules 48: all pass.
- A 3,000-row snapshot saved and read back through the app's code on the emulator, under the rules.
- Emulator runs with screenshots at 320, 375, 768, 1024 and 1440: `scripts/importScreens.ts`, `scripts/moneyScreens.ts`, `scripts/phase5Screens.ts`.

## Separate fixes list (`docs/SEPARATE-FIXES.md`, not in this PR)

- Recurring tasks: the "listing rules" test fails.
- Hydration warning in the app shell.
- Router error right after signing in.
- Full restore: the summary disappears straight after the import (on main too).
- Lint: 27 `react-hooks/set-state-in-effect` errors (listed by file and line).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
