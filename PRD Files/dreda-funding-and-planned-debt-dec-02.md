# Claude Code prompt: funding sources, planned transfers, and planned debt

Paste everything below the line into Claude Code, with the repo open at `Kraig/app`. Build this after `claude/dreda-basket-updates-dec-02.md`, because it uses the helpers that brief adds (`isItemActiveIn`, `planFor`).

What this adds, in one line each:

1. **Funding.** Every basket says which planned income line pays for it, so the plan shows what money goes where.
2. **Planned transfers.** When the income lands in one wallet and the payments leave from others, the app works out the transfers needed, how much and by when.
3. **Planned debt.** A loan or borrowing you have not received yet can be planned as expected income, with baskets tied to it in advance. If it comes in, you know what it is for. If it does not, you can see what depended on it.

The model in one sentence: **a planned debt is an income line of the Debt financing kind, and baskets are funded by income lines.** So there is no special "debt basket". You create the planned debt, then either tie existing baskets to it or create a new basket for it from the debt.

---

You are working in the Dreda Next.js app at `Kraig/app`. Read `claude/dreda-system-map.md` (the Plan, Pay, Correct, Review loop) and `claude/dreda-dashboard-insights-nov-24.md` (debts, repayments, `debtHistory`) first. Debts live at `users/{uid}/debts`, repayments at `users/{uid}/debts/{debtId}/repayments`. Income baskets hold the planned income lines. Income lines already have the subtypes Earned, Other income and Debt financing. The forecast engine is `src/viewmodels/plans/engine.ts`.

House rules:

- UK English in all copy. No em dashes anywhere, including comments and sample data.
- Semantic tokens only. Use `color/money/debt` for anything about debt and `color/money/transfer` for planned transfers.
- Forms use the stacked style: label above the control.
- Nothing in this brief records a transaction on its own. Planned transfers and planned debt are plans. The user records the real thing, through the one Add transaction path, prefilled.
- Basket before item wherever both appear.
- Before changing anything, find and list the files that hold: the basket, basket item and income line types; the debt type and debt forms; the Budget page; the Payments page; the forecast engine and its scenarios; and the wallet fee schedule from package 2.3 of the 23 November brief. Tell me what you found, then work through the parts in order and run the app after each one.

## Part 1: Fund a basket from an income line

### 1.1 Data

On a basket (Expense, Savings or Transfer kind), add:

```
fundingLineId: string | null   // an income line (an item in an Income basket)
```

On a basket item, add an optional override:

```
fundingLineId: string | null   // null means "same as the basket"
```

Default: the whole basket is funded by one line. An item only carries its own `fundingLineId` when the user has moved it to another source. Income baskets never have a funding line.

A helper, `fundingFor(item, basket)`, returns the item's line if set, else the basket's, else `null`.

### 1.2 Where the user sets it

1. **New basket and Edit basket forms:** a "Paid from" row after the basket kind. It opens a picker of income lines, grouped by income basket, each row showing the line's name, its kind (Earned, Other income, Debt financing) and its expected amount for the month. The last row is "Not decided yet".
2. **Item panel:** a "Paid from" property showing the inherited source in `text/tertiary` ("Salary, from the basket"). Changing it sets the item override. A "Use the basket's source" action clears it.
3. **Income line panel:** a new section, "What this pays for": each funded basket (and any item overrides) with its planned amount for the month, then a line of totals:
   "Salary: 600,000 expected. 520,000 assigned. 80,000 not yet assigned."
   If assigned is more than expected: "Assigned 40,000 more than this line brings in." in `status/warning/fg`. Add "Fund a basket from this" as an action.

### 1.3 Budget

1. On Budget for a month, add a **Funding** section after the plan against actual tiles: one row per income line active that month, with expected, assigned, and free or short, plus a thin bar of assigned against expected. Rows over-assigned sit on `status/warning/bg`.
2. A final row, "No funding source", totals the planned outflow for that month whose `fundingFor` is `null`, and links to a filtered list of those baskets.
3. Add two cases to Needs your attention: an income line assigned more than it brings in, and baskets with no funding source (only once at least one basket has a funding source, so the warning does not fire for a user who never uses the feature).
4. All figures use `planFor` and `isItemActiveIn` for the month in view.

### 1.4 Payments and Ready to pay

Ready to pay already decides that a payment is covered once income has been received. Make it use funding when it is set: an item funded by a line is covered once that line's income for the month has arrived, up to the line's amount, in Priorities order. Items with no funding source keep today's rule (covered by any money received). Explain the coverage on the row: "Covered by Salary, received 25 Nov" or "Waiting for Salary, expected 28 Nov".

## Part 2: Planned transfers between wallets

### 2.1 What is needed

1. An income line needs its expected wallet (`walletId`). If the field does not exist, add it, with "Choose when it arrives" as the empty value.
2. A basket item needs the wallet it is usually paid from. If items do not carry one, add `walletId` to the basket (default) and to the item (override), the same way as funding.

### 2.2 The calculation

Add a pure function `plannedTransfers(month, incomeLines, baskets, items, wallets, feeSchedule)` in `src/viewmodels/plans/` that returns, for the month:

```
[{ fromWalletId, toWalletId, amount, fee, needBy, fundingLineId, itemIds }]
```

- For each active item in the month with a funding line, if the line's wallet differs from the item's wallet, the item's planned amount needs to move from the line's wallet to the item's wallet.
- Group by from wallet, to wallet and funding line, summing amounts.
- `needBy` is the earliest due date among the grouped items.
- `fee` comes from the wallet fee schedule for that amount. Default: the fee is added on top, so the full planned amount reaches the payment wallet. Show it separately.
- Subtract transfers already recorded that month between the same two wallets and linked to the same funding line (or, where no line is linked, between the same two wallets after the income arrived). What remains is still to do.
- Skip items with no wallet or a line with no wallet, and count them in a `skipped` figure so the UI can say why.

Unit tests: two items in one wallet from one line, an item already paid from the right wallet (no transfer), a recorded transfer that covers part of the need, a fee, and a line with no wallet.

### 2.3 Where it shows

1. **Payments:** a new group at the top of Upcoming, "Transfers to make", one row per transfer: from and to wallets with their colours, the amount, the fee, "Needed by 1 Dec", and what it is for ("For Rent and Electricity, from Salary"). The row action is "Record transfer", which opens Add transaction as a Transfer, prefilled with both wallets, the amount, the fee and the funding line. A row disappears when it is fully covered by recorded transfers.
2. A transfer is only shown once its funding income has arrived. Before that it sits in the "Waiting for income" group with its expected date.
3. **Basket page:** under the items table, one line per transfer this basket needs that month: "Move 210,000 from MTN MoMo to Bank before 1 Dec."
4. **Forecast:** the engine includes planned transfers in each wallet's daily balance (out of one wallet, into another, fee lost), so a wallet that only works after a transfer no longer looks short.

## Part 3: Plan a debt before it arrives

### 3.1 Data

Extend the debt record:

```
status: 'planned' | 'active' | 'settled' | 'cancelled'   // existing debts are 'active' or 'settled'
expectedDate: Timestamp | null
expectedAmount: number | null
expectedWalletId: string | null
confidence: 'confirmed' | 'likely' | 'uncertain'          // Default 'likely'
incomeLineId: string | null                                // the Debt financing line it creates
plannedRepayments: [{ date, amount }] | null              // optional, before the debt exists
outcome: { receivedAmount, receivedAt, transactionId } | null
```

Existing debts get `status` from their data in a one-off migration (settled if `settledEvent` exists, otherwise active). Report how many of each.

### 3.2 Creating a planned debt

1. On Debts, the add menu gets "Plan a debt" beside the existing "Record a debt". It uses the same stacked form plus: expected date, expected amount, the wallet it should arrive in, how sure you are (Confirmed, Likely, Uncertain), the lender, and an optional repayment plan.
2. Saving creates the debt with `status: 'planned'` and an income line of kind Debt financing in the user's income basket for that month (ask which income basket if there is more than one; default the first). The line is named after the debt ("Loan from SGC"), carries `debtId`, the amount, the date and the wallet. Link both ways.
3. The last step of the form asks "What is this money for?" with three choices:
   - "Tie existing baskets": a multi-select of baskets for that month. Each chosen basket gets `fundingLineId` set to the debt's line.
   - "Create a basket for it": creates an Expense basket named after the debt, funded by its line, and opens it so the user can add items.
   - "Decide later".
   Default selection: "Create a basket for it".

### 3.3 Debt detail for a planned debt

1. A header chip "PLANNED" on `status/info/bg`, the expected amount and date, the wallet, and the confidence.
2. **What this money is for:** the same section as the income line panel (1.2.3): funded baskets and items, and the totals sentence, for example "Planned uses: 450,000 of 500,000. 50,000 not assigned."
3. Planned repayments, if entered, as a schedule. These also appear in the forecast (3.5).
4. Actions: "It came in", "It came in partly", "It did not happen", "Change the date", Edit.

### 3.4 Outcomes

1. **It came in.** Opens Add transaction as Income, Debt financing, prefilled with the line, the wallet, the amount and the date. On save: the debt becomes `active` with its principal set to the received amount and its start date set to the received date; `plannedRepayments` become its repayment plan; `outcome` is stored; the funded items become payable and appear in Ready to pay with "Covered by Loan from SGC".
2. **It came in partly.** Same, with the received amount entered. Then a sheet lists the funded items in Priorities order with a running total, ticks as many as the money covers, and asks what to do with the rest: postpone to a month, move to another funding line, or retire for this month. Nothing is changed until the user confirms.
3. **It did not happen.** The debt becomes `cancelled` and its income line is retired after that month. The funded items stay on their baskets marked "Unfunded" on `status/warning/bg`, with "Depended on Loan from SGC" underneath, and one sheet offers, per item or for all: move to another funding line, postpone, or retire. Nothing is retired without the user choosing it. The cancelled debt stays in the debt list under a "Did not happen" filter, with what was tied to it, so the history of what was planned is kept.
4. **Change the date.** Moves the expected date and the income line's date, then asks whether the funded items move to the new month too. Default: yes.

### 3.5 Forecast and Insights

1. The forecast engine treats a planned debt's line as expected income according to confidence. **Default:** Cautious counts only Confirmed; Expected counts Confirmed and Likely; Optimistic counts all three. Planned repayments of a planned debt are counted in the same scenarios as its income, so the forecast never shows the money in without the repayments out.
2. Mark planned debt on the balance chart with a small `color/money/debt` marker on its expected date, labelled with the debt's name.
3. The "At risk" section of Plan and forecast adds a card per planned debt rated Likely or Uncertain that funds items due before its expected date: "Rent and School fees depend on Loan from SGC, expected 10 Jan, after they are due."
4. `debtHistory` ignores planned and cancelled debts. "Debt over time" draws a planned debt as a dashed step up from its expected date, in the Optimistic style, only when the user turns on "Show planned debt".
5. Income insights: Debt financing received against expected keeps working, now including planned debts that came in.

## When you are done

Check these, and tell me the result of each:

- Fund a basket from Salary: the Funding section shows it as assigned; the basket's items say "Paid from Salary, from the basket".
- Move one item to another income line: it moves in the Funding totals, and the basket keeps the rest.
- Assign more than Salary brings in: the warning shows on Budget and on the line.
- Salary arrives in Bank, Rent is paid from MTN MoMo: "Transfers to make" shows the move, the fee and "Needed by"; record it from the row and the row clears.
- Plan a debt of 500,000 for next month, create a basket for it, add two items: Debt detail shows "Planned uses" correctly, and the forecast includes it in Expected but not Cautious when it is Likely.
- Mark it "It came in partly" at 300,000: the sheet lets you choose which items are covered, and the rest go where you chose.
- Plan another and mark it "It did not happen": its items show as Unfunded with the choices, and it is listed under "Did not happen".
- The migration counts from 3.1 and the unit tests from 2.2.

## Defaults for the owner to confirm

These were not settled in the request. The brief goes ahead with them; change any before building if they are wrong.

1. A basket is funded by one income line as a whole; single items can be moved to another line. A basket split across lines by percentage is not supported.
2. A planned debt creates its own Debt financing income line, rather than the user creating the line separately.
3. "Create a basket for it" is the default answer to "What is this money for?".
4. Transfer fees are added on top of the planned amount, so the full amount reaches the paying wallet.
5. Planned transfers only show as "to make" once the funding income has arrived.
6. Confidence decides which forecast scenarios include a planned debt: Cautious takes Confirmed only, Expected takes Confirmed and Likely, Optimistic takes all.
7. When a planned debt does not happen, nothing is retired or moved until the user chooses.
