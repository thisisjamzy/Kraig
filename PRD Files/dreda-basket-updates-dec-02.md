# Claude Code prompt: basket item management, print contrast, and month from date

Paste everything below the line into Claude Code, with the repo open at `Kraig/app`.

Four changes. Two are new behaviour (managing items on an existing basket, and choosing items without choosing a month). One is a print fault. One is a check that printing several baskets still works after the fix.

---

You are working in the Dreda Next.js app at `Kraig/app`. Written specs live in the project docs (`claude/dreda-handoff.md`, `claude/dreda-system-map.md`, `claude/dreda-feature-updates-nov-23.md`). Tokens live in `Design-System/tokens.css`.

House rules for every change below:

- UK English in all copy. No em dashes anywhere, including comments and sample data.
- Semantic tokens only. Never raw hex, except inside the print stylesheet in Task 3 where it is required.
- Forms use the stacked style: label above the control.
- Never rewrite history. Anything that changes an item applies from a month onwards; months already recorded keep what they had.
- Before you change anything, find and list the files that hold: the basket and basket item types, the basket detail screen, the add and edit basket item forms, the basket print view, and the basket item picker used by Add transaction and Edit transaction. Tell me what you found, then work through the tasks in order and run the app after each one.

## Task 1: Manage items on an existing basket

**The fault.** Once a basket is created, its items are fixed. The user cannot add an item, rename or re-price one, or stop one from appearing in future months.

**What to build.** On the Basket page (and the item panel), give every basket an "Add item" button, and every item a menu with Edit, Retire and, where allowed, Delete.

1. **Add item.** Opens the existing add basket item form, prefilled with the basket. Ask "Starts in" with the current month as the default. Store `activeFrom: 'yyyy-mm'`. The item does not appear in months before it.
2. **Edit item.** Same form, filled in.
   - Name, category, note and icon are labels: change them everywhere, past months included.
   - Amount, due day and Fixed or Variable are plan figures: after saving, ask the scope, "Just <month>" or "From <month> onwards". Default: "From <month> onwards".
     - Just this month: store an override, `planOverrides: { [yyyy-mm]: { amount?, dueDay? } }`. Reuse the shape and logic of `scheduleOverrides` from package 5.3 where it exists.
     - From this month onwards: store a dated change, `planHistory: [{ from: 'yyyy-mm', amount, dueDay, kind }]`. Months before `from` keep the old figures.
3. **Retire item.** Asks "Last month this applies" with the current month as the default, then stores `retiredAfter: 'yyyy-mm'`.
   - The item stops appearing in Budget, Basket, Payments, reminders and forecasts for later months.
   - It stays visible, with its payments, in every month up to and including `retiredAfter`, and in the All time tab with a "Retired" tag.
   - Retired items can be restored from the item menu in the All time tab. Restoring clears `retiredAfter`.
   - Any queued notifications or schedule overrides for months after `retiredAfter` are cleared.
   - This mirrors archived baskets (`/settings/archived-baskets`). Reuse that logic where you can.
4. **Delete item.** Only offered when no transaction has ever been linked to the item. Confirm dialog, then remove it. If a transaction is linked, show Retire instead with a one-line reason.
5. A single helper, `isItemActiveIn(item, 'yyyy-mm')`, decides whether an item applies to a month (after `activeFrom`, not after `retiredAfter`). Every screen that lists items for a month uses it. Another helper, `planFor(item, 'yyyy-mm')`, returns the amount, due day and kind for that month from `planHistory` and `planOverrides`. No screen reads `item.amount` directly any more.
6. Existing items need no migration: a missing `activeFrom` means "since the basket started", and a missing `retiredAfter` means "still active".

## Task 2: Choose a basket item, not a month's copy of it

**The fault.** When recording a transaction, the basket item picker lists the same item once per month (last month, this month, next month). The user has to pick the right month's copy, and can link a payment dated today to next month's item by mistake.

**The rule.** The user picks the item. The transaction's date decides which month it counts towards. Nothing else.

**What to build.**

1. The picker on Add transaction, Edit transaction, templates and the Pay prefill lists each basket once and each item once, grouped by basket, basket before item. No month labels and no duplicate rows.
2. Store only `basketId` and `basketItemId` on the transaction. The month is always derived, `monthOf(transaction.date)`, wherever spending against an item is totalled. If the code stores a month or a month-instance id on the link today, stop writing it and stop reading it in totals.
3. Changing the date on a transaction moves its spending to the item's figures for the new month, with no other action from the user.
4. The picker shows items active in the month of the chosen date (`isItemActiveIn`). If the user changes the date and the chosen item is not active in that month (retired, not started, or a one-time basket for another month), keep the selection and show an inline note under the field: "<Item> is not planned for <month>. This will be recorded as unplanned spending unless you choose another item." Do not block saving.
5. One-time (variable, single month) baskets only appear in the picker when the chosen date falls in their month.
6. **Existing data.** Write a read-only check that counts transactions whose stored month link disagrees with the month of their date. Report the count to me, with a few examples. Do not change any records. Once totals are derived from the date, these will move to the month of their date, so I need to see the number before it ships. Add the same check to Settings > Tools as an advanced tool with a "Fix" action that removes the stale month link.

## Task 3: Printed baskets have white text on white

**The fault.** On the basket print view, some text prints white on a white page and cannot be read. Most likely the print view inherits the dark theme's text tokens (light text meant for a dark background) while the printer drops the background, or some text uses `text/on-brand` or `text/inverse` on a fill that does not print.

**What to build.**

1. Add a print stylesheet (`@media print`) scoped to the print view that forces the light theme: reset every `color/text/*`, `color/bg/*` and `color/border/*` token to its light-theme value, regardless of the user's theme. Here raw values are fine because print must not depend on theme.
2. Every piece of text in print renders in dark ink on white: primary text near black, secondary text a mid grey no lighter than a 4.5:1 contrast ratio on white.
3. Do not rely on background fills to carry meaning, because most browsers drop them by default. Where a coloured chip or header bar carries text, print it as dark text with a 1px outline instead of a fill, or set `print-color-adjust: exact` only on that element and make sure its text contrasts with the fill.
4. Amounts stay in the mono Amount style. Over-plan figures print in dark red with the word "over", so the meaning survives in black and white.
5. Test by printing (or saving to PDF) the same basket from light mode and from dark mode. Both must look identical and every word must be legible. Also check with "Background graphics" switched off in the print dialog.

## Task 4: Print one basket with its adjustments

**What to keep.** Printing a basket, and printing it together with other baskets, already works. After Task 1 and Task 3, check that:

1. Printing a month shows only items active in that month, with that month's plan figures (`planFor`), and retired items do not appear in months after they were retired.
2. When the user prints a fixed basket, the print picker offers that month's one-time variable baskets as "Adjustments for <month>", unticked by default, so the user can add them in one step.
3. The printout shows the month in the title, and a total per basket and a grand total when more than one basket is printed.

## When you are done

Check, and tell me the result of each:

- Add an item to an existing basket starting next month: it does not show this month and does show next month.
- Rename an item: the new name shows in last month's records too.
- Change an item's amount "From next month onwards": this month keeps the old figure.
- Retire an item after this month: it shows this month, is gone from next month's Budget, Payments and reminders, and appears as Retired under All time. Restore it and it comes back.
- Try to delete an item with payments: Delete is not offered.
- Record an expense dated next month against an item: the picker shows the item once, and the spending counts in next month.
- Edit that transaction's date back to this month: the spending moves to this month.
- The count from the Task 2 data check.
- A basket printed from dark mode, with background graphics off, with every word legible.
