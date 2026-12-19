# Dreda Insights: what to show and how (plan, 13 December 2026)

A plan for the Insights pages in Money and Time, written before any design. It lists the data the app stores, what Insights shows today, why it feels messy, and a shorter, fixed list of cards, each answering one question with one simple chart. Nothing here is built or drawn yet.

## 1. The data the app has

Everything lives under `users/{uid}/` in Firestore. Only the tables that can feed Insights are listed.

### Money

| Table | What a row is | Fields that matter for Insights | Questions it can answer |
| --- | --- | --- | --- |
| `transactions` | Money in or out of a wallet | date, amount, direction, type, category, wallet, `bucketItem` (which planned item it paid), `incomeLineId`, `incomeSubtype` (marks loan money), `forMonth`, `isDebtRepayment`, `excluded` | What came in and went out, on what, when; planned or unplanned; earned or borrowed |
| `transfers` | Money moved between your own wallets | from, to, amount, `charges`, `goalId`, `debtId`, `forMonth` | What it cost to move money; money set aside for goals |
| `accounts` (wallets) | A bank, mobile money or cash wallet | type, current balance, locked amount, savings flag, fee rates | What you hold and where |
| `goals` (baskets) and their line items | Planned spending, in baskets with items | basket type, cadence, item amount, due date, `monthOverrides`, `funding`, completed, actual amount, payments | What was planned against what happened |
| `incomeLines` | An expected source of income | kind (salary, business, freelance, investment return, other), amount, trickle pace, expected date, wallet | Did income arrive as expected |
| `savingsGoals` | A target with a date in a savings wallet | target, target date, sources, already saved | Are savings on track |
| `debts` and their `repayments` | Money you owe or are owed | principal, balance, direction, payment plan, repayments (interest and principal split) | Is debt going down; when will it be cleared |
| `overspendJustifications` | Your explanation of an overspend | amount, reason, awareness, avoidability | Why plans were broken, and whether it could have been avoided |
| `reconciliations` | A balance check against the bank | reported balances, ledger balances, total gap, unaccounted before and after | How much money goes untracked, and in which wallet |
| `moveResolutions` | A planned move that was paid another way | how, amount | How often plans for moving money are bypassed |

### Time

| Table | What a row is | Fields that matter for Insights | Questions it can answer |
| --- | --- | --- | --- |
| `tasks` | A piece of work | type, priority, project, area, due date, start time, `completedAt`, `rescheduleCount`, `originalDueDate`, `estimateHours`, `actualMinutes`, `statusLog`, `quadrant` | Where time went, what got done, what slipped |
| `calendarEvents` | A meeting or event from Google or a booking | start, end, kind (meeting or event), `blocksTime`, linked task or project | How much time meetings take |
| `projects` | A body of work | area, status, start and end dates, `originalEndDate`, `rescheduleCount`, milestones | Are projects on schedule |
| `areas` | A part of life (work, health and so on) | `weeklyHoursTarget` | Is time balanced against your targets |
| `weekPriorities` | Your top three for a week | rank, status | Did you do what you said mattered |
| `settings/insights` | Your working hours and capacity | capacity hours, work start and end, weekday hours | What a full day or week looks like |

Time spent is worked out, not stored: from tasks with a start time and duration (or `actualMinutes`) and from calendar events that block time. Each block is typed as deep work, meetings, to-dos or other.

## 2. What Insights shows today, and why it is messy

**Pages.** Insights is spread over five pages:
- Money Insights (`/statistics`), with the verdict, "Worth doing now", "Is it getting better?" and Accountability at the top.
- The Time dashboard (`/projects/insights`).
- Basket analytics (`/baskets/analytics`).
- Project analytics (`/projects/analytics`).
- One insights page per project (`/projects/insights/[id]`).

**Cards.** There are 18 Money card types and 13 Time card types, and the set changes with the period chosen. A Money month alone shows 16 cards in 8 sections; a Time month shows 12 cards in 6.

**Why it feels messy**
1. **The same question is answered several times.**
   - "How did income and spending compare?" is answered by Income each period, Money in and out, Where income and spending are heading, the balance waterfall and the income Sankey.
   - "Where did time go?" is answered by the donut, Time by project, the project treemap and Life balance.
2. **Too many chart forms.** About 20 forms: Sankey, waterfall, treemap, box plot, radar, Gantt, histogram, heat grid, calendar, donut, plus bars and lines. Each card needs reading lessons of its own.
3. **The page changes with the period.** Day, week, month, quarter, year and all show different cards in a different order, so nothing is where you left it.
4. **Cards describe but do not conclude.** Many have no sentence saying what the chart means, and few lead to an action.
5. **Accuracy is split.** Untracked money takes three cards (each period, as a share, by wallet).

## 3. Rules for the new Insights

1. **One page per mode.** Money Insights and Time Insights, both reached from the menu sheet. The basket, project analytics and per-project insights pages go: their one useful card moves to the page of the thing itself (see section 6).
2. **A fixed list of cards.** The same cards, in the same order, whatever the period. A card with no data shows a one-line empty state rather than disappearing.
3. **Every card answers one question,** written as its title: "Did I spend less than I earned?", not "Money in and out".
4. **Every card has the same four parts:**
   - the question;
   - one headline figure with its change against the previous period;
   - one simple chart;
   - one sentence saying what it means, and at most one action link.
5. **Five chart forms only:**

| Form | Used for | Example |
| --- | --- | --- |
| Number with change | A headline total | "Spent 402,000, 8% less than November" |
| Line | One or two amounts over time | Debt left to repay, month by month |
| Columns | Comparing periods, or parts of a whole over time (stacked) | Planned and unplanned spending per month |
| Horizontal bars | Comparing things at one moment, sorted, at most 6 plus "Other" | Spending by basket |
| Progress bar against a target | Actual against plan or target | Monthly bills: 312,000 paid of 520,000 |

One exception is allowed in Time: a small heat grid (weekday by hour) for "When do you work?", because no other form answers it well.

**Dropped forms:** pie and donut, treemap, Sankey, waterfall, box plot, radar, Gantt, histogram and the year calendar.

6. **One period control:** Week, Month (default), Quarter, Year. "All time" and "Day" go: the day view belongs on Home and Today. Comparisons are always against the previous period of the same length.
7. **Same colours everywhere:** black and greys for parts (as on the Budget card), purple for the figure that matters, green and amber only for good and bad status, red only for overdue.

## 4. Money Insights: 9 cards

The sentences are illustrative. Where the December sample month from the money planning brief has the figure, they use it; the rest (Food up 12%, the debt and untracked figures, the Time examples) are made up to show the tone.

| # | Section | Question (card title) | Headline | Chart | Data | Example sentence and action |
| --- | --- | --- | --- | --- | --- | --- |
| M1 | Overview | How did this month go? | Earned, spent, saved, left over: four figures with change | Number with change (4 tiles) | transactions (earned leaves out loan money), transfers to savings wallets | "You earned 740,000 and spent 402,000 so far. 100,000 went to savings." |
| M2 | Overview | Am I spending less than I earn? | Left over this period | Columns: earned and spent per period for the last 6, with a line for what was left | transactions | "You have spent less than you earned in 5 of the last 6 months." |
| M3 | Spending | Where did the money go? | Biggest basket and its share | Horizontal bars by basket, top 6 plus Other, with change against last period | transactions linked to baskets | "Monthly bills took 67%. Food is up 12% on November." Action: open the basket |
| M4 | Spending | Did I stick to the plan? | Spent against planned | Progress bar per basket, sorted with the furthest over first | baskets, line items, `bucketItem` links | "2 baskets are over plan: Food by 18,000." Action: Explain the overspend |
| M5 | Spending | How much was unplanned? | Unplanned spending and its share of all spending | Stacked columns per period: planned and unplanned | transactions without a planned item (`no_budget`, `over_plan`, `added_after`) | "12% of spending was unplanned, mostly Transport, mostly on Saturdays." |
| M6 | Income | Did my income arrive as expected? | Received against expected | Progress bar per income line; a trickle line also shows its pace | incomeLines, transactions | "Shop sales are 50,000 ahead of pace. Client payment is due 15 Dec." Action: Plan the 115,000 not planned |
| M7 | Savings and debt | Are my savings on track? | Saved against all targets | Progress bar per goal with its target date and "on track" or "behind" | savingsGoals, transfers | "Emergency fund is on track for May 2027. New laptop has nothing planned." Action: Plan it |
| M8 | Savings and debt | Is my debt going down? | Left to repay and change | Line: owed at the end of each period, dashed ahead to the payoff date; a second line if others owe you | debts, repayments | "You owe 320,000, down 80,000 since August. Cleared in March at this pace." |
| M9 | Accuracy | Am I keeping track of my money? | Untracked this period, and the wallet that loses most | Columns: untracked per period (missing below the line, found above) | reconciliations | "4,500 went missing in MTN MoMo. Last checked 3 Dec." Action: Check balances |

**Folded into other cards rather than given their own:**
- Transfer charges are a line under M1 ("Charges paid: 404").
- Loans received appear in M1 as "Borrowed", never in income.
- The forecast becomes the dashed part of M2 and M8 rather than a separate card.
- Overspend reasons go in M4's detail, not a card of their own.

**Old to new (Money)**

| Old card | Becomes |
| --- | --- |
| Overview: verdict, Worth doing now, Is it getting better?, Accountability | M1 (verdict as its sentence), actions on each card, M2 |
| Income each period, Money in and out, Where income and spending are heading | M2 |
| How your balance changed (waterfall), Where the income went (Sankey) | Dropped; M1 and M3 answer them |
| Planned against actual | M4 |
| How much you spend in a month (box plot) | Dropped |
| What unplanned spending went on (treemap), Which days and When unplanned spending happens | M5 (the day pattern becomes its sentence) |
| Savings | M7 |
| Debt over time | M8 |
| Your position ahead (forecast) | Dashed part of M2 and M8 |
| Untracked each period, as a share, by wallet | M9 |
| Spending through the day, Today's transactions | Dropped from Insights (Home shows today) |

## 5. Time Insights: 7 cards

| # | Section | Question (card title) | Headline | Chart | Data | Example sentence and action |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | Overview | How did this week go? | Hours worked, deep work hours, tasks done, done on time: four figures with change | Number with change (4 tiles) | tasks, calendarEvents | "32 hours, 14 of them deep work. 18 tasks done, 15 on time." |
| T2 | Overview | How much do I work, and on what kind of work? | Hours against capacity | Stacked columns per day (week) or per week (month, quarter, year): deep work, meetings, to-dos, other, with a capacity line | time blocks, settings/insights | "Meetings took 9 hours, the most in a month." |
| T3 | Balance | Is my time going where I want it? | Areas on target | Progress bar per area against its weekly target | time blocks by area, areas | "Health got 2 of its 4 target hours." Action: Block time |
| T4 | Projects | Which projects get my time? | Biggest project and its share | Horizontal bars by project, top 6 plus Other | time blocks by project | "Dreda took 41% of tracked time." Action: open the project |
| T5 | Reliability | Do I finish what I plan, when I plan it? | Done on time as a share | Stacked columns per period: on time, late, moved, still open | tasks (`completedAt`, `dueDate`, `originalDueDate`, `rescheduleCount`) | "3 tasks moved more than twice this week." Action: Review them |
| T6 | Reliability | Are my estimates right? | Actual against estimated hours | Progress bar per project: estimated hours with actual on top | tasks with `estimateHours` and tracked time | "Work took 30% longer than estimated, mostly in Dreda." |
| T7 | Patterns | When do I do my best work? | Hour with most deep work | Heat grid: weekday by hour, deep work only | time blocks | "Most deep work happens 9:00 to 11:00 on weekdays." Action: Protect that time |

**Week priorities.** These show as a line under T5 ("2 of 3 week priorities done"), not as a card.

**Old to new (Time)**

| Old card | Becomes |
| --- | --- |
| Hours each period, Where the hours went (donut) | T2 |
| Life balance (radar) | T3 |
| Time by project, Where all your hours went (treemap) | T4 |
| Planned against actual | T6 |
| When you work (heat grid), Every day (calendar) | T7 |
| How long you stay focused (histogram), box plot | Dropped; T7's sentence can mention block length |
| Project timeline (Gantt) | Moves to the Projects page as each project's status |
| Your day so far (dayline) | Today page, not Insights |
| Trend | T2 (its columns show the trend) |

## 6. Where the removed pages' content goes

| Page today | Goes to |
| --- | --- |
| Basket analytics | M3 and M4 on Money Insights, and a "This basket over time" columns card on the basket's own page |
| Project analytics and per-project insights | T4 and T6 on Time Insights, and a health line on the project page (on track, behind, or late against its end date, with hours spent) |
| `/statistics/breakdown` | Keeps redirecting to Money Insights |

## 7. Layout

- **Phone:** one column. A sticky period control at the top. Cards in the order above, with section labels (Overview, Spending, Income, Savings and debt, Accuracy). Charts are at most 180px high.
- **Web:** two columns. Overview cards span the width, and the rest pair up (M3 with M4, M6 with M7, M8 with M9). The menu sheet on phone and the sidebar on web lead to Insights.

## 8. Data gaps to know about

1. **Time tracked depends on start times.** A task done without a start time or `actualMinutes` adds no hours. T2 to T4 and T6 will under-count until tasks are time-blocked. T1 should say how many done tasks had no time recorded.
2. **Unplanned spending depends on links.** M5 needs each payment linked to its planned item (`bucketItem`). Unlinked payments count as unplanned. The import flow should keep linking.
3. **Untracked money needs reconciliations.** Without a balance check in the period, M9 shows "Not checked this month" with a Check balances action.
4. **Estimates are optional.** T6 only uses tasks with an estimate, and says how many it used.
5. **Categories and baskets overlap.** Insights groups spending by basket, the planning unit now. Categories remain for tagging and filtering only.

## 9. Decisions needed before design

1. Is 9 Money cards and 7 Time cards the right length, or should each start shorter (for example, the Overview plus 4)?
2. Should the period control drop Day and All time as proposed?
3. Should Insights compare with the previous period (proposed) or with your average?
4. Are the removed pages (basket analytics, project analytics, per-project insights) fine to retire?
5. Does Time need T6 (estimates) now, given few tasks carry estimates today?

Once these are settled, the next step is the design: the card shell, the five chart forms as components, then Money Insights and Time Insights on phone and web, using the December sample figures.
