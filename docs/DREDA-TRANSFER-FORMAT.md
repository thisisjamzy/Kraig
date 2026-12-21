# dreda-transfer, version 1

The file Dreda writes with **Settings > Export data > Move to Dredda**, and Dredda reads to take over a household's money data. It holds every money record the signed-in user has, all time, whole, each with its Firestore document ID, so Dredda can rebuild every link between records without remapping.

This document is the contract between the two apps. The writer is `app/src/shared/exchange/transfer/` in Dreda (Kraig). The golden package in `test/fixtures/dreda-transfer-v1/` is built from `source.json` and checked byte for byte by `test/dreddaTransfer.test.ts`. Dredda's import is tested against that same package.

## The file

- One zip file named `dreda-transfer-YYYY-MM-DD.zip`. The date is the export day in the export's time zone.
- Every entry is **stored**: no compression, general purpose flag `0x0800` (UTF-8 names), CRC-32 as usual. The writer is Dredda's own `zip` and `crc32` (`src/entities/Money/model/exportData.ts`), copied as they are. Entry times are the export time, read in the writer's local time, as Dredda does.
- Entry order: `manifest.json` first, then the CSVs in the collection order below.

## manifest.json

UTF-8 JSON, indented by two spaces, ending in a line feed.

| Field | Meaning |
| --- | --- |
| `format` | Always `"dreda-transfer"`. |
| `version` | Always `1`. |
| `exportId` | A UUID made for this export. |
| `exportedAt` | ISO 8601 UTC time with milliseconds. |
| `appVersion` | Dreda's version (`app/package.json`), plus `+<commit>` when the build knows its commit. |
| `timeZone` | `settings/app.timezone`. If that is missing, the browser's own time zone is used, and `UTC` if there is none. |
| `currency` | `{ "default": settings/app.defaultCurrency, "display": settings/app.displayCurrency }`, each `null` when missing. |
| `files` | One entry per CSV, in zip order: `{ "path", "collection", "count", "sha256" }`. `count` is the number of data rows. `sha256` is the lowercase hex SHA-256 of the file's bytes. |
| `controls` | Figures that prove nothing was lost (below). |
| `warnings` | Problems found in the data (below). Nothing is changed or dropped because of a warning. |

## The collections

All paths are under `users/{uid}`. The CSV name is the collection path with `__` between levels.

| File | Collection | What goes in |
| --- | --- | --- |
| `settings.csv` | `settings` | Only `settings/app`, `settings/finance`, `settings/moves` and `settings/notifications`, one row for each one that exists. |
| `accounts.csv` | `accounts` | Every wallet: archived ones, and the Unaccounted wallet (id `unjustified`). |
| `categories.csv` | `categories` | Every category, archived ones too. |
| `incomeLines.csv` | `incomeLines` | Every income line. |
| `savingsGoals.csv` | `savingsGoals` | Every savings goal. |
| `goals.csv` | `goals` | Every basket: archived and managed ones too (the Debt plans basket). |
| `goals__lineItems.csv` | `goals/{id}/lineItems` | Every basket item: retired ones, plan changes and funding included. |
| `debts.csv` | `debts` | Every debt: planned, paid off, closed and archived. |
| `debts__repayments.csv` | `debts/{id}/repayments` | Every repayment. |
| `debts__activity.csv` | `debts/{id}/activity` | Every activity entry, undone ones too. |
| `transactions.csv` | `transactions` | Every transaction: excluded and backfilled ones too. |
| `transfers.csv` | `transfers` | Every transfer. |
| `allocations.csv` | `allocations` | |
| `overspendJustifications.csv` | `overspendJustifications` | |
| `transactionTemplates.csv` | `transactionTemplates` | |
| `plannedPayments.csv` | `plannedPayments` | |
| `budgetMonths.csv` | `budgetMonths` | |
| `paymentQueue.csv` | `paymentQueue` | |
| `moveResolutions.csv` | `moveResolutions` | |
| `exchangeRates.csv` | `exchangeRates` | The document ID is the currency code. |
| `reconciliations.csv` | `reconciliations` | |
| `auditReports.csv` | `auditReports` | |
| `migrations.csv` | `migrations` | The money data migrations that ran, with their reports, so they are not run again. |
| `budgetRules.csv` | `budgetRules` | Legacy. Only when the collection has documents. |
| `budgetPlans.csv` | `budgetPlans` | Legacy per-month budget figures. Only when the collection has documents. |
| `refs.csv` | `refs` | Only refs of a money kind: wallet, category, basket, basketItem, transaction, debt. |

Every other file is always present: an empty collection is a file with only the header row. `stats`, `statsMonthly` and `statsBudgetProgress` are not files. They go whole into `controls.stats`.

Not in the file: areas, sections (`buckets`), projects, tasks, calendar events, week priorities, notifications, `exports`, the other settings documents (`insights`, `taskTypes`, `calendarSync`, `planSnapshot`), `private` and the user document itself.

## The CSVs

- UTF-8 with a byte order mark (`EF BB BF`).
- Every line ends with CRLF, the last one too.
- Every cell is quoted. A quote inside a cell is doubled. Commas and line feeds inside a cell stay as they are.
- Columns, in this order:

| Column | Holds |
| --- | --- |
| `Path` | The document path under `users/{uid}`, e.g. `goals/abc/lineItems/xyz`. |
| `ID` | The document ID. |
| `Parent ID` | The parent document's ID for a subcollection. Blank at the top level. |
| `Ref` | The record's `ref` field, blank when there is none. |
| `Name` | For people: the first text in `name`, `description`, `title`, `lender` or `householdName`. |
| `Date` | For people: `yyyy-mm-dd` in the export's time zone, from the first Timestamp in `date`, `occurredAt`, `startDate`, `performedAt`, `expectedDate`, `at` or `createdAt`. |
| `Amount` | For people: the first number in `amount`, `principalAmount`, `currentBalance` or `expectedAmount`. |
| `Wallet` | For people: the name of the wallet in `accountId`, or `<from> to <to>` for a transfer. |
| `Record` | The whole document as JSON (below). |

`Name`, `Date`, `Amount` and `Wallet` are copies for reading in a spreadsheet. **The import never reads them.** `Record` is the only source of truth.

- Rows are sorted by `Path` in plain code point order (not locale order), so the same data always gives the same bytes.

## Record: the encoding

`Record` is the document written as compact JSON by one encoder (`encode.ts`):

- A Firestore `Timestamp` becomes `{"$ts": "<ISO 8601 UTC with milliseconds>"}`, e.g. `{"$ts":"2026-11-03T08:00:00.000Z"}`.
- When the Timestamp has digits below the millisecond, `"$ns"` is added with the full nanoseconds (0 to 999999999): `{"$ts":"2026-06-01T08:00:00.123Z","$ns":123456789}`. A reader takes the seconds from `$ts` and the nanoseconds from `$ns` when it is there. Without `$ns`, it takes the milliseconds of `$ts` times 1,000,000. This keeps server timestamps exact: Firestore stores microseconds, and milliseconds alone would round them away.
- A `DocumentReference` becomes `{"$ref": "<path>"}`.
- `null` stays `null`. A field that is missing stays missing. Keys keep the order the document had.
- Any other value that is not plain JSON makes the export fail rather than lose it: a Date, bytes, a GeoPoint, a class instance, `NaN` or an infinity, an empty slot in a list, or a map that already has a `$ts` or `$ref` key.

To decode: a map whose keys are exactly `$ts` (with `$ns` or without it) is a Timestamp, and a map whose only key is `$ref` is a reference. Everything else is as written. `decodeValue` and `decodeRecord` in `encode.ts` do this, given the functions that make Timestamps and references.

## controls

Each map is keyed by document ID, with the IDs sorted in code point order.

- `wallets`: per account, `{ startingBalance, currentBalance, transactions, transfers }`. The counts are every transaction with that `accountId`, and every transfer from or to it. Excluded records are counted too.
- `debts`: per debt, `{ principalAmount, currentBalance, totalRepaid, repayments }`. `repayments` is the number of repayment documents.
- `months`: per `yyyy-mm`, taken from each record's `date` in the export's time zone. Each month has `{ income, expense, savings, transfers, excluded }`, and each of those is `{ count, total }`. `total` is the sum of `amount` as stored, in each record's own currency, rounded to 2 places. Excluded transactions are counted only in `excluded`. A transaction of any other type goes under `other.<type>`. A record with no date goes under the month `"no date"`.
- `baskets`: per basket, `{ lineItems }`.
- `stats`: `{ stats, statsMonthly, statsBudgetProgress }`. Each is a map of document ID to the stored document, encoded like a `Record`.

## warnings

Each warning is `{ kind, path, field, detail }`. They are sorted by kind, then path, then field. They report problems; nothing is changed or dropped because of them.

| kind | When |
| --- | --- |
| `balance_mismatch` | A wallet's stored `currentBalance` differs from what the ledger gives. This is Dreda's balance audit (`shared/firestore/balanceAudit.ts`, the same one Settings runs). |
| `missing_link` | A link points at a record that is not in the file. The links checked are: `accountId`, `fromAccountId` and `toAccountId`; `bucketItem` (basket and item, and the item being in that basket); `linkedDebtId`; `fundingLineId` (an income line item, an `incomeLines` record, or `debt:<id>`); `incomeLineId`; `pairedTransferId`; a repayment's `transactionId`; a debt's `borrowingTransactionId`; a basket item's `goalId` (which must also match its parent), and its `funding` entries. |
| `repaid_mismatch` | A debt's `totalRepaid` differs from the sum of its repayments' `amount`. |
| `no_ref` | A wallet, category, basket, basket item, transaction, transfer or debt has no `ref`. The Unaccounted wallet is left out: its ref is reserved and never stored. |

## Proving nothing was lost

A reader should check that:

1. `format` is `dreda-transfer` and `version` is `1`.
2. Every file listed in `files` is in the zip, its SHA-256 matches, and its data rows number `count`.
3. Decoding every `Record` gives a document. After writing, its own counts and sums match `controls`.

## Changing the format

Any change to the bytes, however small, is a new version. Write it here first, then rebuild the golden package with `UPDATE_GOLDEN=1 npx tsx --tsconfig app/tsconfig.json --test test/dreddaTransfer.test.ts` and give it to Dredda.
