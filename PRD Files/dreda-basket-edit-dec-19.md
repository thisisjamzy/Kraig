# Dreda fix: basket detail can't be edited, and its figures disagree (19 December 2026)

Follow-up to `dreda-basket-visibility-dec-19.md`. Read `dreda-basket-updates-dec-02.md` (`planFor`, `isItemActiveIn`, `planHistory`, `planOverrides`, Retire, Delete) and `dreda-income-plans-dec-07.md` (income lines) first.

House rules: UK English, no em dashes anywhere. Semantic tokens only. Logic in `src/viewmodels`, `src/logic` and `src/shared`, never in components. Never rewrite history: plan changes apply "From <month> onwards" or "Just <month>".

## What the screenshot shows

Phone, Basket detail for "Income streams" (Income basket, Fixed), December 2026:

1. No way to edit the basket. The header has only Back.
2. No way to edit an item. The rows for AIMS and Blvrd do not open anything.
3. The figures contradict each other: the note says "December: 4 payments recorded, 1,038,631 of 1,169,931 planned.", both items say "Not planned for December", and the item figures (1,013,381 and 101,000) add up to 1,114,381.
4. Wrong words for income: an income basket receives money against what was expected.
5. "Funded by: Not set" shows on an income basket.
6. No month switcher on the phone page.

## Task 0: Find the cause before changing anything

Report where the note gets its planned total and count, where each row decides "Not planned" and where its figure comes from, each item's life and plan fields for December, and which of the three numbers is correct.

## Task 1: One source of truth for a month's figures

1. One helper, `basketMonthSummary(basket, month)`: planned total, actual total, count of linked transactions, unplanned total, and per item `{ itemId, active, planned, actual }`. It uses `isItemActiveIn` and `planFor` for every item, and the same rules for income lines.
2. The month note, the item rows, the Baskets list card and the item panel all read from it.
3. If an item has a plan for the month, `isItemActiveIn` must say it is active. Fix the helper, not the screen.
4. Unit test: the note's planned total equals the sum of the active items' planned figures, including the "Income streams" shape (two income lines, one month, an override on one).

## Task 2: Edit the basket

1. Header actions on Basket detail, phone and web: an Edit button and a More menu, anchored to the button.
2. Edit opens the basket form (stacked style), prefilled. Name, colour, icon and notes apply everywhere; changes that affect plans ask "From <month> onwards" or "Just <month>". Funding default not shown for Income baskets.
3. More menu: Add item, Print, Duplicate, Archive (confirms first). Delete only when no transaction has ever been linked; otherwise Archive with a one-line reason.
4. Tapping a row in the About section opens Edit with that field focused.

## Task 3: Edit an item

1. Every item row opens the item panel (full screen on phone, side peek on web), with a chevron.
2. The item panel has Edit and a More menu: Change amount, Retire, Delete (only when nothing is linked), Move to another basket, Record a payment (Record income for income baskets).
3. Change amount asks "From <month> onwards" or "Just <month>".
4. An item not planned for the month in view shows "Not planned for <Month>." with Plan for <Month> (amount prefilled with its last plan, due day, then Just or From onwards) and Restore if retired. The row and the note update straight away.
5. Swipe on a phone row offers Edit and Plan for <Month>.

## Task 4: Month switcher and wording

1. Month switcher under the heading on phone: previous, month name, next.
2. Income baskets: "December: 4 incomes received, 1,038,631 of 1,169,931 expected.", "Not expected in December", "Received 1,013,381 of 1,050,000", Record income. Other baskets keep "payments recorded" and "planned".
3. Active rows show actual of planned with the Budget line's progress; rows not active show their last plan in text/tertiary with "Not planned for <Month>".
4. Hide "Funded by" on Income baskets.

## When you are done

Check: the Task 0 report; the note equals the sum of the items on "Income streams"; edit name and notes from the header; archive then restore from Settings; change an amount "Just December"; plan a not-planned item without a reload; retire then restore; switch to November and January on phone; income wording; no "Funded by" on income; `npx next build` passes.
