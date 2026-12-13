# Claude Code brief: Budget, income, savings goals and money to move (11 December 2026, revision 4)

Paste everything below the line into Claude Code, with the repo open at `Kraig/app`. A copy lives in `docs/briefs/`. Screens: `docs/screens/money-planning/` (phone and web PNGs at 2x). The navigation and the Budget pages are in `docs/screens/money-planning/phone-v4-menu-sheet/` (11 Dec); every other phone screen is in `phone/`. The Figcraft source is outside the repo, at `~/Documents/Design/Figcraft/Dreda/Dreda v2.0.figcraft`, page Money, section "Money planning": frames named `Money / Phone v4 / ...` and `Time / Phone v4 / ...` (navigation and Budget), `Money / Phone v2 / ...` (everything else) and `Money / Web v2 / ...`. **Not to be built:** frames named `_v1 superseded`, the v2 Budget tabs (`Money / Phone v2 / B1a` to `B1d`, and `phone/B1a` to `B1d` PNGs) and the v3 experiment (`Money / Phone v3 / ...`, `phone-v3-experiment/`).

**Revision 4** (owner, 11 Dec) replaces the bottom tab bar across the whole app with one Menu button, a + button and a menu sheet (1.1 to 1.3), adds the white Budget card (1.4), and turns Budget on phone into one Overview page plus a page for each area, with white cards (section 2). Nothing else changes: the sample month, the calculations, income lines, goals, loans, moves and fees are as in revision 3. **Revision 3** answered the review of revision 2 (10 Dec, 21:08): the sample month is rebuilt so every move follows from the plans and every charge comes from Appendix A (2.1), the move month and the 7-day window are defined (2), loans are fully specified (3.3), the daily limit spreads a move over days (A2), and the Money tabs and mode button icons are fixed (1.1). Section 9 lists each point. Revision 2 had answered the review of revision 1: no dependency on briefs outside the repo, extend the existing fee and transfer code, keep income line ids, retire Plan a transfer, merge the page tabs into the app bar.

House rules: UK English, no em dashes anywhere (copy, comments, sample data, commits). Never show an approximation: no "about", no "~", no "around". Semantic tokens only. Logic in `src/viewmodels`, `src/logic` and `src/shared`, never in components. Phone screens in `src/phone`, web and tablet in `src/screens`, split with `DeviceSplit`; run `npm run phone:approve` after phone changes. Every new Firestore field optional with a safe default. Firestore rules for every new collection, deployed with the phase that adds it. Check at 320, 375, 768, 1024 and 1440px. Stop for the owner's check after each phase.

**Build in two phases** (owner, 11 Dec). Sections 1 to 5 describe the parts; this table says which phase builds each. Stop for the owner's check at the end of each phase.

| | Phase 1: navigation and the engine | Phase 2: every money screen |
| --- | --- | --- |
| Navigation and shared pieces | Menu button and + button, menu sheet in Money and Time, add sheet stand-in, removal of the tab bar and Quick actions (1.1 to 1.3). Budget card, Money row, callout as components (1.4 to 1.6) | Two-view detail pages switch to the segmented control (1.2) |
| Data, logic and rules | Income lines collection, `getIncomeLine`, `incomeProgress`, `returnsFor` (3.1, 3.2 logic). Loans: `fundingSource` in every reader, `borrowing` disbursements, `{ debtId }` funding (3.3). Goals collection and maths (4.1, 4.2). Fee model, Cameroon table, `waysToMove`, daily limits (Appendix A). `plannedTransfers` per wallet pair, `forMonth`, `moveResolutions` (5.1, 5.3 data). Every new collection's rules, deployed | |
| Migrations | Written with dry runs that report counts (income lines, debt financing lines, transfer baskets, Plan a transfer, savings baskets offered as goals). **Not run for real** until the owner confirms the counts | Run for real after the owner's confirmation, then Income baskets archived |
| Screens | None beyond the navigation; existing pages keep working on the new data through `getIncomeLine` | Budget Overview and the four pages, web W1 (2). Income line screens B6, B11, B12, B13 (3.2). Goal screens B7, B7b, B8, B14 and Plan a transfer retired (4.3). Moves B2, B15, B3; items and baskets B4, B5, B16, B17; calendar drag B9, B10 (5.2 to 5.4). Payments and Add transaction fee rows (A5) |
| Tests (6) | 1 to 9, 11 and 12, and 10 (navigation) | Screen checks at 320, 375, 768, 1024 and 1440 against the PNGs; test 7 figures shown on screen |

Phase 1 can be checked on its own: the new navigation is visible on every page, and test 7 proves the sample month gives the screens' figures before any screen is built.

---

## 0. What the owner decided (9 to 11 December)

1. **Transfer baskets are gone**, and so is "Plan a transfer" (shipped 9 Dec), which used one. Money to move is worked out from income links: one lump sum per pair of wallets per month, with how much is done, the charge, Record move, and Paid another way.
2. **Savings goals** have a target and a date and are followed month by month. Goal money always lives in a savings wallet. Money can come from any income line (a fixed amount or what is left), one-off, or **part of a loan**.
3. **Income lines are their own list**, not items in Income baskets. Kinds: Salary, Business, Freelance, Investment return, Other. **No Borrowed kind**: a loan is a debt, never income.
4. **An investment is an expense.** An investment return line can point to the expense that bought the investment and shows how much has come back.
5. **Drag a payment on the calendar** to change its date or month. A repeating payment asks: Just this one (default) or This and later ones.
6. **No charts on Budget.** Rings and progress bars only, each next to the action it calls for. Reports stay on Insights.
7. **No bottom tab bar on phone** (owner, 11 Dec; replaces the 10 Dec decision to merge the Budget tabs into the bar). Every page has one Menu button and a + button at the bottom. The Menu button opens a menu sheet that holds all navigation, including the Money and Time switch. The Quick actions page goes; + replaces it.
8. **Budget on phone is one Overview page plus a page for each area** (Expenses, Income, Savings, Transfers), not tabs. **Cards are white**; the colour does not change from page to page. Purple is for buttons and rings, amber and green only for status.
9. Forms use the stacked field.

## 1. Shared pieces

### 1.1 Menu button and + button (`src/phone/widgets/BottomActions`, replaces `TabBar` and `BottomNav` on phone)

Shown at the bottom of every phone page that today shows the tab bar, in Money and Time mode. Web and tablet keep their sidebar.

- One row, 16px from each side and 16px above the bottom safe area, gap 10.
- **Menu button:** fills the row, height 56, radius full, fill `action/primary`, shadow `0 8 24` in the primary colour at 25%. **One line of text, no icons:** "Section · Page" in Figtree SemiBold 16, `action/on-primary`, centred, for example "Budget · Overview", "Budget · Expenses", "Payments", "Time · Today". A section without pages shows its name alone. The middle dot is U+00B7, not a dash.
- **+ button:** 56 by 56, round, fill `action/primary`, a white + (no other icon). It opens the add sheet (1.3).
- Content leaves room for the row exactly as it does for the bar today (keep `--bottom-bar-pad`, set to row height plus margins).
- Accessibility: the Menu button is a `button` with `aria-haspopup="dialog"` and an `aria-label` of "Open menu, current page Budget, Overview"; + has `aria-label` "Add".
- Remove `TabBar`, `BottomNav`, the lime mode button and the Quick actions page and route on phone (keep a redirect from the old route to Home). The mode switch moves into the sheet.

### 1.2 Menu sheet (`src/phone/widgets/MenuSheet`, frames N2 and N8)

A bottom sheet over a scrim (`#111827` at 50%), fill `neutral/900`, radius 28 at the top, padding 10/16/28/16, gap 16, grabber 40 by 4. It opens from the Menu button, closes by Close menu, the scrim, a drag down or Escape, and returns focus to the Menu button. Focus is trapped while open. It holds, top to bottom:

1. **Title and mode switch:** "Menu" (SemiBold 20, white) and a segmented Money | Time control (track `neutral/800`, selected segment white with `neutral/900` text). Switching mode changes the sheet's contents at once and, on choosing a place, the app's mode.
2. **Main places**, a 2 by 2 grid of tiles (fill `neutral/800`, radius 16, padding 14, icon 20 white, label SemiBold 14, optional meta 12 at 60%). The current place has a 1.5px `lime/400` outline and its meta in lime.
   - Money: Home, Insights, Budget, Payments (meta: the count due, "3 due").
   - Time: Today (meta "Now" when a block is running), Calendar, Tasks (meta: the late count, "3 late"), Projects.
3. **The pages of the current section** (label in caps, SemiBold 11, 50%, letter spacing 1):
   - Budget pages: Overview, Expenses, Income, Savings, Transfers, each with its icon and its total in IBM Plex Mono at 60% (Overview shows "Everything at once"). The current page has a white 8% fill and a lime dot.
   - Time: Your projects, one row per active project with its colour dot and open task count, sorted by most recently used, at most 5 then "All projects".
   - Sections without pages show nothing here.
4. **More**, chips in rows of three (fill `neutral/800`, Medium 13): Money: Transactions, Wallets, Debts, People, Library, Settings. Time: People, Library, Insights, Scheduling, Areas, Settings.
5. **Close menu** (fills the row, height 56, `action/primary`, white text) and the + button beside it.

If the sheet is taller than the screen it scrolls inside, with the bottom row fixed.

**Detail pages with two views** (a goal's Plan and History, a basket's Items and Activity) put a segmented control at the top of the content instead of the floating tab bar of revision 3; the Menu button stays at the bottom. The view is kept in the URL (`?view=history`). B7, B7b and B4 still show the floating bar; build the segmented control.

### 1.3 Add sheet (to follow)

The + sheet is not designed yet. Until it is, + opens a plain bottom sheet with one row per action, by mode. Money: Add expense, Add income, Move money, New goal, New basket. Time: New task, New event, Block time. Each opens the existing form. Keep it behind one component (`AddSheet`) so the design can replace it.

### 1.4 Budget card (`BudgetCard`, replaces `HeroCard`)

White card: fill `surface`, 1px `border`, radius 24, padding 16, gap 14.
- Top row: label (Figtree 13, muted) and a pill on the right (fill `page`, 1px border, IBM Plex Mono SemiBold 12) with the page's one percentage: "88% planned", "52% paid", "75% received", "36% saved", "64% moved".
- The figure (IBM Plex Mono SemiBold 34, `text/primary`) and one line (Figtree 12, muted).
- A split bar, 10px high, gap 3, radius 3: parts in order of size in `#111827`, `#6B7280`, `#C4C9D2`; what is left (Still to save) in `#E5E7EB`. Use tokens for these four greys (add them as `chart/neutral/1` to `4` if they are missing).
- A key under the bar, two items a row: dot, name (12, muted), amount (Mono SemiBold 12).
- Three stat tiles (fill `page`, radius 12, padding 10; label 11 muted, figure Mono SemiBold 15).

### 1.5 Money row (`MoneyRow`)

Ring 36 (progress, full, or dashed for not started), name (Figtree Medium 15), one line of detail (13, muted), right-aligned amount (Mono SemiBold 15) and caption (12). Caption colours: green done or received, amber short or needs a move, link colour when it points to another feature. Padding 10/0.

**Overflow rule:** each list on a Budget page shows its first 3 rows (Income lines and the Overview's Breakdown: 4), then a "See all N" link row that opens the full list on its own screen, which may scroll. Each Budget page must fit at 375 by 812 above the Menu button with the sample data.

### 1.6 Callout

Subtle fill (`status/warning-subtle`, `success-subtle`, `info-subtle`), title SemiBold 14 and one sentence in the matching foreground, and a primary pill button that hugs its label. Every callout ends in an action.

## 2. Budget (phone N1, N3 to N6, web W1)

Routes: `/budget` (Overview), `/budget/expenses`, `/budget/income`, `/budget/savings`, `/budget/transfers`. Header: title and the month chip; area pages also show Back (to the Overview). No + in the header: the + button does it.

**Overview (N1).** A Budget card: label "Not planned yet in December", pill "88% planned" (planned income / expected income), figure 115,000 (expected income minus everything planned), line "985,000 coming in. 870,000 already has a job.", bar and key Spending 770,000, Savings 100,000 (planned this month), Not planned 115,000; tiles Paid so far 402,000, Next 7 days 208,000, Still to move 186,000. Then **Breakdown**, one Money row per area that opens its page (ring in `action/primary`): Expenses 770,000 "402,000 paid, 368,000 to go", caption "52% paid"; Income 985,000 "740,000 received, 245,000 to come", "75% received"; Savings 570,000 "Emergency fund and New laptop", "of 1,600,000"; Transfers 516,000 "330,000 moved, charges due 612", "186,000 to go". Then the most urgent callout from any area.

**Area pages (N3 to N6).** A Budget card, then the lists:

| Page | Card label, figure, pill | Bar and key | Tiles | Below |
| --- | --- | --- | --- | --- |
| Expenses (N3) | Spending planned for the month, 52% paid | One part per basket | Next 7 days, Overdue, Needs a move | Due next (3 soonest unpaid, link Calendar), then the most urgent callout. Baskets open from the key and from See all |
| Income (N4) | Coming in this month, 75% received | One part per income line | Planned, Not planned, Returns | Income lines (4); callout when any income has no job yet, naming the lines and amounts |
| Savings (N5) | Saved towards goals, 36% saved | One part per goal, then Still to save | This month (planned), Moved, From loans | Goals, the savings wallet |
| Transfers (N6) | Money to move this month, 64% moved | One part per wallet pair | Charges due, Charges paid, Paid other way | Moves (one row per wallet pair), callout for the next move with the cheapest way. Paid another way rows open from the Paid other way tile |

Rules:
- Every figure is exact.
- **Next 7 days:** unpaid payment items due from today to today + 6 days inclusive (9 to 15 Dec in the sample). **Allowances are excluded** (Food's weekly allowance is spending, not a payment due); so are items already paid.
- **Overdue:** unpaid payment items due before today.
- **Needs a move:** the part of unpaid items that can only be paid once a planned move from another wallet is made. Part of an item that waits for income not yet received is not counted here; its row says "waits for money".
- **A move belongs to the month of the items it pays for**, even when it is made earlier (Salary arrives 28 Nov, so the 30 Nov move for December's bills is December's). A recorded transfer carries `forMonth: 'yyyy-mm'` (optional; default: the month of its date) and the planner matches it by `forMonth`. Income received early counts the same way (Salary of 28 Nov is December's received income).
- **Charges due:** the cheapest known way's charge (or the pair's chosen way) for what is left to move. **Charges paid:** fees on recorded moves for this month (by `forMonth`).
- **Paid another way leaves the total.** A move resolved another way (5.3) is no longer money that has to move: it is taken out of "Money to move" and out of the ring, and shown on its own in the Paid other way stat and list. It adds no charge.
- Web W1: keeps its sidebar and layout. No description under the Budget title (house rule from Debts). The four cards across the top are the tabs; following decision 8 they are **white Budget cards in compact form** (not the coloured fills W1 still shows), the selected one with a 2px `action/primary` border, lists on the left (764), **Needs you** on the right (340) with every callout from the four tabs, soonest first, and the transfer charges line. Tablet: the four cards in a 2 by 2 grid, Needs you under the lists.
- Nav badges (Ready to pay count) use `action/primary`, never red. Red is only for destructive actions. Fix this in the shared nav, not just here.

### 2.1 The sample month (fixtures and test 7)

Today is 9 Dec 2026. Wallets: SGC (bank, Salary lands), UBA (another bank, bills paid from it), MTN MoMo (Shop sales land, Food and Shop stock paid from it), Afriland savings (savings wallet, another bank). Fixture rates: the Appendix A table, plus one user rate on SGC, `otherProvider` (direct to another bank) fixed 400, entered when the 30 Nov move was recorded. MTN MoMo to a bank has no default.

- **Income, December:** Salary 600,000 (SGC, received 28 Nov, counts for December); Shop sales 310,000 (MTN MoMo, 10,000 a day for 31 days, 140,000 so far); Client payment 50,000 (UBA, 15 Dec); Treasury bond coupon 25,000 (UBA, 20 Dec, investment return). Expected 985,000; received 740,000; still to come 245,000; ring 75%.
- **What each line pays for:**
  - Salary 600,000: Rent 250,000, Electricity 12,000, Water 8,000, TV subscription 54,000, Phone plan 96,000 (all Monthly bills, paid from UBA, 420,000), Emergency fund 100,000; not planned 80,000.
  - Shop sales 310,000: Shop stock 100,000 and Food 150,000 (both paid from MTN MoMo, no move), Internet 50,000 (paid from UBA); not planned 10,000.
  - Client payment 50,000: Phone plan 50,000 (lands in UBA, no move).
  - Bond coupon 25,000: not planned.
  - Planned 870,000; not planned 115,000.
- **Expenses:** Monthly bills 520,000 from UBA (Rent 250,000 paid 1 Dec; Water 8,000 paid 2 Dec; TV subscription 54,000 paid 3 Dec **by card from SGC**; Internet 50,000 due 12 Dec; Electricity 12,000 due 14 Dec; Phone plan 146,000 due 15 Dec), Food 150,000 (allowance from MTN MoMo, 37,500 a week, 80,000 spent), Shop stock 100,000 (MTN MoMo, 10,000 paid). Planned 770,000; paid 402,000; to go 368,000; ring 52%.
  - Next 7 days 208,000 (Internet 50,000, Electricity 12,000, Phone plan 146,000; Food's allowance excluded). Overdue 0.
  - Needs a move 146,000: Internet 50,000 (from MTN MoMo) and Phone plan's Salary part 96,000 (from SGC). Phone plan's other 50,000 waits for Client payment. Electricity is covered by the 12,000 already in UBA.
- **Savings:** Emergency fund 1,000,000 by May 2027, saved 420,000 (60,000 on 1 Dec, 200,000 from the Afriland loan on 2 Dec, 100,000 on 1 Nov, 60,000 on 1 Oct), 100,000 a month planned from Salary. New laptop 600,000 by Mar 2027, saved 150,000, **nothing planned**. Saved 570,000 of 1,600,000 (36%).
- **Transfers** (every amount is the sum of the items it serves, less what was paid another way):
  - SGC to UBA 366,000: Salary's 420,000 for Monthly bills less TV subscription 54,000, paid another way. 270,000 moved 30 Nov (recorded direct, charge 400, `forMonth` 2026-12); 96,000 to go by 15 Dec; cheapest way through cash, charge 4 (SGC withdrawal 4, UBA deposit free; direct is 400).
  - MTN MoMo to UBA 50,000 for Internet, by 12 Dec, not moved; through cash 604 (MTN withdrawal 1.2% + 4 = 604, UBA deposit free); direct: fee not known.
  - SGC to Afriland savings 100,000 for the Emergency fund, by 30 Dec; 60,000 moved 1 Dec through cash (charge 4); 40,000 to go, through cash, charge 4.
  - To move 516,000; moved 330,000; to go 186,000; ring 64%. Charges due 612 (4 + 604 + 4). Charges paid 404 (400 + 4). Paid another way 54,000 (TV subscription), not in the 516,000.

## 3. Income lines

### 3.1 Data and ids

New collection `users/{uid}/incomeLines/{id}`:

```
interface IncomeLine {
  name: string;
  kind: 'salary' | 'business' | 'freelance' | 'investment_return' | 'other';
  mode: 'lump_sum' | 'trickle';
  amount: number;                 // per occurrence, or per month for trickle
  trickleEvery?: 'day' | 'week';
  trickleAmount?: number;
  cadence?: BasketCadence;
  expectedOn?: Timestamp;
  walletId: string;
  linkedExpenseId?: string;       // investment_return only
  legacyBucketId?: string;        // the Income basket it came from
  archived?: boolean;
}
```

- **Every migrated line keeps its id**: the document id in `incomeLines` is the old basket item id. So every existing `funding: [{ lineId }]` (17 files), `fundingFor`, `incomeLedger`, `usePlannedTransfers` and planned debts' `incomeLineId` keep working unchanged.
- Add one resolver, `getIncomeLine(lineId)`, that reads `incomeLines` first and falls back to the legacy basket item. Replace direct reads of Income basket items with it (report each place). `incomeBucketId` on planned debts becomes unused: keep it readable, stop writing it.
- Migration (one-off, with a dry run that reports counts first): copy each Income basket item to `incomeLines` with the same id. Kind: `earned` becomes `salary` when the name contains salary or pay, otherwise `other`; `other` stays `other`; **`debt_financing` is not copied** (see 3.3). After the owner confirms, archive the Income baskets (hidden, not deleted).
- Rules: owner-only read and write, like `buckets`.

### 3.2 Screens

- **B6 New income:** name, kind chips (Salary, Investment return, Business, Freelance, Other) with "Borrowed money is not income. Add loans in Debts.", amount, Once or Repeats, All at once or Bit by bit, expected date, lands in. Investment return shows **Comes back from an expense** (pick one recorded, or record it now) and the expected return in exact figures.
- **B11 Income line, lump sum** (Salary): received date and wallet, kind and cadence, What it pays for (a bar per use, an amber Not planned yet row), next occurrence, Edit and Plan the rest.
- **B12 Investment return:** the linked investment expense, returned so far against invested, coupons received, history, Mark received.
- **B13 Trickle** (Shop sales): so far of planned, a pace card (day of month, bar, planned by today, ahead or behind by), what it pays for, last days, Add sale and Edit plan.

Logic: `incomeProgress(line, month, transactions)` returns received, expected, plannedByToday (trickle: `trickleAmount x days elapsed`), aheadBy. `returnsFor(line)` sums returns against the linked expense.

### 3.3 Loans and what they pay for

A loan's money is never an income line. Instead a funding entry can point to a debt:

```
funding?: ({ lineId: string; amount: number | null } | { debtId: string; amount: number | null })[]
```

- **Planning a debt no longer creates an income line.** `createPlannedDebt` stops creating a `debt_financing` line and stops requiring `incomeBucketId`; it stores only the debt. `incomeLineId` and `incomeBucketId` stay readable on old debts and are not written for new ones.
- **The money arriving** is recorded on the debt, as today's disbursement: a transaction of type `borrowing` with `debtId`, into the debt's receiving wallet (`debt.walletId`). It is never income: `incomeLedger`, `incomeProgress` and every income total skip type `borrowing`. Before it arrives, items it pays for show "waits for the loan".
- **"Pays for"** (Debts build, 9 Dec) writes `{ debtId, amount }` entries on each item it pays for, and on goals as a `loan` source (4.1).
- **One helper reads both kinds:** `fundingSource(entry)` in `src/logic/funding.ts` returns `{ kind: 'income' | 'debt', id, walletId, arrived, arrivedOn }` (income: `getIncomeLine` and its wallet; debt: the debt, its receiving wallet and its disbursement). **Every reader of `entry.lineId` switches to it:** `fundingFor`, `fundingView`, `incomeLedger`, `plannedTransfers`, `suggestFunding`, and any other found by searching for `lineId` (report the list). A reader that only makes sense for income (`incomeLedger`) skips debt entries explicitly. The transfer planner uses `walletId` as the "from" wallet for both kinds.
- Migration (dry run first): for each `debt_financing` line linked to a debt (a planned debt's `incomeLineId`), rewrite item funding entries from `{ lineId }` to `{ debtId }` with the same amount, and mark the line archived. Lines not linked to any debt are listed for the owner to link or delete.
- Budget's Income page never counts loans. The Savings page shows loan money sent to goals as "From loans".

## 4. Savings goals

### 4.1 Data

```
users/{uid}/goals/{id}: {
  name, target, targetDate: Timestamp, walletId,          // a savings wallet
  sources: { type: 'income' | 'loan' | 'one_off', incomeLineId?, debtId?, amount?: number, mode?: 'fixed' | 'left_over' }[],
  legacyBucketId?: string, createdAt, archived?
}
```

Contributions are transfers into the goal's wallet tagged `goalId`. Rules: owner-only.

**Existing savings:** Savings baskets with `targetAmount` and `deadline`, and wallets with `lockedAmount`, are offered once as goals ("Turn 2 savings baskets into goals?", listing them), never converted without confirming. A converted basket's items stop being planned spending; their planned amounts become the goal's monthly source. If the basket's wallet is not a savings wallet, the user picks or creates one before converting.

### 4.2 Rules

- Saved = contributions tagged to the goal. Left = target minus saved. Months left = whole months to the target date, this month included (Dec to May is 6).
- **Needed a month** = Left / months left, rounded **up** to the currency's saving step: XAF 1,000; EUR, USD and GBP 1. This is the amount to set aside, not an estimate; the label says "Needed a month". Emergency fund: 580,000 over 6 is 96,667, shown as 97,000. A 15,000 goal over 4 months shows 4,000.
- On track when the planned monthly amount is at least Needed a month; the callout then says what the plan reaches ("Keep 100,000 a month and you reach 1,000,000 with 20,000 to spare"). Otherwise "Behind by X a month". **Nothing planned** when there is no source ("It needs 113,000 a month to reach 600,000 by Mar 2027", with Plan it).
- A goal's wallet must be a savings wallet: "Goals live in a savings wallet. Pick one or create one."

### 4.3 Screens

B7 Goal (Plan tab), B7b (History tab), B8 New goal, B14 Add money (sheet), as drawn. In B14, **Part of a loan** opens a picker of loans in Debts and records the disbursement (or part of it) as a transfer into the goal's wallet tagged with `goalId` and `debtId`. On the debt it shows under "Where the money went". It never counts as income.

**Plan a transfer** (9 Dec) is retired: remove its entry points. Existing planned transfers made with it are converted: one into a savings wallet becomes a goal source (`loan` when it came from a debt, otherwise `one_off`); any other becomes a recorded or planned move (5.1). Report the counts.

## 5. Money to move, payments and the calendar

### 5.1 Extend what exists, do not add a second model

We already have per-wallet fees (`viewmodels/walletFees.ts`, `feeFor`, 23 Nov) and planned transfers from income links (`plannedTransfers`, `usePlannedTransfers`, Payments' "Transfers to make", 2 Dec). **Extend both in place**:

1. `walletFees.ts`: extend the band and schedule model as in Appendix A (percent plus fixed, rates by kind of move, limits, provider and the Cameroon table). Old `feeSchedule` records keep reading as before. `feeFor` keeps its name and gains the `(from, to, amount, type)` form; old call sites keep working.
2. `plannedTransfers`: change the grouping to **one move per pair of wallets per month** (listing the items it serves), add `waysToMove` and the chosen way's charge, subtract recorded moves and move resolutions (5.3). Keep `usePlannedTransfers` as the hook; Payments' "Transfers to make" and Budget's Transfers page both read it.
3. Transfer baskets: hide them in the UI; read their items as recorded moves for their month (report how many). Nothing is deleted.

### 5.2 Move detail (B2) and record (B15)

B2: teal hero (amount, by date, which item it is for, pills), Ways to move it (choice cards with each way's total charge, Cheapest tag on the cheapest known way), From and After the move, then Paid another way and Record move. B15: amount, way, date, charge paid ("Forecast was 604. Dreda learns from what you enter."), and the month it is for when the date is in another month; saving offers to update the wallet's rates (Appendix A, A5).

### 5.3 Paid another way (B3)

In the sample: TV subscription, 54,000, paid by card straight from SGC. Choices: paid straight from the wallet the money was already in; paid with cash; moved from another wallet; not needed this month; and the amount. Stored as `users/{uid}/moveResolutions/{id}`: `{ fromWalletId, toWalletId, month, how, amount, itemIds?, at }` (owner-only rules). **Resolved amounts are removed from the money to move** (section 2) and add no charge.

### 5.4 Items, baskets and the calendar

- B5 Item detail, B4 Basket detail (Items and Activity), B16 New item, B17 New basket, as drawn. B17's Funded by shows the income line, what is not planned on it, and "Lands in SGC, so Dreda adds a move to UBA" when the wallets differ.
- **B9 calendar drag, B10 ask:** long press (phone) or drag (web). Use the existing `monthOverrides[yyyy-mm].dueDate` for Just this one, and the series' due day (from that month onwards, via `planHistory`) for This and later ones. **No new override field.** Dropping into another month moves that occurrence to the other month's budget, and the sheet says so first. If the target month already has that item's own payment, the sheet says "January will then have two Phone plan payments" and both stay. Escape or dropping back cancels.

## 6. Tests

1. `incomeProgress`: 10,000 a day on day 9 gives plannedByToday 90,000; 140,000 received gives aheadBy 50,000; a December plan of 10,000 a day is 310,000.
2. `returnsFor`: 25,000 against a 500,000 bond is 5%; after a second coupon 10%.
3. Goal maths: target 1,000,000, saved 420,000, target May 2027 on 9 Dec 2026 gives 6 months and Needed a month 97,000; with 100,000 planned, "20,000 to spare". New laptop (450,000 left, Mar 2027, 4 months) needs 113,000 and has nothing planned. A 15,000 goal over 4 months needs 4,000.
4. A savings goal refuses a non-savings wallet.
5. Loans: planning a debt creates no income line; its disbursement (type `borrowing`, `debtId`) is in no income total; pays-for writes `{ debtId }` entries; `fundingSource` resolves both kinds and the planner moves money from the debt's wallet; a loan sent to a goal shows on the goal and the debt. Every reader in 3.3 has a test with a debt entry.
6. Migrated income lines keep their ids: every `funding` entry and planned debt `incomeLineId` resolves through `getIncomeLine` before and after the migration.
7. The sample month (2.1) gives exactly the figures on the screens: Expenses 770,000 planned, 402,000 paid, 368,000 to go, 52%, next 7 days 208,000 (no allowance), overdue 0, needs a move 146,000; Income 985,000 expected, 740,000 received, 245,000 to come, 75%, planned 870,000, not planned 115,000; Savings 570,000 of 1,600,000, 36%; Transfers 516,000 to move (366,000 + 50,000 + 100,000), 330,000 moved, 64%, charges due 612, paid 404, paid another way 54,000 (not in the 516,000). The 30 Nov move counts for December through `forMonth`. Every charge is computed by `feeFor` and `waysToMove` from the fixture rates, never typed into the fixture.
8. Dragging with Just this one writes `monthOverrides` for that month only; This and later ones changes the due day from that month on.
9. No text in the money screens contains "about", "~" or "around" (a test over the copy files).
10. On phone no page renders a tab bar; every page renders one Menu button and one + button, and the Menu button's text is the current section and page on one line. The menu sheet shows the Money or Time contents for the chosen mode, marks the current place and page, traps focus and returns it on close. Each Budget page has its own route and survives a reload.
11. Old `feeSchedule` records give the same fee as before (Appendix A tests too).
12. Next 7 days includes an item due today + 6 and excludes today + 7 and every allowance.

## 7. Report back

After each phase: files changed, new collections, fields and rules (and that the rules are deployed), migration counts (income lines copied, debt financing lines rewritten to `debtId` or left for the owner, transfer basket items read as moves, Plan a transfer records converted, savings baskets and locked amounts offered as goals), and screenshots at 375 and 1440 next to the PNGs.

## 8. Defaults for the owner to confirm

1. Needed a month rounds up to the currency's saving step (XAF 1,000).
2. Each Budget page has its own route; the menu sheet lists them.
3. Investment returns count as income in Budget totals; the investment itself stays an expense.
4. Moves are grouped per pair of wallets per month.
5. Transfer basket items become recorded moves; Income baskets are archived, not deleted.
6. Paid another way takes the amount out of the money to move.
7. A move belongs to the month of the items it pays for (`forMonth`).
8. A move above a wallet's daily limit is spread over days (A2) rather than only warned about.
9. The + button opens a plain list of add actions (1.3) until its sheet is designed.
10. The current place in the menu sheet is marked with a lime outline; say if it should be purple.
11. Time mode's project list in the menu sheet shows the 5 most recently used active projects, then All projects.

## 9. Changes for the reviewer

### Revision 4 (owner, 11 Dec)

| Change | Where |
| --- | --- |
| Bottom tab bar removed on phone; Menu button and + button on every page | 1.1 |
| Menu sheet with the Money and Time switch, main places, section pages and More | 1.2 |
| Quick actions page removed; + opens an add sheet (design to follow) | 1.1, 1.3 |
| Floating tab bar dropped; two-view detail pages use a segmented control | 1.2 |
| Budget is an Overview page plus four area pages, each with its own route | 2 |
| Coloured hero cards replaced by white Budget cards | 1.4, 2 |
| Test 10 rewritten | 6 |
| Built in two phases instead of five: navigation and the engine, then every money screen | Build order table at the top |

### Revision 3 (review of revision 2)

| Review point | Answer |
| --- | --- |
| 1. Moves do not follow from the plans | Sample rebuilt (2.1): each move is the sum of the items it serves less what was paid another way. SGC to UBA 366,000 = 420,000 less TV 54,000. Food is funded by Shop sales and paid from MTN MoMo, so it needs no move. |
| 1. Which month an early move belongs to | The month of the items it pays for, stored as `forMonth` (section 2). |
| 1. Needs money ignored Phone plan | Now Needs a move 146,000: Internet 50,000 and Phone plan's Salary part 96,000; the Client payment part waits for money. |
| 1. Due this week | Now Next 7 days: today to today + 6, payments only, allowances excluded (section 2, test 12). |
| 2. Charges not from Appendix A | Every charge recomputed from A3 plus one stated user rate (SGC direct 400): 604, 4, 4; charges due 612, paid 404. Test 7 computes them, never types them. |
| 3. Loans half settled | 3.3: no income line on planning; disbursement is `borrowing` with `debtId`; pays-for writes `{ debtId }`; `fundingSource` used by every `lineId` reader, listed. |
| 4. 900,000 over the daily limit | Spread over days (A2, A6). |
| 5. House icon on Money tabs | Menu icon (1.1); screens redrawn. |
| Lime button icon | Keeps the clock; screens redrawn with the clock. |
| Allowances in the 7-day figure | Excluded, stated. |
| "Approximate" | Data flag only; settings text is "Check with your provider". |
| settings/moves rule | Covered by the existing `settings/{docId}` rule. |

### Revision 2 (review of revision 1)

| Review point | Answer |
| --- | --- |
| Missing briefs | No longer needed: Appendix A carries the fee and moves spec. The income plans brief's section 1 (funding links) is already built and is used as is. Figcraft path given above. |
| Part A partly built | Extend `walletFees.ts` and `plannedTransfers` in place (5.1). |
| Income lines and links | Same ids, a resolver, no rewrite of funding (3.1). |
| Loans | Funding entries can point to a debt (3.3). |
| Plan a transfer | Retired and converted (4.3). |
| Two bottom bars | Page tabs merge into the app bar on Budget (1.1). |
| Emergency fund months | Target date is May 2027 (6 months); rounding is per currency step, 97,000. |
| New laptop | Nothing planned; needs 113,000 a month. |
| Expenses total | 770,000. |
| Transfers ring and Paid another way | Resolved amounts leave the total (section 2, 5.3). |
| Shop sales plan | 310,000 (10,000 a day for 31 days). |
| Existing savings baskets | Offered as goals (4.1). |
| Rules | Listed per collection; deploy with each phase. |
| Calendar field | Use `monthOverrides`; collision rule added (5.4). |
| Overflow | First 3 rows plus See all (1.5). |
| Phase order | 1, 3, 4, 5, then 2. |
| W1 description and red badge | Description removed; badges use `action/primary`. |

Also changed in the screens: Internet is due 12 Dec and Electricity 14 Dec (they were shown as upcoming on dates already past), Internet is funded by Shop sales (which lands in MTN MoMo, hence the MoMo to UBA move), and the Income callout names every line with money not yet planned.

---

## Appendix A: fees and ways to move (from the 7 December transfers brief, Part A)

### A1. The idea

When the income paying for an item lands in a different wallet from the one the item is paid from, money has to move. Dreda plans the move, picks the cheapest way (direct transfer, or cash out then deposit), and shows the charge while planning. Example: 210,000 from a bank to MTN MoMo: direct 2.38% = 4,998; through cash 4 (ATM levy) + 0 (deposits free) = 4. Dreda picks through cash and shows "Saves 4,994".

### A2. The fee model (extends `walletFees.ts`)

```
interface FeeBand {
  min: number;
  max: number | null;     // exclusive; null = and above
  percent?: number;       // 1.2 means 1.2%
  fixed?: number;         // FCFA on top
  // old records: { fee, kind } read as percent or fixed
}

feeRates?: {
  provider: 'mtn_momo' | 'orange_money' | 'bank' | 'cash' | 'other';
  bankName?: string;
  source: 'dreda' | 'user';
  tableVersion?: string;
  withdrawal?: FeeBand[]; deposit?: FeeBand[];
  sameProvider?: FeeBand[]; otherProvider?: FeeBand[];
  toBank?: FeeBand[]; toMobile?: FeeBand[]; payment?: FeeBand[];
  limits?: { withdrawalPerOp?: number; transferPerOp?: number; withdrawalPerDay?: number; transferPerDay?: number };
  updatedAt?: Timestamp;
}
```

- Fee in a band: `amount x percent / 100 + fixed`, rounded to the franc. A missing list means no default (ask once); an empty list means free.
- Old `feeSchedule` reads as `withdrawal` and `sameProvider` until the wallet is next saved.
- `moveKind(from, to, type)`: withdrawal, deposit, sameProvider, toBank, toMobile, otherProvider, payment. Two bank wallets are the same provider only when `bankName` matches.
- `feeFor(from, to, amount, type)` returns `{ fee, operations, days, known }`: above a per-operation limit, split into the fewest equal operations and add each fee.
- **Daily limits spread a move over days.** When the amount is above the per-day limit for that kind, the operations are spread over the fewest consecutive days that keep each day within the limit (`days`). The planner starts the move early enough to finish by its date, its row says "Over 2 days", and B2 lists the operations by day. A move that cannot finish by its date even so shows "Start by 10 Dec" in amber. Never only a warning.

### A3. Built-in Cameroon table (`src/shared/fees/cameroonRates.ts`, version `2026-12-07`)

| Provider | Kind | Bands | Confidence |
| --- | --- | --- | --- |
| MTN MoMo | Withdrawal | 100 to 4,166: 54. 4,167 to 333,332: 1.2% + 4. 333,333 and above: 4,004 | published |
| MTN MoMo | Deposit, payment | free | published |
| MTN MoMo | Same provider | 0.2% + 4 | published |
| MTN MoMo | Limits | withdrawal 500,000 per op, 750,000 per day; transfer 1,000,000 per op, 1,500,000 per day | published |
| Orange Money | Withdrawal | 0 to 3,333: 54. 3,334 to 266,666: 1.5% + 4. 266,667 and above: 4,004 | published |
| Orange Money | Deposit, payment | free | published |
| Orange Money | Same provider | 1.2% + 4 | approximate (label it so in settings) |
| Orange Money | To bank | 2.38% | approximate |
| Bank | Withdrawal at own bank | 4 | approximate |
| Bank | Deposit | free | approximate |
| Bank | Same bank | 4 | approximate |
| Bank | To mobile | 2.38% | approximate |
| Bank | Card payment | 4 | approximate |
| Cash | everything | free, no limits | |

Other provider and another bank: no default, so a move between two different banks, or from MTN MoMo to a bank, has no known direct fee until the user enters one. "Approximate" is a data confidence flag only; the word is never shown. Wallet settings show such a rate with "Check with your provider", and no figure is ever shown with "about". Sources go in a comment at the top of the file: MTN and Orange grids (Oct 2026), BEAC limits (21 Jan 2016), finance law 2022 (0.2% transfer tax, not on bank transfers), finance law 2025 and the Minister of Finance's letter of 2 Jul 2025 (4 FCFA levy).

### A4. Ways to move

`waysToMove(from, to, amount, wallets)` returns Direct and Through cash with their total charges, cheapest known first; a way with an unknown fee is listed as "Fee not known" and never chosen over a known one; ties go to Direct. Per wallet pair the user can set Cheapest (default), Always direct or Always through cash (`users/{uid}/settings/moves`; the existing `settings/{docId}` rule already covers it, so no new rule). Planned charges count against the income the money comes from; fees are added on top so the full amount arrives.

### A5. Where it shows

- Budget Transfers page and B2, as drawn; the same rows on the basket and income line pages.
- Payments: Moves to make, once the funding income has arrived. Direct opens Add transaction as a Transfer, prefilled. Through cash shows two steps with ticks (withdraw, deposit), each prefilled.
- Add transaction: the Fees row fills from `feeFor` with its source under it, always editable. Changing it offers once "Use 1,250 for MTN withdrawals of this size from now on?" (at most once a week per wallet and kind). No default: "Enter it once and Dreda will remember it."
- Wallets: a Provider field on create fills the rates; existing wallets get one offer to apply defaults, never without confirming; Edit wallet has a Fees section per kind with the bands, limits, "Dreda default" or "Your rates", Reset, and a small calculator.

### A6. Tests

MTN withdrawals: 3,000 is 54; 10,000 is 124; 100,000 is 1,204; 400,000 is 4,004; a 20,000 MoMo to MoMo transfer is 44. A 900,000 MoMo withdrawal is two operations of 450,000 on two consecutive days (per-day limit 750,000), fee 8,008, `days` 2. A 600,000 withdrawal is two operations of 300,000 on one day. Orange: 10,000 withdrawal 154; 300,000 is 4,004. Bank to MoMo 210,000: through cash (4) beats direct (4,998). Always direct on a pair is remembered.

## Screen index

| Frame | File |
| --- | --- |
| N1 Budget overview, N3 to N6 Budget pages | phone-v4-menu-sheet/N1-budget-overview.png, N3-budget-expenses.png, N4-budget-income.png, N5-budget-savings.png, N6-budget-transfers.png |
| N2 Menu sheet (Money), N7 Today with the Menu button, N8 Menu sheet (Time) | phone-v4-menu-sheet/N2-menu-sheet-money.png, N7-time-today.png, N8-menu-sheet-time.png |
| Not to be built: B1a to B1d (v2 Budget tabs), v3 experiment | phone/B1a to B1d, phone-v3-experiment/ |
| B2 Move detail, B15 Record a move, B3 Paid another way | phone/B2-move-detail.png, B15-record-move-sheet.png, B3-paid-another-way.png |
| B4 Basket detail, B5 Item detail, B16 New item, B17 New basket | phone/B4-basket-detail-items.png, B5-item-detail.png, B16-new-item.png, B17-new-basket.png |
| B6 New income, B11 Salary, B12 Investment return, B13 Trickle | phone/B6-new-income.png, B11-income-salary.png, B12-income-investment-return.png, B13-income-trickle.png |
| B7, B7b Goal, B8 New goal, B14 Add money | phone/B7-goal-plan-tab.png, B7b-goal-history-tab.png, B8-new-goal.png, B14-add-money-sheet.png |
| B9 Calendar dragging, B10 Move a payment | phone/B9-calendar-dragging.png, B10-move-payment-ask.png |
| W1 Budget, web | web/W1-budget-expenses-tab.png |
