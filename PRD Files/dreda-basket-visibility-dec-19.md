# Dreda fix: stop hiding baskets by month (19 December 2026)

Brief for Claude Code. Read it in full, look at the code paths named below, tell me what you found, then work through the tasks in order and run the app after each one.

## The fault

Dreda hides baskets that are not budgeted for the current month, in two places:

1. **Recording a transaction.** The basket and basket item dropdowns on Add transaction (and every screen that opens it) only list baskets and items planned for the month of the transaction. If something was not budgeted this month, the user cannot record against it.
2. **The Baskets page.** It opens filtered to the current month. A basket with nothing planned this month opens to an empty page that says nothing is planned, instead of showing the basket.

Both are wrong. A basket is a lasting thing. The month only decides which figures we show and whether spending counts as planned or unplanned. It never decides whether the basket is visible.

Note: this partly reverses point 4 of Task 2 in `dreda-basket-updates-dec-02.md`, which limited the picker to items active in the month of the chosen date (`isItemActiveIn`). Keep the inline note from that task; drop the filtering.

## How recording and payments work (the rules to keep)

These do not change. Check the code still follows them after the fix.

1. A transaction stores `basketId` and `basketItemId` only. It never stores a month.
2. The month a transaction counts towards is always `monthOf(transaction.date)`.
3. If the chosen item is active in that month (`isItemActiveIn(item, month)`), the spending counts against that month's plan for the item (`planFor(item, month)`): planned spending.
4. If the item is not active in that month (not started, retired, or a one-time basket for another month), or the basket has nothing planned that month, the transaction still saves, still links to the basket and item, and counts as **unplanned spending in that basket** for that month.
5. Changing a transaction's date moves its spending to the new month, with no other action from the user.
6. Pay buttons (Payments, Ready to pay, item panel) open Add transaction prefilled with the item. They are the one recording path.

## Task 1: Show every basket when recording

**Where.** Add transaction, Edit transaction, templates, the Pay prefill, and anywhere else the basket or basket item picker appears. Find the shared picker component and its data selector; the filter most likely lives in the selector, not the component.

**What to build.**

1. The basket picker lists **every basket that is not archived**, whatever month the transaction falls in. Archived baskets stay out (they live in Settings > Archived baskets).
2. The item picker lists **every item in the chosen basket that is not deleted**, including items not active in the transaction's month and retired items.
3. Order and grouping inside each picker:
   - First, a group "Planned for <Month>": baskets (or items) active in the month of the chosen date, in their usual order.
   - Then a group "Not planned for <Month>": everything else, in the same order. Retired items carry a small "Retired" tag.
   - Search across both groups. A search must never come back empty because of the month.
4. When the user picks a basket or item from the "Not planned" group, show the inline note under the field: "<Item> is not planned for <Month>. This will be recorded as unplanned spending in <Basket>." Do not block saving.
5. Changing the date re-sorts the groups and updates the note. It never clears the user's selection.
6. The "Not sure yet" option for the basket stays as it is.

## Task 2: Baskets page without a month filter

**Where.** The Baskets list (`/baskets`) and Basket detail (`/baskets/[id]`), including the item panel.

**What to build.**

1. **List.** The Baskets page opens with **no month filter**. It shows every basket that is not archived. Remove the default month filter from the initial state and from any saved view state that restores it. The user can still add a month filter from the standard Filter, but it is never on by default.
2. Each basket row or card shows this month's figure where there is one ("45 000 of 60 000 this month") and "Not planned this month" in `text/tertiary` where there is not. Do not hide or grey out the row.
3. **Detail.** Basket detail always shows the basket: name, kind, Fixed or Variable, funding source, items, notes and history. It never shows a blank "Nothing planned this month" page.
4. At the top of Basket detail, under the heading, add a **month summary note** for the month in view (current month by default; the month switcher still works):
   - Planned and has spending: "December: 3 expenses recorded, 45 000 of 60 000 planned."
   - Planned, no spending yet: "December: 60 000 planned, nothing recorded yet."
   - Not planned, but has spending: "December: not planned, 2 expenses recorded (12 000 unplanned)." on `status/warning/bg`.
   - Not planned, no spending: "December: nothing planned or recorded for this basket."
   The note links to that month's transactions for the basket, filtered.
5. Below the note, list **all items** in the basket. Items active in the month show their plan and actual for that month. Items not active show their usual plan figure in `text/tertiary` with "Not planned for <Month>" (or "Retired" for retired items). Every item opens its item panel as normal.
6. The All time tab stays and is unchanged.
7. Budget is not part of this fix. Budget is the month view of the plan, so it rightly shows only what is planned for that month. Do not change it.

## Task 3: Check for other month filters

Search the codebase for other places that drop baskets or items using `isItemActiveIn`, a month comparison, or a "planned this month" selector when the goal is to **list** baskets rather than to **total** them. Report each one to me with its file and line before changing it. Totals, Budget, Payments, reminders and forecasts should stay month-scoped.

## When you are done

Check, and tell me the result of each:

- Record an expense today against a basket with nothing planned in December: the basket and its items appear under "Not planned for December", the note shows, and the transaction saves.
- That transaction shows as unplanned spending in that basket for December, and in Insights' planned against unplanned figures.
- Change its date to a month where the item is planned: the selection stays, the note goes, and the spending counts as planned in that month.
- Search the picker for a basket not planned this month: it is found.
- Archived baskets do not appear in the picker or on the Baskets page.
- Open the Baskets page: no month filter is applied, and every active basket shows.
- Open a basket with nothing planned this month: its details and items show, with the month note at the top, never a blank page.
- Open a basket that is not planned but has spending this month: the warning note shows the unplanned amount.
- Budget for December is unchanged.
- The list from Task 3.

Write in UK English. No em dashes in any copy.
