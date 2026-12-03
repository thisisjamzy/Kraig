# Claude Code brief: IDs, Time and Money exports, and the weekly plan round trip (3 December 2026)

Paste everything below the line into Claude Code, with the repo open at `Kraig/app`. Keep a copy in `Kraig/docs/briefs/` with the other briefs.

What this covers: one way to get data out of Dreda and back in. Every record gets a short, stable ID. An export is either a **Time** workbook or a **Money** workbook, never both. Each week the user exports their time, brain dumps into an LLM with that file, and uploads the spreadsheet the LLM returns. Dreda already lets a task be time blocked; the current scheduling sheets do not carry that. In the redesign the **Tasks sheet carries each task's time block** (date, start, end), so the LLM can set the whole week's dates and times in one pass, and every block is checked against the calendar and the working day before anything is written. Rows with an ID update that record, rows without one create a new record, and nothing is duplicated. The same files carry analysis-ready sheets so finances and time can be studied outside the app.

The owner's rules (3 December):

1. **Every area, folder, project and task has an ID**, and so does every Money record. An uploaded row with an ID updates that record. A row without an ID creates one. A given ID is never guessed at or matched by name.
2. **An export is Time or Money, never both.** The file says which it is, and each import only accepts its own kind.
3. **The week runs: export, brain dump, LLM, import.** The brain dump happens in the LLM conversation, with the exported file in hand. Dreda does not collect it.
4. **Time blocking happens on the task rows.** There is no separate blocks sheet. A task row's Date, Start and End are the task's time block, exactly as if it had been set in the task form or dragged onto the Calendar. Dates and times must be read exactly and checked for clashes as a whole week.
5. The loop must support **recurring tasks** and **priorities**. Projects are never duplicated, and new things are created in the right place.

This brief **changes** earlier decisions:

- `claude/dreda-import-flow-nov-24.md` said areas, folders and projects are never rows of their own. They now are, on their own sheets of the Time workbook, so they can be renamed, moved and created deliberately. Everything else in that brief stays: tasks still need an area, a folder and a project; review and select; counts before Start; chunks of 20; stop, keep or remove; recovery. This brief extends its runner to updates.
- The 23 and 24 November task template had Due date, Start time and End time, but the times were read loosely and were not written as the task's time block in the way the Calendar writes one. The Tasks sheet now has explicit **Date, Start, End and Block time** columns that map onto Dreda's own task block, and can also **move or clear** an existing block. A file in the old layout still imports: its Start and End become the block on its Due date.
- The Settings > Data workbook import for Money entities (`useLogic.ts`, `dataEntities.ts`, `dataWorkbook.ts`) and its Download template are replaced by the Money import below. **Full restore stays as it is.**

Where the owner did not settle a detail, this brief picks a default and marks it **Default**; the defaults are repeated at the end.

---

You are working in the Dreda Next.js PWA at `Kraig/app`. Read `claude/dreda-project-handover.md` (section 3), `claude/dreda-import-flow-nov-24.md` and `AGENTS.md` first.

House rules: UK English, no em dashes anywhere (copy, comments, sample data, sheet text, commit messages). Semantic tokens only. v1.0 components where they exist. Logic in `src/logic`, `src/shared` and `src/viewmodels`, never in components. Every new Firestore field optional with a safe default. Dates and times in the user's time zone (Africa/Douala unless set otherwise), never through `toISOString()` or a UTC `Date`. Check at 320px, 375px, 768px, 1024px and 1440px, Light and Dark.

## 0. Where it is today (confirm before you build, and report)

1. Whether the 24 November import flow (`importRunner.ts`, `importLog.ts`, `ImportFlow` widgets) has been built, and how far.
2. What `/settings/export` produces today, per entity, and whether any export or template carries a task's time block.
3. **How a task's time block is stored**: the fields (planned day, start, end, duration, "block the time in my calendar"), how they differ from the due date, which function the task form and the Calendar drag use to set and clear them, and how a block reaches Google Calendar.
4. How repeating tasks are stored: a rule on the task that makes the next copy when one is done, pre-made instances, or something else. Where `parseRepeats` output goes, and how a repeating task's time is kept.
5. Where Today's "pick priorities" stores its choices, and whether any week-level priority exists.
6. Whether actual time spent on a task is recorded anywhere (timer, completed blocks), or only estimates and blocks.
7. Whether every Time and Money document has `updatedAt`. List the collections that do not.
8. Where working hours, the calendar's visible hours and the time conflict check live.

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
- **About sheet** (first): Mode (`Time` or `Money`), Schema (`dreda-time/1` or `dreda-money/1`), Exported at (local date and time), Range, Export ID, Time zone, Currency. For Time also: Week (`2026-W50`), Week starts (`Monday 08/12/2026`), Working hours per weekday (for example `Mon to Fri 08:00 to 18:00`, `Sat 09:00 to 13:00`, `Sun off`), and Shortest block (**Default:** 15 minutes). The import reads this first.
- **Instructions for AI sheet**: the rules in section 7, in plain words, so an LLM given the file knows how to fill it in.
- **Lists sheet**: the allowed values for every dropdown (statuses, priorities), used for validation in the workbook.
- **Two kinds of sheet and column.** Editable columns have a plain header. Read-only columns and sheets have a grey header, "(read only)" in the header text, and are locked in the workbook. The import ignores them.
- **ID is always the first column.** Columns that point at another record come as a pair: the parent's ID, then its name (`Project ID`, `Project`), so a person or an LLM can read the row and the import can match it exactly.
- **Last changed** (read only, last editable column): the record's `updatedAt` at export, local time. Used to spot conflicts (section 3.3).
- **Action** (last column, dropdown): blank means "apply what this row says". Other values depend on the sheet: `Done`, `Archive`, `Retire`, `Pause`, `End`, `Delete`.
- Amounts as plain numbers in the user's currency. Weeks as `2026-W50`, Monday to Sunday. Months as `yyyy-mm`. Dates and times as in section 2.4.
- **CSV:** each sheet can also be downloaded as a CSV inside a `.zip`, with the About sheet as `about.csv`.
- **Copy for AI** (button next to Download): copies the Instructions for AI text and every sheet as tables, for pasting into a chat. The file is still the way back in.

### 2.2 The Time workbook

**Areas**: ID, Area, Colour, Last changed, Action (`Archive`).

**Folders**: ID, Area ID, Area, Folder, Last changed, Action (`Archive`). Changing the Area moves the folder and everything in it.

**Projects**: ID, Area ID, Area, Folder ID, Folder, Project, Status, Priority, Start, Due, Colour, Notes, Open tasks (read only), Last changed, Action (`Done`, `Archive`). Changing the Folder moves the project and its tasks; `areaId` and `bucketId` on its tasks follow.

**Tasks** (the scheduling sheet): ID, Project ID, Area (read only), Folder (read only), Project, Task, Status, Priority, Week priority, Due, **Date, Start, End, Block time**, Estimate (min), Series ID (read only), Subtasks, Tags, Notes, Done on (read only), Times moved (read only), Last changed, Action (`Done`, `Delete`).

- Area and Folder are read only here because the project decides them (the task form already works this way). A task moves by changing its Project ID or Project.
- A new task names its project by **Project ID** if the project exists, or by **Area, Folder and Project names** if it is new or the ID is not known. For a new task the Area and Folder cells are therefore read as input, and the 24 November rule applies: all three are required.
- **Week priority**: the rank (1, 2, 3) or ID of a row on the Priorities sheet.

**The time block columns.** These map onto the fields found in 0.3; nothing new is invented for the block itself.

| Column | Meaning |
| --- | --- |
| Due | The deadline. Separate from when the work is done |
| Date | The day the task is planned for |
| Start, End | The time block on that day. Both, or Start with Estimate (End is worked out as Start plus Estimate) |
| Block time | Yes: the block is put in the calendar, as the task form's "Block the time in my calendar". No: the task keeps its times but is not blocked. **Default:** Yes whenever Start is filled |
| Estimate (min) | How long the task takes. Used for End when End is blank, and to check the block is long enough |

- **Date with no times**: the task is planned for that day with no block (it sits in Today's To plan tray).
- **Times with no Date**: needs a look ("Which day?").
- **Moving a block**: change Date, Start or End on the existing row. **Clearing a block**: write `CLEAR` in Start (End and Block time clear with it); Date stays unless also cleared.
- **One block per task**, as in Dreda today. **Default:** work that needs two sittings is two tasks (for example "Draft report, part 1" and "part 2"). If 0.3 finds the app already supports several blocks per task, tell me before building anything for it.
- Every task in the week that already has a block is exported with it, so the LLM sees what is fixed.
- **Recurring copies**: every copy of a recurring task that falls in the exported week is on this sheet with its Series ID and its time, so it can be moved like any other task. If copies are not normally made ahead of time (0.4), the export makes that week's copies first and reports how many.

**Recurring**: ID, Project ID, Area, Folder, Project, Task, Repeats, Starts, Ends, Start, End, Block time, Estimate (min), Priority, Next due (read only), Last changed, Action (`Pause`, `End`).

- One row per repeating task. Repeats takes the phrases `parseRepeats` accepts. Start and End give each future copy its block.
- A change to a Recurring row applies **from the first copy after the exported week**. Copies already done, and copies on this week's Tasks sheet, keep what they have (the same rule as basket items: never rewrite history). To change this week's copy, change its Tasks row.
- Fit this to the model found in 0.4. If repeats live on the task itself, the repeating task is the series and its ref takes the `RC` prefix. Only add a separate series record if the current model cannot express "change from a given copy on". Tell me which way you went.

**Priorities**: ID, Week, Rank, Priority, Done when, Linked IDs (project and task refs, comma separated), Status (Open, Done, Dropped), Last changed, Action (`Delete`). **Default:** up to three per week. Store them in `users/{uid}/weekPriorities/{id}` unless 0.5 finds an existing home. A new task can be linked by putting the priority's rank in its Week priority cell.

Read-only sheets, for planning and analysis:

- **Calendar**: Date, Start, End, Title, Source (Google, Dreda event), All day. Fixed events for the week that the plan must go around. Tasks with blocks are not repeated here; they are on the Tasks sheet.
- **Free time**: Date, From, To, Minutes. The gaps in each working day after calendar events and blocked tasks, worked out at export. A convenience for the LLM; the import checks clashes against live data, not this sheet.
- **Last week**: Task ID, Task, Project, Date, Start, End, Done on, Estimate (min), Actual (min, if recorded), Times moved, Status. So estimates can be set from what really happened.
- **Hours**: Week, Area, Folder, Project, Planned hours, Blocked hours, Done hours, for the last eight weeks.

All read-only figures come from the same view models as Time Insights, so the file and the app never disagree.

### 2.3 Time blocking from the file, the same as in the app

1. A block set by import is written through the same function the task form and the Calendar drag use (0.3). Google Calendar sync, reminders, the To plan tray and Today's timeline behave exactly as for a block made by hand.
2. The Calendar, Today and Time Insights need no special handling for imported blocks. If any of them reads the block differently from the others today, report it.
3. The old export templates and the Settings data template carried no block, or carried times that did not become a block. Both now carry the four columns above.

### 2.4 Dates and times, exactly

The plan depends on these being read the same way every time.

1. **Formats in the export:** Due and Date as text `dd/mm/yyyy`; Start and End as text `HH:mm`, 24-hour, in the time zone on the About sheet. Cells are formatted as text so a spreadsheet cannot turn them into serial numbers or shift them.
2. **What the import accepts:** everything the 23 November date reader accepts (Excel serials converted by hand, `5 Dec 2026`, `05/12/2026`, ISO `2026-12-05`, French months), and times as `14:30`, `1430`, `2:30 pm`, `9h30`. A cell holding a date and a time together (`05/12/2026 14:00`) is split. Day first when ambiguous.
3. **No `Date` object** exists between the file and the write. Dates become `yyyy-mm-dd` strings and times `HH:mm` strings; any Timestamp is built once, in the user's time zone, by one helper, `localInstant(date, time, timeZone)`.
4. **End must be after Start, on the same day. Default:** a block never crosses midnight; a row that would is a problem ("End is after midnight. Split this into two tasks").
5. **Shortest block:** 15 minutes (**Default**). Minutes are kept as given; nothing is rounded or snapped.
6. **Inside the week:** a block dated outside the exported week needs a look ("This is outside week 50. Keep it?"), and can be ticked to keep. Due dates may fall anywhere.
7. **Time zone:** if the About sheet's time zone differs from the user's current one, the review says so once and reads the file in the About sheet's zone.

### 2.5 The Money workbook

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

### 2.6 Time or Money, never both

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
4. **A new row whose name already exists in the same parent** (a new Projects row called "Website" in a folder that has a Website project, or a new task with the same title as an open task in the same project) is a Duplicate: "Did you mean Website (PJ-7K2QXM)?" with Use existing and Create new. **Default:** Use existing. This is the guard against duplicated projects and tasks. When a new task row is merged into an existing task, its Date, Start and End are applied to the existing task as a change.
5. **The same new name in several places in one file** (a new project on the Projects sheet and in ten task rows) is one new record.
6. **ID and name disagree** on a parent reference (Project ID points at Admin but Project says Website): the ID wins, and the row carries a note, "Project name did not match; used Admin".
7. **The same ID on two rows:** both rows need a look.
8. **Rows left out of the file change nothing.** Deleting a row from the sheet never deletes the record or its block. Only `Delete` in Action deletes, and only where the app allows it.

### 3.2 Blank cells

**Default:** for an existing record a blank cell means "no change", so a column an LLM leaves empty never wipes data or removes a block. To clear a value, write `CLEAR`. Say this on the Instructions sheet and in the template's notes.

### 3.3 Conflicts

If a row has changes and its record's `updatedAt` is later than the row's Last changed, the record was changed in Dreda after the export (for example the user dragged the task on the Calendar). The row is a Conflict: the review shows the value in Dreda, the value in the file, and lets the user pick per field. **Default:** Conflict rows start unticked.

### 3.4 Time checks on task blocks

Run on the whole week at once, against live data at the moment of review (not the Free time sheet), after the file's own moves and clears are taken into account, so a task moved out of the way in the same file clears the clash it was causing:

| Check | Tag | Starting selection |
| --- | --- | --- |
| Overlaps a calendar event | Time clash | Unticked |
| Overlaps another blocked task (in the file or already in Dreda) | Time clash | Unticked |
| Outside working hours, or on a day off | Outside hours | Ticked, with a note |
| Times with no Date, End not after Start, crosses midnight, shorter than the shortest block | Needs a look | Unticked until fixed |
| Block outside the exported week | Needs a look | Unticked, can be ticked |
| Block much shorter or longer than Estimate (under 50% or over 150%) | Note only | Unchanged |
| A day blocked for more than its working hours | Note on the day | Unchanged |
| Block on a task that is Done or Cancelled | Needs a look | Unticked |
| Block ends after the task's Due | Note only | Unchanged |

Reuse the existing time conflict check (0.8) for the overlap tests, and the existing clash choice for a ticked clash (keep the clash, drop the time, or skip). A clash can also be fixed in place by editing the time.

### 3.5 Other columns

- Read-only columns and sheets are ignored. If any were edited, the review says so once ("Read-only columns were changed on 6 rows and ignored").
- Unknown columns are ignored and listed. The column mapping step from the 24 November brief still runs when the headers do not match.

## 4. Review: one screen for new and changed rows

Extend the 24 November Review and select step.

- **Week tab first** (Time imports where any task has a Date): the planned week as a Calendar week view, using the Calendar / Web / Week geometry from `claude/dreda-time-module.md`. Calendar events are shown greyed and fixed. Blocked tasks that do not change are shown at reduced strength. Newly blocked tasks have a dashed outline and a "New" tag; moved tasks show a faint ghost at their old place; cleared blocks are struck through at their old place. Clashes have a `status/error` outline and their tag. Tasks planned for a day with no time sit in each day's all-day row. Clicking a block opens its task row; dragging one changes its Date, Start and End in the review only (nothing is written until Apply). Each day's header shows blocked hours against working hours. On phone this is the day view with a day strip, clashes marked on the strip.
- **Tabs per sheet** after it, with counts: Tasks 46, Projects 3, Recurring 2, Priorities 3. Read-only sheets do not appear.
- **Check tags:** New, Changed, Unchanged, Conflict, Duplicate, Needs a look, Time clash, Outside hours.
- **Changed rows** show only the cells that change: the old value struck through in `text/muted`, the new value after it (`Tue 09/12 10:00 to 11:30` struck through, then `Wed 10/12 14:00 to 15:30`). Opening the row shows every change in a list.
- **Unchanged rows** are hidden by default (filter "Show unchanged"), never written, and not counted.
- Starting selection: New and Changed ticked; Conflict, Duplicate and Time clash unticked; Needs a look unticked until fixed; section 3.4 for the rest.
- **Ready to apply** (the 24 November Ready to import screen) counts every kind:

```
Ready to apply  dreda-time-2026-W50.xlsx  (Time, week 50)

  New            14 tasks (11 time blocked), 1 project, 3 priorities
  Changed        31 tasks (9 blocks moved, 2 cleared), 1 recurring task
  Done           6 tasks
  Week           31 h blocked of 46 h working time, 0 clashes
  Database       58 writes in 3 chunks of 20
  Not applied    9 rows (4 unchanged hidden, 2 clashes, 3 need a look)

  [ Back ]                                   [ Apply ]
```

## 5. Applying, the log, and undo

1. Reuse the runner, log, chunks of 20, stop, keep or remove, and recovery from the 24 November brief. A chunk now holds up to 20 records of any kind.
2. **Order:** areas, folders, projects, recurring tasks, tasks, priorities, so a parent always exists before its children. Money: categories, baskets, basket items, debts, transactions.
3. New records get their Firestore id and their ref in the plan, before any write.
4. Updates go through the app's existing update functions, never hand-built writes, and set `updatedAt`. A task's block is set, moved or cleared through the same function the task form and the Calendar use (section 2.3).
5. For every update the log stores the **before** values of the changed fields, including the block.
6. **Undo** deletes what was created (24 November rules) and puts back the before values of what was changed, so moved and cleared blocks return to where they were. A record changed again in Dreda since the import is left as it is and listed in the undo report.
7. The finished screen offers **Open the week** (Calendar, week view, on the planned week) and **Download report**: the uploaded file with a Result column added (Created TK-…, Updated, Skipped and why) and the new IDs filled in, so next week's conversation can start from it.

## 6. The weekly plan

### 6.1 Plan your week (Time mode)

The existing Time plan screen (`/projects/plan`) becomes a guided flow in the owner's order. It is also suggested on Today from Friday to Sunday (**Default**).

1. **Export.** Choose the week (**Default:** next week) and what to include, all ticked by default: open tasks planned or due that week, overdue tasks, tasks with no day, recurring copies for that week, calendar events, free time, last week, hours, current priorities; and the areas to include (**Default:** all). Check working hours for the week (prefilled from settings, editable for this export only, written to the About sheet). Then Download the Time workbook, or Copy for AI.
2. **Brain dump, with the LLM.** Dreda shows the next step in words, with a Copy prompt button: "Open your AI chat, attach the file, paste the prompt, then tell it everything on your mind for the week. Ask it to return the file." The prompt is the Instructions for AI text (section 7) with a short opening. Dreda does not store the brain dump.
3. **The LLM returns the file**, with tasks added and every task for the week given its Date, Start and End. Nothing to do in Dreda; the screen waits on step 4 and remembers which week was exported.
4. **Import.** Drop the returned file. It goes through Review, starting on the Week tab (section 4), then Apply (section 5). If the file's About sheet names a different week from the one exported, the review says so.

The flow remembers where the user left it, so they can export on Friday and import on Sunday.

### 6.2 Money

- **Review your month**, from Budget: exports the Money workbook for a month (**Default:** last full month and this month to date) or any range up to 24 months for analysis.
- **Plan next month**: the same export with the month after as Applies from. Basket item changes uploaded from it apply from that month.

### 6.3 Settings > Data

One Data page with two cards, Time and Money, each with Export, Import and Download template (an empty workbook with the Lists and Instructions sheets, and the time block columns on Tasks). Full backup and Full restore sit below as a separate block. The old entity template and workbook import are removed.

## 7. The Instructions for AI sheet

Write this into every Time workbook (and a Money version with its own sheet names and actions). Keep the wording; adjust only names that differ in the code. The values in angle brackets come from the About sheet.

```
This file comes from Dreda, a time and money planner. It is a Time file for week <2026-W50>,
<Monday 08/12/2026> to <Sunday 14/12/2026>, in time zone <Africa/Douala>.
The user will tell you what is on their mind for the week. Turn that into a plan in this file
and return it as an .xlsx file with the same sheets and the same column headers.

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
- Never create a project, folder, area or task that already exists under another spelling.
- Use only values from the Lists sheet.

Dates and times
- Dates as dd/mm/yyyy. Times as HH:mm, 24-hour, in <Africa/Douala>. Example: 09/12/2026, 14:30.
- Write dates and times as text, not as spreadsheet dates.
- Due is the deadline. Date, Start and End are when the task is done.

Time blocking (on the Tasks sheet)
- Give each task you plan a Date, a Start and an End. That is its time block.
  Leave Block time as Yes. A task with a Date but no times is planned for the day without a block.
- One block per task. Work that needs two sittings is two tasks (part 1, part 2).
- Blocks stay inside working hours: <Mon to Fri 08:00 to 18:00; Sat 09:00 to 13:00; Sun off>.
- Never overlap a Calendar event or another task's block. Use the Free time sheet to find gaps.
- No block shorter than <15> minutes, and none that crosses midnight.
- A block should be about as long as the task's Estimate. Set Estimate on new tasks.
- Leave room between blocks; do not fill every free minute.
- To move a task, change its Date, Start or End. To unblock it, write CLEAR in Start.

Planning the week
- Turn what the user tells you into tasks; leave out anything that is not a task.
- Use Last week and Hours to set realistic estimates.
- Set up to three Priorities for the week, link tasks to them, and block their tasks first.
- Overdue tasks: plan them, move their Due date, or ask the user.
- To change a repeating task for good, edit its Recurring row. To change this week's copy,
  edit its Tasks row.
- Before returning the file, check every task's block against these rules.
```

## 8. Phone

- Export: the same steps as stacked lists; Download hands the file to the share sheet. Copy prompt is the main button on step 2.
- Import: the file picker; the Week tab becomes the day view with a day strip; the other tabs use the list layout from the 24 November brief, with Changed rows showing "3 changes" (or "Moved to Wed 14:00") on the second line and the changes in the row's sheet.
- Dragging blocks in the review is web and tablet only; on phone a task's time is changed by opening it.

## 9. Where the code goes

- `src/shared/refs/`: ref generation, check character, normalising, registry reads and writes, with tests.
- `src/shared/exchange/schema/time.ts` and `money.ts`: one definition per sheet (columns, editable or read only, parser, writer, matching key). The export, the template, the importer and the Instructions sheet are all built from these, so they cannot drift.
- `src/shared/exchange/dateTime.ts`: the readers and `localInstant` from section 2.4, with tests.
- `src/shared/exchange/blockChecks.ts`: the section 3.4 checks, pure, taking the planned tasks, calendar events, existing blocked tasks and working hours.
- `src/shared/exchange/exportWorkbook.ts`, `readWorkbook.ts` (mode detection, matching, diff, conflicts) and `applyPlan.ts` (building on `importRunner.ts`).
- `src/widgets/ImportFlow/`: the Week review (`ImportWeekReview`, built on the Calendar week components), the review tabs and the changed-cell display.
- `src/screens/PlanWeek/` for the guided flow; the Settings Data page rebuilt on the two cards.
- Retire `useLogic.ts`, `dataEntities.ts`, `dataWorkbook.ts` and `src/screens/DownloadTemplate` once the Money import covers them. Keep Full restore.

## 10. Tests

1. Refs: format, check character, normalising (lower case, O and 0, missing hyphen), a mistyped ref is rejected, a deleted ref is never reused.
2. Export then import the same Time file with no edits: zero writes, every row Unchanged.
3. Rename one project and move one task to another project in the file: two updates; the task's `areaId` and `bucketId` follow its new project.
4. A new task naming an existing project by name but no ID: no new project is created. A new Projects row with an existing name: Duplicate, Use existing by default.
5. A row with an unknown or deleted ID: Needs a look, nothing created.
6. A blank cell on an existing row changes nothing and leaves its block alone; `CLEAR` in Start removes the block.
7. A task dragged on the Calendar after export and moved in the file: Conflict, unticked.
8. A Money file opened in the Time import, and a file with both kinds of sheet: refused, no writes.
9. Dates and times: `09/12/2026` with `14:30`, an Excel serial with a time fraction, `9 Dec 2026` with `2:30 pm`, and `09/12/2026 14:30` in one cell all give 9 December at 14:30 Douala time; a block at 00:15 Douala time stays on its own date; End before Start and a block across midnight are rejected.
10. A new task with Date, Start and End: written with the same block fields, Google Calendar entry and Today timeline position as a task blocked through the task form. Start with Estimate and no End gives End at Start plus Estimate.
11. Clashes: a task over a calendar event and two overlapping tasks in the file are Time clash and unticked; moving an existing task out of the way in the same file clears a clash it was causing; a block on a day off is Outside hours and ticked.
12. A Recurring row edit changes copies after the exported week only; editing this week's copy on the Tasks sheet changes that copy only.
13. A basket item amount change with Applies from next month: this month keeps its figure.
14. Undo after an import that created 10 tasks and moved 10 blocks: the 10 are deleted and the 10 blocks are back where they were; a task edited after the import is left and reported.
15. The analysis sheets' totals equal the figures shown in Insights and Budget for October and November.

Then by hand: run Plan your week for next week, export, give the file to an LLM with the prompt and a brain dump of ten things, upload what comes back, and check that no project, folder, area or task was duplicated, that every task landed on the right day and time with no clash, that the Calendar and Google Calendar show the same blocks, and that Undo returns the week to how it was.

## Report back

The answers to section 0; files changed and created; new fields, collections and paths; the mapping of Date, Start, End and Block time to stored fields; the backfill dry run; how recurring copies for the week were made; anything left undone.

## Defaults for the owner to confirm

1. Areas, folders and projects can be created and edited as rows on their own sheets, which reverses the 24 November rule; tasks still need all three.
2. A blank cell on an existing record means no change; `CLEAR` empties a field (in Start, it removes the block).
3. A new row with a name that already exists in the same parent uses the existing record unless the user picks Create new.
4. Conflict rows (changed in Dreda after export) start unticked.
5. Removing a row from the file never deletes anything; only Action `Delete` does.
6. One block per task, on the task row; work needing two sittings is two tasks.
7. Block time is Yes whenever Start is filled.
8. Blocks never cross midnight, the shortest is 15 minutes, and times are kept to the minute with no snapping.
9. Tasks that clash with a calendar event or another blocked task start unticked; blocks outside working hours start ticked with a note.
10. Working hours come from settings and can be changed for one export; they travel on the About sheet.
11. Dreda does not store the brain dump; it happens in the LLM conversation.
12. Basket item plan changes from an upload apply from the month after the export range.
13. Up to three week priorities.
14. Plan your week exports next week by default and is suggested on Today from Friday to Sunday.
15. Weeks run Monday to Sunday.
16. Money export for review covers last month and this month to date by default, up to 24 months.
17. Wallet balances are never changed by import.
18. The Settings > Data entity import and template are removed; Full restore stays.
