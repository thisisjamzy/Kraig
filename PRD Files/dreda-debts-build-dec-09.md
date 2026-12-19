# Claude Code brief: rebuild Debts on phone, web and tablet

9 December 2026. Replaces `_old-debts-build-brief-dec-08.md`.

Paste everything below the line into Claude Code, with the repo open at `Kraig/app`.

---

You are rebuilding the Debts feature of the Dreda app (`Kraig/app`) on phone, web and tablet. The design is finished and approved. Follow it closely and do not redesign anything.

## Read first

1. `Kraig/docs/screens/debts/README.md`: the screen index, colour tokens, type, the components to build once, and layout numbers.
2. `Kraig/docs/screens/debts/phone/`, `web/`, `tablet/`, `pdf/`: one PNG per screen at 2x, named by its code (for example `D03 Detail.png`, `W2b Debt detail schedule.png`).
3. `Kraig/docs/briefs/dreda-debts-flow-dec-09.md`: every screen, every state and where every button goes. Inside that file, the sections "Review changes, 8 December (evening)" and "Web and tablet, 9 December (rebuilt)" replace anything earlier that disagrees. Where the flow and this brief disagree, this brief wins.
4. `Kraig/docs/UI-PLATFORM-RULES.md` and `Kraig/docs/ARCHITECTURE-RESPONSIVE.md`: how phone and web views are split.
5. `src/shared/firestore/types.ts` (`FirestoreDebt`, `FirestoreRepayment`, `FirestoreDebtPaymentPlan`, `FirestoreScheduledRepayment`, `DebtPaidFrom`), `src/logic/planningBucket/receiptPdf.ts` and `src/widgets/Receipt/ReceiptView.tsx`.

The design file, if you need to measure something: `Documents/Design/Figcraft/Dreda/Dreda v2.0.figcraft`, Money page, sections "Debts" and "Debts, web and tablet".

## House rules

- UK English in all copy. No em dashes anywhere, including comments, test names and sample data. No emoji.
- Semantic tokens only. The token list is in the assets README. Amounts in IBM Plex Mono, headings in Bricolage Grotesque, body in Figtree.
- Progress is shown with rings only. The one bar allowed is the split bar on "When it comes in, it pays for".
- No red on lists. Overdue is amber (an amber ring on list rows; amber text only on the detail page and in Coming up). Red is only for destructive actions.
- Forms use the stacked style: label above the control.
- The only new data is interest (Phase 1). Everything else already exists in the code; this brief changes how it looks and how it is reached. Do not add features the flow does not show.
- Follow the platform rules: one logic hook in `src/logic` per screen, a phone view in `src/phone`, a web view in `src/screens`, chosen with `DeviceSplit` in `src/routes`. Never duplicate logic. Never mount web-only components under 768 px.
- This brief does change the phone. After each approved phone phase, run `npm run phone:approve` to update `app/phone-line.lock.json`.
- Every PR states "Layouts touched: phone", "web" or "both".
- Work in the phases below, in order. After each phase run the app, compare the screens with the PNGs at the same size, and tell me what you checked and anything that does not match before moving on.

## Before you change anything

List the files that hold:

- the routes in `app/(mobile)/debts/`: `page.tsx`, `new`, `plan-new`, `schedule`, `[id]/page.tsx`, `[id]/edit`, `[id]/plan`, `[id]/repay`, `[id]/schedule`, `[id]/wallet`
- the phone screens `src/phone/screens/DebtsList` and `DebtDetail`, and any web screens for debts in `src/screens`
- the logic in `src/logic/debt*` and `src/logic/debtsList`
- `src/viewmodels/debt.ts`, `debtSchedule.ts`, `plannedDebt.ts`
- `src/shared/firestore/debtWrites.ts`, `debtSchedule.ts`, `aggregation.ts` (`recordRepayment`)
- the SettleDebt widget, the planned debt outcome logic from the 2 December work, and the receipt PDF files

Tell me what you found, and which routes you will add (`/debts/closed`), before Phase 1.

## Phase 1: interest (data and maths)

Add to `FirestoreDebt`:

```
interest: {
  rate: number                                     // 12 means 12 %
  ratePeriod: 'year' | 'month' | 'week' | 'day'
  method: 'simple' | 'compound'
  compounding: 'daily' | 'weekly' | 'monthly' | 'yearly' | null   // null unless compound
  startDate: Timestamp                             // defaults to the debt's start date
} | null                                           // null means no interest
interestAccrued: number
interestPaid: number
principalRepaid: number
```

Add to `FirestoreRepayment`: `toInterest: number`, `toPrincipal: number`.

Rules:

1. A debt with `interest: null` behaves exactly as today. Existing debts get `interest: null`, `interestAccrued: 0`, `interestPaid: 0`, `principalRepaid: totalRepaid`.
2. Amount left = principal + interest accrued to today, minus everything repaid. `currentBalance` keeps meaning "what is left".
3. A repayment pays the interest due first, then the principal, and stores the split. The user only types what they paid.
4. Simple: principal outstanding x rate per period x periods elapsed. Compound: the balance grows at the rate converted to the compounding period.
5. Recalculate `interestAccrued`, `interestPaid`, `principalRepaid` and `currentBalance` in the same transaction as every repayment write, the way `recordRepayment` already handles `totalRepaid`. Undo reverses all of them.
6. `src/viewmodels/debtSchedule.ts` gives each future payment its split and the balance after it, the paid off date, the interest still to pay, and the balance over time series for the chart (past solid, plan dashed, today marked, and whether it is shrinking or growing).
7. Money owed to you can carry interest with the same fields.

Unit tests: simple yearly; compound monthly; a repayment smaller than the interest due; an early full repayment; a debt with no interest (results unchanged). Use the design's example to check the numbers: 1,000,000 at 12 % a year compound monthly, 640,000 left on 8 Dec 2026, 75,000 a month on the 28th gives 6,400 interest on 28 Dec, last payment 72,300 on 28 Aug 2027 and about 32,300 interest still to pay.

## Phase 2: shared components

Build these once, with stories or a dev page, before any screen. Specs are in the assets README.

- `DebtRing`: sizes 36, 64 and 160, with the states active, owed to you, overdue, paid off, forgiven or cancelled, planned (dashed, no fill).
- List tabs (phone compact pill, web grey pill) and page tabs (web underline).
- Data table for web and tablet: fixed columns, right aligned mono amounts, highlighted row, total row.
- Item selector: one component with two presentations, a sheet on phone and an anchored popover on web and tablet (W3A).
- Stepped dialog (600 wide), right side sheet (460 wide), small confirm dialog.
- Date tile (purple, green, amber).

## Phase 3: phone list and detail

Screens: D01, D01c, D01d, D01L, D01b, D02, D16, D03, D03b to D03f, D03O, D03M.

- Debts has no bottom navigation. It opens from quick actions, so every Debts screen has a back button top left.
- D01 order: summary card (ring, You owe, Paid X of Y, the Next payment line to D16, the Owed to you line), then the inset closed rows card (Paid off, Forgiven or cancelled, Did not happen), then one header row with "Your debts" on the left and the compact tabs Owe, Owed, Planned on the right (no counts, no meta line), then the list for that tab, edge to edge, up to 5 rows, with See all as the last row (to D01L).
- Debt row: 36 ring, name, one grey line under it ("Afriland, next 75,000 on 28 Dec", "20,000 due since 1 Dec", or "No plan yet"), amount left on the right. Overdue only turns the ring amber. Planned rows use the dashed ring and say what they pay for.
- D03: hero ring with the share paid, amount left, "of X borrowed + Y interest so far", Record a repayment and Payment plan, three equal tiles (Interest, Next payment, Paid off by), the where-it-went line, Coming up (next 3) and Recent repayments (last 3), and Details collapsed at the bottom. Each state is in its PNG.
- D03M includes Export as PDF (Phase 7).

## Phase 4: phone forms

Screens: D04-1 to D04-4, D04x, D04E, D04P-1 to D04P-4.

- New debt: four steps with a stepper (the basics, the money, interest, paying it back). Back and Continue at the bottom; the last step saves.
- Interest step: toggle, rate, per (year, month, week, day), simple or compound, compounds (only for compound), interest starts, and a live line with the first year's interest.
- Closing a form with anything filled in asks "Discard this debt?" (D04x).
- Edit debt is one scrolling page with sections.
- Plan a debt: four steps; step 4 is the item selector. It links basket items (never whole baskets) to the debt's Debt financing line and never creates a basket. Use the existing planned debt logic.

## Phase 5: phone repayments, plan and schedule

Screens: D05, D05b, D06, D06N, D07, D07A, D07R, D08, D08R, D08x.

- D05: amount with quick chips (next due, everything left), date, paid from, the live line explaining how much covers interest and how much comes off the loan, note. D05b is the received version.
- D06 and D06N: the plan, and changing only the next payment.
- D07 opens with the Balance over time chart and a Shrinking or Growing pill, then the schedule by month with splits and balance after, and Add a one-off repayment. D07R shows Paid from, the "Debt repayments" basket for that month, the reminder, Record it now, Edit this repayment and Skip this one.
- D08 lists repayments with their splits; D08R shows one; delete asks first (D08x).

## Phase 6: phone planned debts and outcomes

Screens: D09, D09A, D09D, D09M, D10, D11-1, D11-2, D12-1, D12-2, D13, D14, D15.

- D09: dashed ring with the expected date, the planned amount, It came in, Partly, It did not happen, Change the date, then "When it comes in, it pays for" (split bar by basket, each basket with its items indented, a Not assigned yet row), then planned repayments.
- D09A is the item selector sheet. D09M has Edit plan, Export as PDF, Delete plan.
- D10 to D12 use the existing outcome logic. D13 to D15 use the existing SettleDebt, archive and wallet effect logic. Only the screens change.

## Phase 7: PDF export

Reuse the existing receipt export: `src/logic/planningBucket/receiptPdf.ts` for the file and `src/widgets/Receipt/ReceiptView.tsx` for the preview. Do not write a new generator. Same look as the existing receipts: white paper, black and one grey, JetBrains Mono, the Dreda logo from `/brand/dreda-full.png`, the A4 150 mm column, dashed rules between sections, label and value rows, tables with amounts on the right, optional QR.

- P1 Debt statement (`pdf/P1 PDF debt statement.png`): from D03M on phone and Export PDF on the web detail page.
- P2 Planned debt plan (`pdf/P2 PDF planned debt plan.png`): from D09M and Export PDF on the web planned page.
- Generate on the device from the same data the screens use. Phone opens the share sheet; web downloads the file.

## Phase 8: web and tablet

Screens: W1, W1b, W1C, W2, W2b, W2c, W3, W3A, W4, W5, T1 to T3. `web/W0 Web flow map.png` lists every phone screen and where it lives on web.

From 768 px up, Debts is a list page and a detail page (not a split view), using the same routes:

- `/debts` is W1 with nothing selected. Three summary cards (You owe, Owed to you, Planned). Below on the left, "Your debts" and the tabs (You owe, Owed to you, Planned) sit on the page background and only the table is a card. Columns: Debt (ring, name, and under it the lender and the date it was taken, "Afriland, taken 28 May 2026"), Interest, Next payment, Left to pay. At the bottom of the card, Closed debts with a count line and View. On the right, Coming up for the next 30 days with date tiles and a total, then the Debt repayments basket note. The Planned tab (W1b) uses the columns Debt, How sure, Expected, Amount.
- `/debts/closed` is W1C: tabs All, Paid off, Forgiven or cancelled, Did not happen; columns Debt, How it closed, Closed on, Amount.
- `/debts/[id]` is W2 with tabs Overview, Schedule and Repayments (`?tab=schedule`, `?tab=repayments`), a back link "Debts / You owe", Export PDF and the menu. Overview: hero card beside four equal tiles, the where-it-went note and the balance chart, then Coming up and Recent repayments. Schedule (W2b): the full table with the next payment highlighted and a total row, and The plan card with Change the plan and Add a one-off repayment. Repayments (W2c): the table with a total row, and the where-the-money-went card with Record a repayment.
- A planned debt at `/debts/[id]` shows W3: hero and planned repayments on the left; tiles, a note and the "pays for" table on the right. Each basket is a group row (colour dot, name, share of the loan, total) with its items indented under it on the same column grid (Due, Amount); Not assigned yet has "Assign ▾"; a total row closes it.
- W3A: "Assign ▾" and "Add items" open the item selector as a popover anchored to the control.
- W4: New debt and Plan a debt open as a stepped dialog. W5: Record a repayment opens as a right side sheet, and so do the other quick actions (payment plan, one-off, upcoming repayment, repayment, add items, change date, the outcomes). Confirmations are small dialogs. Esc closes; the discard rule still applies.
- Clicking a list row opens its detail page; tabs and back links work as in the design's prototype links.
- Tablet (T1 to T3) uses the same pages with a 76 wide icon rail and the Ready to pay badge on its icon. On T1 the Coming up card moves under the list.
- Below 768 px use the phone flow.

## Feedback everywhere

- A toast after every save, with Undo where the action can be undone.
- Buttons show a loading state; a failed save keeps the form and shows "Could not save. Check your connection and try again."
- Lists that fail to load show the error state with "Try again".

## When you are done

Check each of these and tell me the result:

1. The example debt (1,000,000 at 12 % a year, compound monthly) shows the interest so far, the split of each repayment, a paid off date of Aug 2027 and the schedule numbers in `web/W2b Debt detail schedule.png`.
2. Recording 75,000 moves the ring, stores the split on the repayment, and Undo puts everything back.
3. A debt with no interest behaves exactly as before.
4. Every button in the flow goes where the flow says, on phone and web.
5. The item selector behaves the same on phone (sheet) and web (popover): grouping, oversized items, disabled items, the summary bar.
6. Both PDFs open, look like the existing receipts and match P1 and P2.
7. Phone screens match the phone PNGs at 390 wide; web matches at 1440; tablet at 1194 x 834. List anything that does not.
