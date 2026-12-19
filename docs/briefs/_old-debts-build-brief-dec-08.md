# Claude Code brief: rebuild Debts, phone first

Paste everything below the line into Claude Code, with the repo open at `Kraig/app`.

---

You are rebuilding the Debts feature of the Dreda app (`Kraig/app`) on phone. The design is finished and must be followed closely.

Read first:

1. `Kraig/plans/debts-flow-dec-08.md`: the flow. Every screen (D1 to D16), every state, and where every button goes.
2. `Kraig/plans/debts-screens/`: one PNG per screen, named by its code (for example `D03 Detail.png`, `D04-3 New debt interest.png`). The design file is `Documents/Design/Figcraft/Dreda/Dreda v2.0.figcraft`, Money page, section "Debts". Its prototype links match the flow.
3. `Kraig/app/src/shared/firestore/types.ts`: `FirestoreDebt`, `FirestoreRepayment`, `FirestoreDebtPaymentPlan`, `FirestoreScheduledRepayment`, `DebtPaidFrom`.

House rules:

- UK English in all copy. No em dashes anywhere, including comments and sample data.
- Semantic tokens only (`bg/page`, `bg/surface`, `border/default`, `text/primary`, `text/muted`, `text/link`, `action/primary`, `action/tonal`, `status/*`, `color/label/*`). Amounts use IBM Plex Mono. Display headings Bricolage Grotesque, body Figtree.
- Forms use the stacked style: label above the control.
- Do not build logic for anything the flow does not show. The only new data in this brief is interest (Part 1). Everything else already exists in the code and only changes how it looks and is reached.
- Work in the phases below. After each phase, run the app, check the screens against the PNGs and tell me what you checked before moving on.

Before changing anything, list the files that hold: the debt routes in `app/(mobile)/debts/` (list, new, plan-new, `[id]`, edit, plan, schedule, repay, wallet, and the global schedule), the phone screens `src/phone/screens/DebtsList` and `DebtDetail`, the logic in `src/logic/debt*` and `src/logic/debtsList`, `src/viewmodels/debt.ts`, `debtSchedule.ts`, `plannedDebt.ts`, `src/shared/firestore/debtWrites.ts`, `debtSchedule.ts`, `aggregation.ts` (recordRepayment), and the SettleDebt widget. Tell me what you found.

## Phase 1: interest (data and maths)

Add to `FirestoreDebt`:

```
interest: {
  rate: number
  ratePeriod: 'year' | 'month' | 'week' | 'day'
  method: 'simple' | 'compound'
  compounding: 'daily' | 'weekly' | 'monthly' | 'yearly' | null   // null unless compound
  startDate: Timestamp
} | null
interestAccrued: number
interestPaid: number
principalRepaid: number
```

Add to `FirestoreRepayment`: `toInterest: number`, `toPrincipal: number`.

Rules:

1. A debt with `interest: null` behaves exactly as today. Existing debts get `interest: null`, `interestAccrued: 0`, `interestPaid: 0`, `principalRepaid: totalRepaid`.
2. Balance owed = principal + interest accrued to today, minus everything repaid. `currentBalance` keeps meaning "what is left".
3. A repayment pays interest due first, then principal, and stores the split.
4. Simple: interest on the principal outstanding x rate per period x periods elapsed. Compound: the balance grows at the rate converted to the compounding period.
5. Recalculate `interestAccrued`, `interestPaid`, `principalRepaid` and `currentBalance` inside the same transaction as every repayment write, as `recordRepayment` already does for `totalRepaid`.
6. The schedule (`src/viewmodels/debtSchedule.ts`) gives each future payment its split and the balance after it, and the "paid off by" date and interest still to pay.
7. Money owed to you can carry interest with the same fields.

Unit tests: simple yearly, compound monthly, a repayment smaller than the interest due, an early full repayment, and a debt with no interest (unchanged results).

## Phase 2: Debts list (D1, D1 empty, D2, D16)

Follow the PNGs. Key points:

- No card and list toggle on phone. One list.
- Summary card: a ring for the share paid of everything you owe, "You owe" total, "Paid X of Y", then two link rows: Next payment (to D16) and Owed to you (scrolls to that section).
- Sections: You owe, Owed to you, Planned, then collapsed rows for Paid off, Forgiven or cancelled, Did not happen.
- Debt row: 36 px ring (share paid, or received), name, one line under it, amount left on the right. No status tags. Overdue turns the second line red.
- Planned rows show a dashed circle instead of a ring.
- "+" opens the Add menu sheet (D2): I owe money, Someone owes me, Plan a debt.
- Make the ring one shared component (`DebtRing`, sizes 36, 76, 168).

## Phase 3: Debt detail (D3 and its states, D3O, D3M)

- Large ring with the share of the loan paid, the amount left, "of X borrowed + Y interest so far".
- Buttons: Record a repayment (D5), Plan (D6).
- Three tiles: Interest (to edit at the interest section), Next payment (to D7), Paid off by (to D6).
- "Repaid X in N payments" with off the loan and interest.
- Coming up (next 3, to D7 and D7R) and Recent repayments (last 3, to D8 and D8R).
- Details collapsed by default: lender, landed in (with Change, to D15), taken on, interest starts, priority, notes, reference.
- States, each in its PNG: overdue callout, no plan, paid off, cancelled by lender (with Reopen), owed to you.
- The "..." menu (D3M): Edit, wallet effect, cancelled by the lender (or forgive the rest), archive.

## Phase 4: forms (D4 1 to 4, discard, D4E, D4P 1 to 4)

- New debt is 4 steps with a stepper: the basics, the money, interest, paying it back (optional). Back and Continue at the bottom; the last step saves.
- Interest step: toggle, rate, per (year, month, week, day), simple or compound, compounds (only for compound), interest starts, and a live line with first-year interest.
- Closing with anything filled in asks "Discard this debt?".
- Edit debt is one scrolling page with sections and the warning line before Save.
- Plan a debt is 4 steps: the basics (with the wallet it should arrive in), how sure, interest, what it will pay for. Step 4 picks existing basket items (not baskets) and never creates a basket. It saves through the existing planned debt logic, linking each chosen item to the debt's Debt financing line.

## Phase 5: repayments, plan and schedule (D5, D5b, D6, D6N, D7, D7A, D7R, D8, D8R, delete)

- Record a repayment: amount with quick chips (next due, everything left), date, paid from, the live split line, note. Received mode for money owed to you.
- Payment plan: toggle, amount, how often, next payment, paid from, the reminder choice, the projection line, and "Only change the next payment" (D6N).
- Full schedule grouped by month with splits and balance after, and "Add a one-off repayment" (D7A). Tapping a row opens D7R.
- All repayments with the summary line; tapping one opens D8R; delete asks first.

## Phase 6: planned debt outcomes and confirmations (D9 to D15)

- Planned debt (D9): dashed ring with the expected date, "planned" amount, It came in, Partly, It did not happen, Change the date, what this money is for, add a use, planned repayments.
- D10 to D12 use the existing outcome logic from the 2 December brief; only the screens change.
- D13 settle, D14 archive, D15 wallet effect use the existing SettleDebt, archive and walletEffect logic.

## Phase 7: review changes and PDF export

Read the section "Review changes, 8 December (evening)" at the end of the flow file and apply it. In short: no bottom navigation on Debts (back button instead), tabs for You owe, Owed to you and Planned with See all (D1L), edge-to-edge lists, amber instead of red for overdue, equal-height tiles, the D7R budget and edit rows, the balance chart on D7, the "When it comes in, it pays for" block on D9, and Export as PDF for a debt (D3M) and a planned debt (D9M), laid out as in `P1 PDF debt statement.png` and `P2 PDF planned debt plan.png`. Generate the PDFs on the device from the same data the screens use.

## Phase 8: web and tablet

Read "Web and tablet, 9 December (rebuilt)" at the end of the flow file and match the W and T PNGs. From 768 wide upwards Debts is a list page and a detail page, not a split view:
- /debts is W1 (nothing selected). /debts/closed is W1C. /debts/:id is W2 with tabs (?tab=schedule, ?tab=repayments). A planned debt opens W3 at the same route.
- The list rows show the date the debt was taken under the name. Section headings and tabs sit on the page background; only the table is a card.
- One item selector component, used by Assign and Add items on web (popover, W3A) and by D9A and D4P step 4 on phone (sheet). Same grouping, rules and wording everywhere.
- Tables use fixed column widths with amounts right aligned in the mono font, so numbers line up down the page.
- Full screen phone forms become a 600 wide stepped dialog; quick actions become a 460 wide right side sheet; confirmations are small dialogs. Esc closes; the discard rule still applies.
- Tablet uses the same pages with a 76 wide icon rail. Below 768 wide use the phone flow unchanged.

PDF export must reuse receiptPdf.ts and ReceiptView, not a new generator.

## Feedback everywhere

- A toast after every save, with Undo where the action can be undone.
- Buttons show a loading state; a failed save keeps the form and shows "Could not save. Check your connection and try again."

## When you are done

Check each of these and tell me the result:

- A debt of 1,000,000 at 12% a year, compound monthly, from 28 May, with 75,000 a month from 28 Jun: the detail shows the interest so far, the split of each repayment, and a paid off date.
- Record 75,000: the ring moves, the split appears in the repayment, and Undo puts it back.
- A debt with no interest behaves as before.
- Every button in the flow table goes where the flow says.
- Phone screens match the PNGs.
- Web and tablet match W1, W1C, W2 (three tabs), W3, W3A, W4, W5, T1 to T3.
