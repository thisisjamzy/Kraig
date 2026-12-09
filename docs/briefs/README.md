# Claude Code briefs for Dreda

Briefs written in the Dreda Redesign project for Claude Code to build from. Each one is self-contained: open the repo at `Kraig/app` and paste the part below the line in the brief.

The master copies live in the claude.ai Project "Dreda Redesign" under `claude/`. The copies here are kept in step with them; if the two differ, the project copy is the newer one.

| Date | Brief | What it covers | Status |
| --- | --- | --- | --- |
| 14 Nov 2026 | [dreda-codebase-fix-prompt.md](dreda-codebase-fix-prompt.md) | Pull the redesigned screens into the app: Edit transaction panel, Wallet detail, item side peek, calendar event, calendar colour, Plan and forecast | Not started |
| 23 Nov 2026 | [dreda-feature-updates-nov-23.md](dreda-feature-updates-nov-23.md) | Phone UI fixes, wallets (colour, locked starting balance, fees), month on month accountability, templates, baskets and payments, debts, task import rewrite | Merged to main 23 Nov 2026 (`feat/nov-23-updates`); not yet checked signed in |
| 23 Nov 2026 | [dreda-transaction-time.md](dreda-transaction-time.md) | A time on every transaction: time picker matching the date picker, save time used when none is set, recorded time for existing transactions | Merged to main 23 Nov 2026 (`feat/transaction-time`); not yet checked signed in |
| 24 Nov 2026 | [dreda-dashboard-insights-nov-24.md](dreda-dashboard-insights-nov-24.md) | Money dashboard relayout (headline strip, diverging cash flow, budget, spending, accountability, commitments, wallets; phone layout), project actions into one menu on phone, one Insights page with debt over time and equal-height rows | Built 24 Nov 2026 (`ef5716c`); corrections in the next brief |
| 24 Nov 2026 | [dreda-dashboard-fixes-nov-24.md](dreda-dashboard-fixes-nov-24.md) | Dashboard corrections: purple balance card back on phone, no Safe to spend, Unaccounted for replaces Transfers, shorter change lines, level hairlines, two-line figures on tablet, cash flow expense bars, stronger colours, pinned scale on phone | Merged to main 24 Nov 2026 (`feat/dashboard-fixes`); not yet checked signed in |
| 24 Nov 2026 | [dreda-import-flow-nov-24.md](dreda-import-flow-nov-24.md) | The task import flow (tasks only; areas, folders and projects created from the tasks that name them): tasks in a table with checkboxes, every task and database write counted before Start, rows tick and fade in chunks of 20, real progress bar, stop, keep or remove, resume after a crash. Replaces the project's earlier import progress brief | Merged to main 24 Nov 2026 (`feat/dashboard-fixes`); rules change not deployed; not yet checked signed in |
| 9 Dec 2026 | [dreda-debts-build-dec-09.md](dreda-debts-build-dec-09.md) | Debts rebuild on phone, web and tablet: interest data and maths, shared components (DebtRing, item selector, data table, dialog and sheet), phone list, detail, forms, repayments, planned debts, receipt-style PDFs, then web and tablet list and detail pages. Flow: [dreda-debts-flow-dec-09.md](dreda-debts-flow-dec-09.md). Screens: `docs/screens/debts/` | Phases 1 to 3 built 9 Dec 2026 (`feat/debts-phase1-interest`); rules deployed |

Read first, for context: `claude/dreda-project-handover.md` and `claude/dreda-system-map.md` in the project.

House rules for every brief: UK English, no em dashes anywhere, semantic tokens only.
