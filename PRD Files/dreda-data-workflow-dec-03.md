# Claude Code brief: IDs, Time and Money exports, and the weekly plan round trip (3 December 2026)

Paste everything below the line into Claude Code, with the repo open at `Kraig/app`. Keep a copy in `Kraig/docs/briefs/` with the other briefs.

What this covers: one way to get data out of Dreda and back in. Every record gets a short, stable ID. An export is either a **Time** workbook or a **Money** workbook, never both. The user can hand a workbook to an LLM (for example to plan the week from a brain dump), get a spreadsheet back and upload it: rows with an ID update that record, rows without one create a new record, and nothing is duplicated. The same files carry analysis-ready sheets so finances and time can be studied outside the app.

The owner's rules (3 December):

1. **Every area, folder, project and task has an ID**, and so does every Money record. An uploaded row with an ID updates that record. A row without an ID creates one. A given ID is never guessed at or matched by name.
2. **An export is Time or Money, never both.** The file says which it is, and each import only accepts its own kind.
3. **The weekly loop:** export the week, let an LLM plan it, upload the spreadsheet it returns, review, apply. Projects are never duplicated and new things are created in the right place.
4. The loop must support a **weekly brain dump**, **recurring tasks** and **priorities**.

This brief **changes** earlier decisions:

- `claude/dreda-import-flow-nov-24.md` said areas, folders and projects are never rows of their own. They now are, on their own sheets of the Time workbook, so they can be renamed, moved and created deliberately. Everything else in that brief stays: tasks still need an area, a folder and a project; review and select; counts before Start; chunks of 20; stop, keep or remove; recovery. This brief extends its runner to updates.
- The Settings > Data workbook import for Money entities (`useLogic.ts`, `dataEntities.ts`, `dataWorkbook.ts`) and its Download template are replaced by the Money import below. **Full restore stays as it is.**
- The single-sheet task template from 23 and 24 November becomes the Tasks sheet of the Time workbook. A file with only a Tasks sheet and no ID column still imports as before (every row is new).

Where the owner did not settle a detail, this brief picks a default and marks it **Default**; the defaults are repeated at the end.

---

You are working in the Dreda Next.js PWA at `Kraig/app`. Read `claude/dreda-project-handover.md` (section 3), `claude/dreda-import-flow-nov-24.md` and `AGENTS.md` first.

House rules: UK English, no em dashes anywhere (copy, comments, sample data, sheet text, commit messages). Semantic tokens only. v1.0 components where they exist. Logic in `src/logic`, `src/shared` and `src/viewmodels`, never in components. Every new Firestore field optional with a safe default. Dates and times in the user's time zone (Africa/Douala unless set otherwise), never through `toISOString()`. Check at 320px, 375px, 768px, 1024px and 1440px, Light and Dark.

## 0. Where it is today (confirm before you build, and report)

1. Whether the 24 November import flow (`importRunner.ts`, `importLog.ts`, `ImportFlow` widgets) has been built, and how far.
2. What `/settings/export` produces today, per entity.
3. How repeating tasks are stored: a rule on the task that makes the next copy when one is done, pre-made instances, or something else. Where `parseRepeats` output goes.
4. Where Today's "pick priorities" stores its choices, and whether any week-level priority exists.
5. Whether actual time spent on a task is recorded anywhere (timer, completed blocks), or only estimates and calendar blocks.
6. Whether every Time and Money document has `updatedAt`. List the collections that do not.
7. How a task's planned day and time block are stored, separately from its due date.

## 1. IDs

### 1.1 The format

Every record gets a `ref`: a two-letter prefix for its type, a hyphen, and six characters.

| Mode | Type | Prefix | Mode | Type | Prefix |
| --- | --- | --- | --- | --- | --- |
| Time | Area | `AR` | Money | Wallet | `WL` |
| Time | Folder | `FD` | Money | Category | `CT` |
| Time | Project | `PJ` | Money | Basket | `BK` |
| Time | Task | `TK` | Money | Basket item | `BI` |
| Time | Recurring task | `RC` | Money | Transaction | `TX` |
| Time | Week priority | `PR` | Money | Debt | `DB` |

- The six characters are five random Crockford base32 characters (no I, L, O or U, so nothing is mistaken for 1 or 0) plus one check character. Example: `PJ-7K2QXM`. The check character catches an ID that an LLM or a person has mistyped.
- Input is forgiving: lower case, a missing hyphen, and O for 0 or I and L for 1 are accepted and normalised. A wrong check character is a problem, never a near match.
- Firestore document ids stay as they are. `ref` is an extra field, used in exports, imports and the UI.

### 1.2 Storing and keeping them unique

- A registry, `users/{uid}/refs/{ref}`, holds `{ collection, docId, createdAt, deletedAt? }`. A ref is created in the same transaction or batch as its record, through the existing write helpers (`newTaskDoc` and the others), so no record can be made without one.
- A ref is **never reused**. Deleting a record sets `deletedAt` on its registry entry. An old file that still names it is told the record was deleted; it is never matched to something new.
- Lookup on import goes through the registry: one read per ref, batched.
- Backfill: `scripts/backfillRefs.ts`, idempotent, gives every existing record a ref and a registry entry, in batches of 450, with a dry run that prints counts per type and five samples. Do not run it; give me the dry run output. Until it has run, the export writes refs for any record that lacks one before building the file.

### 1.3 In the app

- Every detail panel (task, project, folder, area, transaction, basket, item, wallet, debt) shows the ID in its last row, `ID  PJ-7K2QXM`, in `text/muted`, with a copy button. It is never editable.
- Search accepts a ref and opens the record.

## 2. The two workbooks

### 2.1 What every export file has

- **File name:** `dreda-time-2026-W50.xlsx`, or `dreda-money-2026-11.xlsx` (with the range when it is more than one month).
- **About sheet** (first): Mode (`Time` or `Money`), Schema (`dreda-time/1` or `dreda-money/1`), Exported at (local date and time), Range, Export ID, Time zone, Currency. The import reads this first.
- **Instructions for AI sheet**: the rules in section 7, in plain words, so an LLM given the file knows how to fill it in.
- **Lists sheet**: the allowed values for every dropdown (statuses, priorities, types), used for validation in the workbook.
- **Two kinds of sheet and column.** Editable columns have a plain header. Read-only columns and sheets have a grey header, "(read only)" in the header text, and are locked in the workbook. The import ignores them.
- **ID is always the first column.** Columns that point at another record come as a pair: the parent's ID, then its name (`Project ID`, `Project`), so a person or an LLM can read the row and the import can match it exactly.
- **Last changed** (read only, last editable column): the record's `updatedAt` at export, local time. Used to spot conflicts (section 3.3).
- **Action** (last column, dropdown): blank means "apply what this row says". Other values depend on the sheet: `Done`, `Archive`, `Retire`, `Pause`, `End`, `Delete`.
- Dates as text `dd/mm/yyyy`, times `HH:mm`, months `yyyy-mm`, weeks `2026-W50` (Monday to Sunday). Amounts as plain numbers in the user's currency.
- **CSV:** each sheet can also be downloaded as a CSV inside a `.zip`, with the About sheet as `about.csv`.
- **Copy for AI** (button next to Download): copies the Instructions for AI text and the editable sheets as tables, for pasting into a chat. The file is still the way back in.

### 2.2 The Time workbook

Editable sheets:

**Areas**: ID, Area, Colour, Last changed, Action (`Archive`).

**Folders**: ID, Area ID, Area, Folder, Last changed, Action (`Archive`). Changing the Area moves the folder and everything in it.

**Projects**: ID, Area ID, Area, Folder ID, Folder, Project, Status, Priority, Start, Due, Colour, Notes, Open tasks (read only), Last changed, Action (`Done`, `Archive`). Changing the Folder moves the project and its tasks; `areaId` and `bucketId` on its tasks follow.

**Tasks**: ID, Project ID, Area (read only), Folder (read only), Project, Task, Status, Priority, Week priority, Due, Do on, Start, End, Estimate (min), Block time (Yes or No), Series ID (read only), Subtasks, Tags, Notes, Done on (read only), Times moved (read only), Last changed, Action (`Done`, `Delete`).

- Area and Folder are read only here because the project decides them (the task form already works this way). A task moves by changing its Project ID or Project.
- A new task names its project by **Project ID** if the project exists, or by **Area, Folder and Project names** if it is new or the ID is not known. For a new task the Area and Folder cells are therefore read as input, and the 24 November rule applies: all three are required.
- **Do on** is the day the task is planned for; **Due** is its deadline. Start and End make a calendar block (when Block time is Yes); with only Estimate, the task is planned for the day without a block. Map these to the fields found in 0.7 and report the mapping.
- **Week priority**: the rank (1, 2, 3) or ID of a row on the Priorities sheet.

**Recurring**: ID, Project ID, Area, Folder, Project, Task, Repeats, Starts, Ends, Do at, Estimate (min), Priority, Next due (read only), Last changed, Action (`Pause`, `End`).

- One row per repeating task. Repeats takes the phrases `parseRepeats` accepts.
- A change to a Recurring row applies **from the next copy onwards**. Copies already done, and copies already on this week's Tasks sheet, keep what they have (the same rule as basket items: never rewrite history).
- A copy of a recurring task appears on the Tasks sheet with its Series ID. Changing that row changes that copy only.
- Fit this to the model found in 0.3. If repeats live on the task itself, the repeating task is the series and its ref takes the `RC` prefix. Only add a separate series record if the current model cannot express "change from the next copy on". Tell me which way you went.

**Priorities**: ID, Week, Rank, Priority, Done when, Linked IDs (project and task refs, comma separated), Status (Open, Done, Dropped), Last changed, Action (`Delete`). **Default:** up to three per week. Store them in `users/{uid}/weekPriorities/{id}` unless 0.4 finds an existing home.

Read-only sheets, for planning and analysis:

- **Brain dump**: the text the user typed in Plan your week (section 6), one line per row, numbered.
- **Calendar**: the week's fixed events (Google sync and others): Day, Start, End, Title, Source. So a plan can be made around meetings.
- **Last week**: Task ID, Task, Project, Do on, Done on, Estimate (min), Actual (min, if recorded), Times moved, Status.
- **Hours**: Week, Area, Folder, Project, Planned hours, Blocked hours, Done hours, for the last eight weeks.

All figures come from the same view models as Time Insights, so the file and the app never disagree.

### 2.3 The Money workbook

Editable sheets:

**Categories**: ID, Category, Type, Last changed, Action (`Archive`).

**Baskets**: ID, Basket, Type (Expense, Income, Savings, Transfer), Kind (Fixed, Variable), Month (one-time baskets only), Last changed, Action (`Archive`).

**Basket items**: ID, Basket ID, Basket, Item, Category ID, Category, Amount, Due day, Kind, Applies from, Active from (read only), Retired after (read only), Planned this month, Spent, Left (all three read only, for the export month), Last changed, Action (`Retire`, `Delete`).

- Name, category and note are labels and change everywhere, as in the 2 December brief.
- Amount, Due day and Kind are plan figures. A change applies from the month in **Applies from** onwards, through `planHistory`. **Default:** Applies from is filled with the month after the export range, so an uploaded plan never changes months already recorded.
- `Retire` uses the month in Applies from as the first month without the item (`retiredAfter` is the month before). `Delete` follows the existing rule: only when no transaction was ever linked.

**Transactions**: ID, Date, Time, Type, Amount, Wallet ID, Wallet, To wallet ID, To wallet, Basket ID, Basket, Item ID, Item, Category, Description, Note, Debt ID, Unplanned (read only, from `spendSplit`), Month (read only), Week (read only), Last changed, Action (`Delete`).

- The single wallet rule holds: a real wallet or Unaccounted money, never both. To wallet only for transfers.
- Month is always derived from Date (2 December rule). There is no month column to edit.
- Time follows the 23 November rule: a new row with no time takes the time of the import.

**Debts**: ID, Person, Direction (I owe, Owed to me), Amount, Due, Status, Notes, Paid (read only), Left (read only), Last changed, Action (`Delete`, when nothing is paid). Include planned debt payments as described in `claude/dreda-funding-and-planned-debt-dec-02.md` if they are built.

**Wallets** are read only (ID, Wallet, Type, Currency, Balance). Balances are never changed by import; that is what Reconcile is for.

Read-only analysis sheets, from the same view models as Money Insights and Budget:

- **Month summary**: Month, Basket, Item, Planned, Spent, Difference, Status (on plan, over, under, retired).
- **Spending**: Month, Category, Amount, Count.
- **Unplanned**: Month, kind (`no_budget`, `over_plan`, `added_after`), Amount, Count, reasons and avoidability where recorded.
- **Accountability**: Month, Unaccounted for, Explained later.

The Transactions sheet is one row per transaction with every name resolved, so it can be pivoted or handed to an LLM as it is.

### 2.4 Time or Money, never both

1. The export screen asks for one mode. There is no "everything" export (Full backup in Settings stays separate and is not importable here).
2. The Time import is opened only from Time mode, the Money import only from Money mode.
3. The import decides a file's mode from its About sheet. If the About sheet is missing (an LLM built a new file), it decides from the sheet names and the ID prefixes in the file.
4. A file of the other mode is refused with a way forward: "This is a Money file. Open it from Money > Import."
5. A file that holds sheets or IDs of both modes is refused: "This file mixes Time and Money. Split it into two files." No partial import.
6. An ID whose prefix does not belong on its sheet (`TX-…` on Tasks) is a problem on that row.
7. Links between modes (a task linked to a transaction) are neither exported nor changed by an import.

## 3. How an uploaded row is read

### 3.1 Matching

1. **ID given and found:** the row updates that record. Only cells that differ from the record as it is now count as changes.
2. **ID given and not found, deleted, or with a wrong check character:** the row needs a look ("This ID is not in your Dreda" or "This was deleted on 28 Nov"). It is never created as new.
3. **ID blank:** the row is new. Its parents are found by parent ID if given, otherwise by name within the parent (`normalizeName`), otherwise created. The "Did you mean" check (similarity 0.85 or more) runs before anything is created, as in the 23 November brief.
4. **A new row whose name already exists in the same parent** (a new Projects row called "Website" in a folder that has a Website project) is a Duplicate: "Did you mean Website (PJ-7K2QXM)?" with Use existing and Create new. **Default:** Use existing. This is the guard against duplicated projects.
5. **The same new name in several places in one file** (a new project on the Projects sheet and in ten task rows) is one new record.
6. **ID and name disagree** on a parent reference (Project ID points at Admin but Project says Website): the ID wins, and the row carries a note, "Project name did not match; used Admin".
7. **The same ID on two rows:** both rows need a look.
8. **Rows left out of the file change nothing.** Deleting a row from the sheet never deletes the record. Only `Delete` in Action deletes, and only where the app allows it.

### 3.2 Blank cells

**Default:** for an existing record a blank cell means "no change", so a column an LLM leaves empty never wipes data. To clear a value, write `CLEAR`. Say this on the Instructions sheet and in the template's notes.

### 3.3 Conflicts

If a row has changes and its record's `updatedAt` is later than the row's Last changed, the record was changed in Dreda after the export. The row is a Conflict: the review shows the value in Dreda, the value in the file, and lets the user pick per field. **Default:** Conflict rows start unticked.

### 3.4 Other columns

- Read-only columns and sheets are ignored. If any were edited, the review says so once ("Read-only columns were changed on 6 rows and ignored").
- Unknown columns are ignored and listed. The column mapping step from the 24 November brief still runs when the headers do not match.

## 4. Review: one screen for new and changed rows

Extend the 24 November Review and select step.

- **Tabs per sheet** with counts: Tasks 46, Projects 3, Recurring 2, Priorities 3. Read-only sheets do not appear.
- **Check tags:** New, Changed, Unchanged, Conflict, Duplicate, Needs a look, Time clash.
- **Changed rows** show only the cells that change: the old value struck through in `text/muted`, the new value after it. Opening the row shows every change in a list.
- **Unchanged rows** are hidden by default (filter "Show unchanged"), never written, and not counted.
- Starting selection: New and Changed ticked; Conflict, Duplicate and Time clash unticked; Needs a look unticked until fixed.
- **Ready to apply** (the 24 November Ready to import screen) counts every kind:

```
Ready to apply  dreda-time-2026-W50.xlsx  (Time)

  New            14 tasks, 1 project, 1 recurring task, 3 priorities
  Changed        31 tasks, 2 projects, 1 recurring task
  Done           6 tasks
  Database       61 writes in 3 chunks of 20
  Not applied    9 rows (4 unchanged hidden, 2 conflicts, 3 need a look)

  [ Back ]                                   [ Apply ]
```

## 5. Applying, the log, and undo

1. Reuse the runner, log, chunks of 20, stop, keep or remove, and recovery from the 24 November brief. A chunk now holds up to 20 records of any kind.
2. **Order:** areas, folders, projects, recurring tasks, tasks, priorities, so a parent always exists before its children. Money: categories, baskets, basket items, debts, transactions.
3. New records get their Firestore id and their ref in the plan, before any write.
4. Updates go through the app's existing update functions, never hand-built writes, and set `updatedAt`.
5. For every update the log stores the **before** values of the changed fields.
6. **Undo** deletes what was created (24 November rules) and puts back the before values of what was changed. A record changed again in Dreda since the import is left as it is and listed in the undo report.
7. The finished screen offers **Download report**: the uploaded file with a Result column added (Created PJ-…, Updated, Skipped and why), so the IDs of new records can be fed back to the LLM next week.

## 6. The weekly plan

### 6.1 Plan your week (Time mode)

The existing Time plan screen (`/projects/plan`) gains a guided flow, also reachable from Today on Fridays to Sundays (**Default**):

1. **Brain dump.** A large text box: "Everything on your mind for next week." Saved as the week's brain dump. Optional.
2. **What to include.** The week (**Default:** next week), and ticks for: open tasks planned or due that week, overdue tasks, tasks with no day, recurring tasks due that week, calendar events, last week, and current priorities. All ticked by default. The areas to include (**Default:** all).
3. **Export.** Download the Time workbook, or Copy for AI. Both include the brain dump and the Instructions for AI.
4. **Upload the plan.** Drop the file that came back. It goes through Review (section 4) and Apply (section 5).
5. **See the week.** Opens the Calendar week view on the planned week.

The brain dump never becomes tasks by itself. The LLM (or the user) turns its lines into new rows on the Tasks sheet, and they come in through Review like any other new task.

### 6.2 Money

- **Review your month**, from Budget: exports the Money workbook for a month (**Default:** last full month and this month to date) or any range up to 24 months for analysis.
- **Plan next month**: the same export with the month after as Applies from. Basket item changes uploaded from it apply from that month.

### 6.3 Settings > Data

One Data page with two cards, Time and Money, each with Export, Import and Download template (an empty workbook with the Lists and Instructions sheets). Full backup and Full restore sit below as a separate block. The old entity template and workbook import are removed.

## 7. The Instructions for AI sheet

Write this into every Time workbook (and a Money version with its own sheet names and actions). Keep the wording; adjust only names that differ in the code.

```
This file comes from Dreda, a time and money planner. It is a Time file.
Return it as an .xlsx file with the same sheets and the same column headers.

IDs
- The first column of every sheet is the ID. Never change, invent or reuse an ID.
- To add something new, add a row with the ID left blank.
- To change something, change cells on its existing row and keep its ID.
- Removing a row does nothing. To complete or delete, choose it in the Action column.

Columns
- Grey columns and sheets marked (read only) are for reading. Changes to them are ignored.
- A blank cell on an existing row means no change. Write CLEAR to empty a value.
- Every task needs a project. Use the Project ID of an existing project.
  For a new project, leave Project ID blank and fill Area, Folder and Project,
  copying names exactly from the Areas, Folders and Projects sheets where they exist.
- Never create a project, folder or area that already exists under another spelling.
- Dates dd/mm/yyyy, times HH:mm, weeks like 2026-W50. Use only values from the Lists sheet.

Planning the week
- Turn each Brain dump line into tasks, or leave it out if it is not a task.
- Plan around the Calendar sheet. Do not plan more hours than are free.
- Use Last week and Hours to set realistic estimates.
- Set up to three Priorities for the week and link tasks to them.
- To change a repeating task for good, edit its Recurring row. To move one week's copy, edit its Tasks row.
```

## 8. Phone

- Export: the same steps as stacked lists; Download hands the file to the share sheet.
- Import: the file picker; Review becomes the list layout from the 24 November brief, with Changed rows showing "3 changes" on the second line and the changes in the row's sheet.
- Plan your week works on phone; Copy for AI is the main button there.

## 9. Where the code goes

- `src/shared/refs/`: ref generation, check character, normalising, registry reads and writes, with tests.
- `src/shared/exchange/schema/time.ts` and `money.ts`: one definition per sheet (columns, editable or read only, parser, writer, matching key). The export, the template, the importer and the Instructions sheet are all built from these, so they cannot drift.
- `src/shared/exchange/exportWorkbook.ts`, `readWorkbook.ts` (mode detection, matching, diff, conflicts) and `applyPlan.ts` (building on `importRunner.ts`).
- `src/widgets/ImportFlow/`: the review tabs and the changed-cell display.
- `src/screens/PlanWeek/` for the guided flow; the Settings Data page rebuilt on the two cards.
- Retire `useLogic.ts`, `dataEntities.ts`, `dataWorkbook.ts` and `src/screens/DownloadTemplate` once the Money import covers them. Keep Full restore.

## 10. Tests

1. Refs: format, check character, normalising (lower case, O and 0, missing hyphen), a mistyped ref is rejected, a deleted ref is never reused.
2. Export then import the same Time file with no edits: zero writes, every row Unchanged.
3. Rename one project and move one task to another project in the file: two updates; the task's `areaId` and `bucketId` follow its new project.
4. A new task naming an existing project by name but no ID: no new project is created. A new Projects row with an existing name: Duplicate, Use existing by default.
5. A row with an unknown or deleted ID: Needs a look, nothing created.
6. A blank cell on an existing row changes nothing; `CLEAR` empties the field.
7. A record changed in Dreda after export and changed in the file: Conflict, unticked.
8. A Money file opened in the Time import, and a file with both kinds of sheet: refused, no writes.
9. A Recurring row edit changes future copies only; editing a copy on the Tasks sheet changes that copy only.
10. A basket item amount change with Applies from next month: this month keeps its figure.
11. Undo after an import that created 10 and changed 10 records: the 10 are deleted, the 10 have their before values; a record edited after the import is left and reported.
12. The analysis sheets' totals equal the figures shown in Insights and Budget for October and November.

Then by hand: run Plan your week with a brain dump of ten lines, export, give the file to an LLM with its Instructions sheet, upload what comes back, and check that no project, folder or area was duplicated, that the brain dump lines became tasks in the right projects, and that the Calendar shows the week as planned.

## Report back

The answers to section 0; files changed and created; new fields, collections and paths; the backfill dry run; the mapping of Do on, Start, End and Estimate to stored fields; how recurring tasks were fitted; anything left undone.

## Defaults for the owner to confirm

1. Areas, folders and projects can be created and edited as rows on their own sheets, which reverses the 24 November rule; tasks still need all three.
2. A blank cell on an existing record means no change; `CLEAR` empties a field.
3. A new row with a name that already exists in the same parent uses the existing record unless the user picks Create new.
4. Conflict rows (changed in Dreda after export) start unticked.
5. Removing a row from the file never deletes anything; only Action `Delete` does.
6. Basket item plan changes from an upload apply from the month after the export range.
7. Up to three week priorities.
8. Plan your week exports next week by default and is suggested on Today from Friday to Sunday.
9. Weeks run Monday to Sunday.
10. Money export for review covers last month and this month to date by default, up to 24 months.
11. Wallet balances are never changed by import.
12. The Settings > Data entity import and template are removed; Full restore stays.
