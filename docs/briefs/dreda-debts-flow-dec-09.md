# Debts: the full flow (phone, web, tablet)

Date: 8 December 2026, updated 9 December 2026. Build brief: `docs/briefs/dreda-debts-build-dec-09.md`. Screens: `docs/screens/debts/` (start with its README).

How to read this file: the sections "Review changes, 8 December (evening)" and "Web and tablet, 9 December (rebuilt)" near the end replace anything earlier in the file that disagrees with them. Where this file and the build brief disagree, the brief wins.

Original date: 8 December 2026. Design file: `Documents/Design/Figcraft/Dreda/Dreda v2.0.figcraft`, Money page, section "Debts".

## The idea

Each screen answers one question. Everything else is one tap away.

| Screen | The one question it answers |
|---|---|
| Debts | How much do I owe, and am I getting there? |
| Debt detail | Where does this one debt stand, and what happens next? |
| Plan and schedule | When will it be paid off, and what is coming up? |
| Record a repayment | What did I just pay? |
| Planned debt | What is this money for, and did it come? |

Rules that apply everywhere:

1. Progress is shown as rings only: one per debt row, one large ring on the detail page, one on the summary. No progress bars anywhere else.
2. No card and list toggle on phone. One list.
3. No status tags on rows. Overdue shows as an amber ring on the row; the text under the name stays grey. Red is only for destructive actions.
4. Dates of contract, lender details, notes, wallet and reference sit in a collapsed "Details" section at the bottom of the detail page.
5. Every amount uses the Amount text styles (IBM Plex Mono). Debt colour is `color/money/debt`.
6. Forms use the stacked style, label above the control, one topic per step on phone.
7. UK English, no em dashes.

## Data: what is new

Everything in this flow already exists in the app (`FirestoreDebt`, repayments, payment plan, scheduled repayments, planned debt, settle, wallet effect, activity and undo) except interest. Add to `FirestoreDebt`:

```
interest: {
  rate: number                                        // e.g. 12 for 12 %
  ratePeriod: 'year' | 'month' | 'week' | 'day'       // 12 % a year, 2 % a month
  method: 'simple' | 'compound'
  compounding: 'daily' | 'weekly' | 'monthly' | 'yearly' | null   // only when compound
  startDate: Timestamp                                // default: startDate of the debt
} | null                                              // null: no interest
interestAccrued: number      // denormalised, recalculated with every repayment write
interestPaid: number         // denormalised
principalRepaid: number      // denormalised
```

Rules:

1. Balance owed = principal + interest accrued to today, minus everything repaid.
2. A repayment pays interest due first, then principal. Each repayment stores its split (`toInterest`, `toPrincipal`).
3. Simple: interest = principal outstanding x rate per period x periods elapsed. Compound: balance grows at rate per compounding period, rate converted from its stated period.
4. The schedule and the "Paid off by" date are worked out from the plan and the interest, in `src/viewmodels/debtSchedule.ts`.
5. A debt with `interest: null` behaves exactly as today.
6. Money owed to you can have interest too, with the same fields.

## Entry points

| From | Goes to |
|---|---|
| Money navigation, Debts | D1 Debts |
| Home, debt summary card | D1 Debts |
| Payments or Ready to pay, a debt repayment row | D5 Record a repayment, prefilled |
| Insights, Debt over time chart | D1 Debts |
| A Debt financing income transaction | D3 Debt detail of its debt |
| Budget, a basket funded by a planned debt | D9 Planned debt |

## Screen by screen

### D1 Debts (list)

Top bar: title "Debts", button "+" (opens D2).

Summary card:
- Ring: share of everything you owe that is paid, centre text "38%".
- "You owe" and the remaining total, large.
- "Paid 480,000 of 1,265,000" under it.
- One line: "Next: 75,000 to Afriland on 28 Dec". Tap: D16 Upcoming repayments.
- One line: "Owed to you: 75,000 from 2 people". Tap: scrolls to Owed to you.

Sections, in this order:
1. **You owe** (count). Debt rows.
2. **Owed to you** (count). Debt rows, ring shows share received.
3. **Planned** (count). Row: name, expected amount, "Expected 10 Jan", no ring, a dashed outline circle instead.
4. Collapsed rows at the bottom: "Paid off (2)", "Forgiven or cancelled (1)", "Did not happen (1)". Tap: expands in place.

Debt row: ring (36 px), name, second line "Afriland · next 75,000 on 28 Dec" (or "No plan yet"), right side remaining amount and "left". Overdue: second line in red "75,000 overdue since 1 Dec". Tap: D3 (or D9 for planned, D3 paid off state for paid off).

States: D1 loaded, D1-empty (no debts: short line "Nothing owed either way.", buttons "Record a debt" and "Plan a debt"), D1-overdue row shown in loaded.

### D2 Add menu (sheet)

Three rows, each with one line under it:
- "I owe money": money you borrowed or a bill you are paying off. D4 with direction I owe.
- "Someone owes me": money you lent. D4 with direction Owed to me.
- "Plan a debt": a loan you expect but have not received. D4P.
Cancel closes.

### D3 Debt detail (you owe, active)

Top bar: back (D1), debt name, menu "..." (opens D3M).

Hero: large ring (160 px) with "36% paid" in the centre. Under it "640,000 left", and "of 1,000,000 borrowed + 45,000 interest so far".

Primary button "Record a repayment" (D5). Ghost button "Plan" (D6).

Three facts in one row of tiles:
- Interest: "12% a year", second line "Compound, monthly". No interest: "None". Tap: D4 edit at the interest step.
- Next payment: "75,000", "28 Dec". Tap: D7.
- Paid off by: "Aug 2027", "at this plan". No plan: "No plan". Tap: D6.

Where your money went (one line, two figures): "Repaid 405,000: 360,000 off the loan, 45,000 interest."

Coming up: next 3 repayments as rows (date, amount, small split "39,000 loan, 36,000 interest" only when interest exists). Link "Full schedule" (D7). Tap a row: D7R.

Recent repayments: last 3 (date, amount, wallet). Link "All repayments" (D8). Tap a row: D8R.

Details (collapsed by default, D3-details shows it open): Lender, Money landed in (wallet, or "Record only"), Taken on, Interest starts, Priority, Notes, Reference. A "Change" link beside "Money landed in" opens D15.

States:
- D3-overdue: a callout above the hero: "75,000 was due on 28 Nov." with "Record it" (D5 prefilled) and "Move the date" (D7R).
- D3-noplan: Next payment tile "Not planned", Paid off by "No plan", Coming up replaced by "No plan yet. Set one up to see when this is paid off." button "Set a plan" (D6).
- D3-paid: ring full in green, "Paid off on 3 Dec 2026", total paid and interest paid, buttons "Archive" and "See all repayments". No Record button.
- D3-settled: ring stops at the paid share, grey remainder, "Cancelled by Afriland on 5 Dec: 120,000 written off. No wallet money moved." button "Reopen".

### D3O Debt detail (owed to you)

Same layout. Words change: "Owed to you", ring "40% received", "45,000 still to come", button "Record money received" (D5 in received mode). Menu gives "Forgive the rest" instead of "Cancelled by lender".

### D3M Debt menu (sheet)

- Edit debt: D4E.
- Change how this debt affects your wallets: D15.
- Cancelled by the lender (you owe) or Forgive the rest (owed to you): D13.
- Archive: D14.
Cancel.

### D4 New debt (steps, phone)

Stepper at the top, 4 steps, Back and Continue at the bottom. Close (x) asks "Discard this debt?" when anything is filled in.

1. **The basics**: Who it is with (name or organisation), What it is for (debt name, placeholder "Bank loan, Afriland"), Amount borrowed, Currency (default XAF), Date taken.
2. **The money**: "Did this money land in one of your wallets?" Two large choices: "Yes, it came into a wallet" (then a wallet picker; this records the Debt financing income on that date) or "No, record it only" (a mortgage, a car loan, a bill). One line explains each.
3. **Interest**: toggle "This debt has interest". When on: Rate (%), per (year, month, week, day), How it is worked out (Simple, Compound), Compounds (daily, weekly, monthly, yearly; only for Compound), Interest starts (date, default the date taken). Live line under the fields: "About 45,000 interest in the first year if nothing is repaid."
4. **Paying it back** (optional): "Set up a repeating payment" or "Not now". When set: Amount, How often (weekly, every 2 weeks, monthly, yearly), First payment, Paid from (a wallet, any income, an income line, savings). Live line: "Paid off by Aug 2027. Total interest about 82,000."

Continue on step 4 saves. Lands on D3 with a toast "Debt saved". Errors show under the field in red; Continue stays enabled and scrolls to the first error.

D4E Edit debt: the same fields on one scrolling page with section headings, Save at the bottom. Changing amount or interest shows "This recalculates the balance and the schedule." above Save. Save lands on D3 with toast "Changes saved" and Undo.

### D4P Plan a debt (steps)

1. The basics: who, name, expected amount, expected date, the wallet it should arrive in.
2. How sure are you: Confirmed, Likely, Uncertain (one line each on what it means for the forecast).
3. Interest: same as D4 step 3.
4. What will this money pay for: a list of existing basket items grouped by basket, each with a tick, due date and amount, and a running "Selected X of Y" line. "Decide later" skips it. A planned debt never creates a basket.
Save lands on D9 with toast "Planned debt saved".

### D5 Record a repayment (full sheet)

- Amount, prefilled with the next due amount. Chips under it: "Next due 75,000", "Everything left 640,000".
- Date, default today.
- Paid from: wallet, prefilled with the debt's wallet. Record-only debts add the choice "Not from a wallet, just record it".
- With interest, a live line: "36,000 goes to interest, 39,000 off the loan."
- Note (optional).
- Button "Record repayment".
Saves, closes to D3 with the ring updated and a toast "75,000 recorded" with Undo. Paying the full balance goes to D3-paid with toast "Paid off".
Received mode (owed to you): title "Record money received", "Received into" wallet.

### D6 Payment plan

- Toggle "Repeating payment".
- Amount, How often, Next payment date, Paid from.
- Reminder: "Remind me" or "Record it for me on the day" (the existing automation modes).
- "Only change the next payment" link opens D6N: amount and date for the next one only; the plan resumes after.
- Projection card: "Paid off by Aug 2027. 9 payments left. Interest still to pay about 32,000."
- Save: back to D3, toast "Plan saved".
- Turning the plan off asks "Stop the repeating payment? Scheduled one-off repayments stay."

### D7 Full schedule

Rows grouped by month: date, amount, split (when interest), "balance after". One-off repayments carry a small "One-off" label. The last row reads "Paid off" with the final date.
Button at the bottom "Add a one-off repayment" (D7A).
Tap a row: D7R.

D7A One-off repayment (sheet): Date, Amount ("A set amount" or "Everything left on that date"), Paid from, Note, Save.

D7R Upcoming repayment (sheet): date, amount, what it pays. Actions: "Record it now" (D5 prefilled), "Change only this one" (D6N), "Skip this one", for a one-off "Delete". Each closes with a toast and Undo.

### D8 All repayments

Rows: date, amount, wallet, split. A line at the top: "Repaid 405,000 in 6 payments". Tap: D8R.

D8R Repayment (sheet): amount, date, wallet, split, note, "Open the transaction" (Transaction details, for wallet repayments), "Delete repayment" (confirm modal: "The balance goes back up by 75,000 and the wallet transaction is removed.").

### D9 Planned debt

Top bar: back, name, menu (Edit, Delete plan).
Hero: dashed ring, "Planned" chip, expected amount large, "Expected 10 Jan into Bank", confidence "Likely".
What this money is for: compact rows, basket name left, amount right, no explanation text. One total line: "450,000 of 500,000 assigned". Link "Add items" opens D9A, an item picker over existing basket items.
Planned repayments: compact rows if any.
Three buttons: "It came in" (D10), "It came in partly" (D11), "It did not happen" (D12). Link "Change the date" (D9D).

D9D Change the date (sheet): new date, toggle "Move what it pays for to the new month too" (on), Save.

### D10 It came in (sheet)

Amount (prefilled expected), Date, Wallet. Line: "This records 500,000 as Debt financing income into Bank." Button "Confirm". Debt becomes active; lands on D3 with toast "Loan from SGC is now active".

### D11 It came in partly (two steps)

1. Amount received, date, wallet.
2. "What does it cover?": funded items in priority order with ticks and a running total ("Covered 300,000 of 300,000"). For the rest, one choice: "Move to next month", "Pay from another income line", "Drop for this month". Confirm. Nothing changes until Confirm.

### D12 It did not happen (two steps)

1. Confirm: "Mark Loan from SGC as did not happen? It moves to Did not happen and stops counting in your forecast."
2. Items that depended on it, each marked "Unfunded", with one choice per item or "Same for all": move to another income line, move to next month, drop for this month. Done lands on D1 with the debt under "Did not happen".

### D13 Cancelled by the lender, or Forgive the rest (sheet)

Shows the amount that will be written off, date, note. Line: "No money moves in any wallet." Confirm lands on D3-settled. Reopen on D3-settled reverses it with a confirm.

### D14 Archive (modal)

"Archive Bank loan? It leaves your lists but its history stays in Insights." Archive or Cancel. Lands on D1 with toast and Undo.

### D15 Wallet effect (sheet)

Two choices with what each does: "Came into a wallet" (repayments take money out of a wallet) or "Record only" (repayments only log progress). A preview of what changes ("The 1,000,000 loan received stops counting in your income for October."). Confirm. Undo is offered in the toast.

### D16 Upcoming repayments (all debts)

From the summary line on D1. Rows grouped by month across every debt: debt name, date, amount. Month total in the group header. Tap: D7R for that debt.

## Feedback everywhere

- Toasts at the bottom for every save, with Undo where the action can be undone.
- Saving shows the button in its loading state; a failed save keeps the form and shows "Could not save. Check your connection and try again." in a callout.
- Lists that fail to load show State/Error with "Try again".

## Screens in the design file

Frame names in the Debts section follow `Debts / Phone / <screen>`:

D1 Debts, D1 Debts empty, D2 Add menu, D3 Detail, D3 Detail details open, D3 Detail overdue, D3 Detail no plan, D3 Detail paid off, D3 Detail settled, D3O Detail owed to you, D3M Menu, D4 New debt 1 to 4, D4 Discard, D4E Edit, D4P Plan a debt 1 to 4, D5 Record repayment, D5 Received, D6 Plan, D6N Next payment only, D7 Schedule, D7A One-off, D7R Upcoming repayment, D8 All repayments, D8R Repayment, D8 Delete confirm, D9 Planned, D9A Add a use, D9D Change date, D10 Came in, D11 Partly 1 and 2, D12 Did not happen 1 and 2, D13 Settle, D14 Archive, D15 Wallet effect, D16 Upcoming.

Web and tablet follow once the phone flow is approved.

## Review changes, 8 December (evening)

These replace anything above that disagrees.

1. **No bottom navigation on Debts.** Debts opens from the quick actions menu, so every Debts screen has a back button (top left) instead of the tab bar.
2. **D1 layout:** summary card, then the closed rows (Paid off, Forgiven or cancelled, Did not happen), then three tabs: You owe, Owed to you, Planned (each with its count). Under the tabs: "Showing 3 of 3, next payment first" and **See all**. The list under a tab shows up to 5 rows; See all opens **D1L**, the full list for that tab, with sort. Screens: D1 (You owe tab), D1 Owed to you tab, D1 Planned tab, D1L.
3. **Lists run edge to edge.** List blocks span the full screen width with a top and bottom border and 20 px padding inside. Summary cards, tiles and section headers stay inset at 16 px.
4. **Less red.** Overdue and late items use amber (`color/label/amber/fg`, `status/warning-subtle`). Red is kept for destructive actions only (delete a repayment, discard a form).
5. **Tiles on one row are always the same height** (they stretch to the tallest), and tile text is kept to one line each ("Compound", not "Monthly, compound").
6. **Record a repayment:** you just enter what you paid. Interest is worked out for you, and the line under the fields explains how much of the payment covered interest and how much came off the loan.
7. **D7R Upcoming repayment** now shows Paid from (Change), In your budget (the managed "Debt repayments" basket for that month, Open), Reminder, and the actions Record it now, Edit this repayment (amount, date, paid from), Skip this one.
8. **D7 Full schedule** opens with a **Balance over time** chart: solid line for what has happened, dashed for the plan, a dot for today, and a pill saying Shrinking (green) or Growing (amber, when interest is adding more than the payments take off).
9. **D9 Planned debt: "When it comes in, it pays for".** An edge-to-edge block: assigned against expected with one split bar coloured by basket, then each basket (colour dot, name, total) with its items indented (name, due date, amount), then a "Not assigned yet" row. The Planned tab row on D1 says "pays for 2 baskets".
10. **Export as PDF.** D3M has Export as PDF (debt statement: key figures, schedule with interest and loan split, repayments so far). The planned debt has its own menu, **D9M** (Edit plan, Export as PDF, Delete plan); its PDF shows what the money pays for and the planned repayments. Layouts: P1 and P2 in the PDF row of the design file, A4.

11. **A planned debt links to basket items, never whole baskets, and never creates a basket.** A debt is a source of income tied to payments that already exist. D4P step 4 and D9A are item pickers (grouped by basket, ticks, running total, items larger than what is free are dimmed). "Create a basket for it" and "Tie existing baskets" are removed.
12. Every Debts screen has a back button; forms and sheets close with the close button or Cancel.
13. **D1 list header:** one row. "Your debts" on the left, compact tabs on the right reading Owe, Owed, Planned (no counts). The selected tab is a tinted pill. No meta line under it. "See all" is the last row inside the list.
14. **The closed rows card** (Paid off, Forgiven or cancelled, Did not happen) is an inset card with rounded corners. Only the debt list itself runs edge to edge.
15. **Overdue on a list row** shows only as an amber ring for that debt; the line under the name stays grey ("20,000 due since 1 Dec"). No red or amber text on lists, so a list with several overdue debts still reads calmly.


## Web and tablet, 9 December (rebuilt)

The phone flow is the source of truth. Web follows it page by page: a list page, then a detail page, with forms opening over the page. Nothing is selected when you arrive.

Pages
- W1 Debts home (replaces D1). Money sidebar with Debts active. Header: title, one-line description, Plan a debt (secondary), Add a debt (primary).
  - Top row: three summary cards. You owe (ring, 785,000, paid 480,000 of 1,265,000), Owed to you (ring, 75,000), Planned (dashed ring with the expected date, 500,000).
  - Left: the heading "Your debts" and the tabs (You owe, Owed to you, Planned, as a grey pill with the selected tab in white) sit on the page background, not inside a card. Only the table is a card. The same applies to the Coming up heading on the right. A table with columns Debt (ring, name, and under it the lender and the date the debt was taken, for example "Afriland · taken 28 May 2026"), Interest, Next payment, Left to pay. Planned rows show the date they were planned instead. Overdue shows in amber, never red. A debt with no plan shows Set a plan.
  - At the bottom of the card: Closed debts with a one-line count and View. This replaces the closed chips that were at the top.
  - Right (340 wide): Coming up for the next 30 days across all debts, with date tiles and a total, then a note on the Debt repayments basket.
  - Planned tab (W1 Planned): columns Debt, How sure, Expected, Amount, and a line that planned debts only count once they come in.
- W1C Closed debts. Back to Debts. Tabs All, Paid off, Forgiven or cancelled, Did not happen. Columns Debt, How it closed, Closed on, Amount.
- W2 Debt detail (replaces D3, D7 and D8). Back link "Debts / You owe", the debt name, lender line, Export PDF and the menu (Edit, Archive, Cancelled by lender, Delete). Tabs: Overview, Schedule, Repayments.
  - Overview: hero card (ring, amount left, Record a repayment, Payment plan) beside four equal tiles (Interest, Next payment, Paid off by, Repaid), the where-it-went note and the balance chart. Below: Coming up and Recent repayments.
  - Schedule (D7, D6): a table of every upcoming payment with columns Due, To interest, Off the loan, Left after, Payment; the next payment is highlighted and the last row totals what is still to pay. Right: The plan card (pay, on, from, paid off, interest still to pay) with Change the plan and Add a one-off repayment. Clicking a row opens the upcoming repayment sheet (D7R).
  - Repayments (D8): a table of past repayments with Paid on, To interest, Off the loan, Amount and a total row. Right: where the money went, with Record a repayment. Clicking a row opens the repayment sheet (D8R).
- W3 Planned debt detail (replaces D9). Back link "Debts / Planned". Tabs Overview and Planned repayments.
  - Left (400 wide): dashed ring hero with It came in, Partly or did not happen, Change the date; under it the Planned repayments card.
  - Right: tiles Interest, Expected, How sure, To repay; a one-line note; then "When it comes in, it pays for" as a table. Header with Add items and a split bar (one colour per basket, grey for not assigned). Column heads Basket and item, Due, Amount. Each basket is a group row with its colour dot, name, share of the loan and total; its items sit under it, indented, with due date and amount on a fixed grid. Not assigned yet is its own row with "Assign ▾". A total row closes the table. Only basket items, never whole baskets.
  - The item selector (W3A). "Assign ▾" opens a popover anchored to that row, 400 wide, right edge lined up with the Amount column. It opens above the row when there is no room below. Contents, top to bottom: a title with the amount to assign ("Assign 50,000 to basket items"), one line saying only items due on or after the expected date are shown, a search box, then the items grouped by basket (small uppercase basket name, then one row per item with a checkbox, "name, due date" and the amount). Selected rows are tinted. An item bigger than what is left can be ticked and shows "50,000 would cover part of it". Items already paid for by this loan are shown greyed out and cannot be ticked. A green bar shows how many items are selected and how much of the amount they use ("50,000 of 50,000"). Footer: Cancel and "Assign 2 items". Esc or a click outside closes it without saving. "Add items" in the card header opens the same selector, anchored to the button. On phone the same list is the D9A sheet and step 4 of D4P, so all three behave the same.

Over the page
- W4 New debt and Plan a debt: a 600 wide dialog with steps across the top (The basics, The money, Interest, Paying it back). Plan a debt uses the same dialog; its last step picks basket items.
- W5 Record a repayment: a 460 wide side sheet from the right, debt pinned at the top, quick amounts (next due, everything left), the interest split, Record repayment at the bottom. The other quick actions use the same sheet: payment plan, one-off, upcoming repayment, repayment, add items, change date, the outcomes D10 to D12.
- Confirmations (discard, delete, archive, cancelled by lender, did not happen) are small centred dialogs.

Tablet (1194 x 834)
- T1, T2, T3 are W1, W2 and W3 with the sidebar shrunk to a 76 wide icon rail (badge on the Ready to pay icon). On T1 the Coming up card moves under the list. Below 768 wide, use the phone flow.

The frame "Debts / Web / Flow map" in the design file (`docs/screens/debts/web/W0 Web flow map.png`) lists every phone screen and where it lives on web.

PDF export
The PDFs reuse the existing receipt export, not a new layout: src/logic/planningBucket/receiptPdf.ts (pdf-lib, JetBrains Mono, the Dreda logo from /brand/dreda-full.png, the A4 150 mm column, optional QR) and src/widgets/Receipt/ReceiptView.tsx for the preview. In the design file IBM Plex Mono stands in for JetBrains Mono.
