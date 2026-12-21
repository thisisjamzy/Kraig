// The Money workbook's sheets (brief 3 Dec 2026, data workflow, 2.5), its
// Lists and its Instructions for AI (section 7, the Money version).
//
// Pure: no Firestore, no exceljs.

import type { ColumnDef, SheetDef } from './types';

export const MONEY_SCHEMA = 'dreda-money/1';

export const MONEY_LISTS: Record<string, string[]> = {
  'Category type': ['Expense', 'Income', 'Savings'],
  'Basket type': ['Expense', 'Income', 'Savings', 'Transfer'],
  'Basket kind': ['Fixed', 'Variable'],
  'Item kind': ['Payment', 'Allowance', 'Set aside'],
  'Transaction type': ['Expense', 'Income', 'Savings', 'Transfer'],
  Direction: ['I owe', 'Owed to me'],
  'Debt status': ['Active', 'Forgiven', 'Cancelled', 'Planned', 'Not happened'],
  'Category action': ['Archive'],
  'Basket action': ['Archive'],
  'Item action': ['Retire', 'Delete'],
  'Transaction action': ['Delete'],
};

/** Stored values behind the Lists' words. */
export const ITEM_KIND_WORDS: Record<string, string> = { payment: 'Payment', allowance: 'Allowance', set_aside: 'Set aside' };
export const DIRECTION_WORDS: Record<string, string> = { owe: 'I owe', owed: 'Owed to me' };
export const DEBT_STATUS_WORDS: Record<string, string> = { active: 'Active', forgiven: 'Forgiven', cancelled: 'Cancelled', planned: 'Planned', not_happened: 'Not happened' };
export const fromWord = (words: Record<string, string>, word: string) => Object.entries(words).find(([, w]) => w === word)?.[0] ?? null;

const id = (prefix: string): ColumnDef => ({ key: 'id', header: 'ID', width: 13, note: `Never change, invent or reuse an ID. Leave it blank on a new row. IDs here start with ${prefix}-.` });
const lastChanged: ColumnDef = { key: 'lastChanged', header: 'Last changed', readOnly: true, text: true, width: 17 };
const action = (list: string): ColumnDef => ({ key: 'action', header: 'Action', list, width: 10, note: 'Blank: apply what this row says.' });
const money = (key: string, header: string, readOnly = false): ColumnDef => ({ key, header, type: 'amount', width: 13, readOnly });

export const CATEGORIES_SHEET: SheetDef = {
  name: 'Categories',
  purpose: 'what money is spent on, received for or saved towards',
  prefixes: ['CT'],
  columns: [id('CT'), { key: 'name', header: 'Category', width: 24 }, { key: 'type', header: 'Type', list: 'Category type', width: 11 }, lastChanged, action('Category action')],
};

export const BASKETS_SHEET: SheetDef = {
  name: 'Baskets',
  purpose: 'the groups of planned money: bills, groceries, salary, savings',
  prefixes: ['BK'],
  columns: [
    id('BK'),
    { key: 'name', header: 'Basket', width: 24 },
    { key: 'type', header: 'Type', list: 'Basket type', width: 11 },
    { key: 'kind', header: 'Kind', list: 'Basket kind', width: 10 },
    { key: 'month', header: 'Month', type: 'month', text: true, width: 10, note: 'One-time baskets only: the month it is for, yyyy-mm.' },
    lastChanged,
    action('Basket action'),
  ],
};

export const BASKET_ITEMS_SHEET: SheetDef = {
  name: 'Basket items',
  purpose: 'each planned amount in a basket; Amount, Due day and Kind change from the month in Applies from',
  prefixes: ['BI'],
  columns: [
    id('BI'),
    { key: 'basketId', header: 'Basket ID', width: 13 },
    { key: 'basket', header: 'Basket', width: 20 },
    { key: 'name', header: 'Item', width: 24 },
    { key: 'categoryId', header: 'Category ID', width: 13 },
    { key: 'category', header: 'Category', width: 18 },
    money('amount', 'Amount'),
    { key: 'dueDay', header: 'Due day', type: 'number', width: 8, note: 'Day of the month, 1 to 31.' },
    { key: 'kind', header: 'Kind', list: 'Item kind', width: 11 },
    { key: 'appliesFrom', header: 'Applies from', type: 'month', text: true, width: 12, note: 'yyyy-mm. Amount, Due day and Kind change from this month; earlier months keep what they had. Retire: the first month without the item.' },
    { key: 'note', header: 'Note', width: 24 },
    { key: 'paidFromLineId', header: 'Paid from line ID', width: 13, note: 'What pays for this item: the ID of an item in an Income basket, or of a loan you owe (DB-). Applies from the month in Applies from.' },
    { key: 'paidFromLine', header: 'Paid from line', width: 20 },
    { key: 'split', header: 'Split', readOnly: true, width: 7, note: 'Yes: paid by more than one income. Change its links in Dreda.' },
    { key: 'activeFrom', header: 'Active from', readOnly: true, text: true, width: 11 },
    { key: 'retiredAfter', header: 'Retired after', readOnly: true, text: true, width: 12 },
    money('planned', 'Planned this month', true),
    money('spent', 'Spent', true),
    money('left', 'Left', true),
    lastChanged,
    action('Item action'),
  ],
};

export const TRANSACTIONS_SHEET: SheetDef = {
  name: 'Transactions',
  purpose: 'money in, out, saved and moved between wallets, one row each with every name filled in',
  prefixes: ['TX'],
  columns: [
    id('TX'),
    { key: 'date', header: 'Date', type: 'date', text: true, width: 12 },
    { key: 'time', header: 'Time', type: 'time', text: true, width: 8 },
    { key: 'type', header: 'Type', list: 'Transaction type', width: 11 },
    money('amount', 'Amount'),
    { key: 'walletId', header: 'Wallet ID', width: 13 },
    { key: 'wallet', header: 'Wallet', width: 18 },
    { key: 'toWalletId', header: 'To wallet ID', width: 13, note: 'Transfers only.' },
    { key: 'toWallet', header: 'To wallet', width: 18 },
    { key: 'basketId', header: 'Basket ID', width: 13 },
    { key: 'basket', header: 'Basket', width: 18 },
    { key: 'itemId', header: 'Item ID', width: 13 },
    { key: 'item', header: 'Item', width: 20 },
    { key: 'categoryId', header: 'Category ID', width: 13 },
    { key: 'category', header: 'Category', width: 18 },
    { key: 'description', header: 'Description', width: 28 },
    { key: 'paidFromLineId', header: 'Paid from line ID', readOnly: true, width: 13, note: 'Expenses and transfers out: the income line (BI-) or loan (DB-) whose money paid for it. Change it in Dreda.' },
    { key: 'paidFromLine', header: 'Paid from line', readOnly: true, width: 20 },
    { key: 'paidFromLink', header: 'Linked by', readOnly: true, width: 16, note: 'Planned payment, Chosen, Suggested, From the item plan, or Not from income.' },
    { key: 'debtId', header: 'Debt ID', readOnly: true, width: 13 },
    { key: 'unplanned', header: 'Unplanned', readOnly: true, width: 10 },
    { key: 'month', header: 'Month', readOnly: true, text: true, width: 9 },
    { key: 'week', header: 'Week', readOnly: true, text: true, width: 9 },
    lastChanged,
    action('Transaction action'),
  ],
};

export const DEBTS_SHEET: SheetDef = {
  name: 'Debts',
  purpose: 'money you owe and money owed to you',
  prefixes: ['DB'],
  columns: [
    id('DB'),
    { key: 'person', header: 'Person', width: 22 },
    { key: 'direction', header: 'Direction', list: 'Direction', width: 11 },
    money('amount', 'Amount'),
    { key: 'due', header: 'Due', type: 'date', text: true, width: 12 },
    { key: 'status', header: 'Status', list: 'Debt status', width: 12 },
    { key: 'notes', header: 'Notes', width: 28 },
    money('paid', 'Paid', true),
    money('left', 'Left', true),
    { key: 'started', header: 'Started', readOnly: true, text: true, width: 12 },
    { key: 'wallet', header: 'Wallet', readOnly: true, width: 18, note: 'The wallet the money came into or went out of.' },
    { key: 'paidOff', header: 'Paid off on', readOnly: true, text: true, width: 12 },
    { key: 'shownUnder', header: 'Shown under', readOnly: true, width: 12, note: 'Where Dreda lists it: I owe, Owed to me, Planned, Paid off, Closed or Archived.' },
    lastChanged,
  ],
};

export const INCOME_USE_SHEET: SheetDef = {
  name: 'Income use',
  readOnly: true,
  purpose: 'each income line and loan, month by month: what was expected, what came, what was planned from it, what it paid for and what is left',
  columns: [
    { key: 'month', header: 'Month', text: true, width: 9 },
    { key: 'sourceId', header: 'Source ID', width: 13, note: 'An income line (BI-) or a loan (DB-).' },
    { key: 'source', header: 'Source', width: 24 },
    { key: 'sourceType', header: 'Source type', width: 11 },
    money('expected', 'Expected'),
    money('received', 'Received'),
    money('planned', 'Planned to pay'),
    money('notPlanned', 'Not planned'),
    money('spentPlanned', 'Spent as planned'),
    money('spentUnplanned', 'Spent without a plan'),
    money('movedOut', 'Moved out'),
    money('left', 'Left'),
    { key: 'paysFor', header: 'Planned to pay for', width: 40 },
  ],
};

export const INCOME_TRAIL_SHEET: SheetDef = {
  name: 'Income trail',
  readOnly: true,
  purpose: 'every payment in and out of each income line and loan, in date order, with what is left after each one',
  columns: [
    { key: 'sourceId', header: 'Source ID', width: 13 },
    { key: 'source', header: 'Source', width: 24 },
    { key: 'sourceType', header: 'Source type', width: 11 },
    { key: 'date', header: 'Date', text: true, width: 12 },
    { key: 'time', header: 'Time', text: true, width: 8 },
    money('moneyIn', 'Money in'),
    money('moneyOut', 'Money out'),
    { ...money('leftAfter', 'Left after'), note: 'Money in less money out for this source so far, from the start of the file.' },
    { key: 'what', header: 'What', width: 28 },
    { key: 'basket', header: 'Basket', width: 18 },
    { key: 'wallet', header: 'Wallet', width: 18 },
    { key: 'plan', header: 'Plan', width: 16, note: 'As planned: it pays an item planned from this source. Without a plan: anything else.' },
    { key: 'link', header: 'Linked by', width: 18, note: 'Received; Planned payment (from the item); Chosen (picked by you); Suggested (Dreda); From the item plan (recorded before income tracking).' },
    { key: 'transactionId', header: 'Transaction ID', width: 13 },
  ],
};

export const WALLETS_SHEET: SheetDef = {
  name: 'Wallets',
  readOnly: true,
  purpose: 'your wallets and balances; an import never changes a balance (use Reconcile)',
  prefixes: ['WL'],
  columns: [
    { key: 'id', header: 'ID', width: 13 },
    { key: 'name', header: 'Wallet', width: 22 },
    { key: 'type', header: 'Type', width: 14 },
    { key: 'currency', header: 'Currency', width: 9 },
    money('balance', 'Balance'),
  ],
};

/** The editable sheets, in the order the import applies them (parents first). */
export const MONEY_EDITABLE = [CATEGORIES_SHEET, BASKETS_SHEET, BASKET_ITEMS_SHEET, DEBTS_SHEET, TRANSACTIONS_SHEET];
export const MONEY_READ_ONLY = [WALLETS_SHEET, INCOME_USE_SHEET, INCOME_TRAIL_SHEET];

export interface MoneyInstructionValues {
  range: string;
  appliesFrom: string;
  timeZone: string;
  currency: string;
}

/** The Instructions for AI text, Money version (brief section 7). */
export function moneyInstructions(v: MoneyInstructionValues): string {
  return `This file comes from Dreda, a time and money planner. It is a Money file for ${v.range},
in time zone ${v.timeZone}. Amounts are in ${v.currency}.
Work on the file as the user asks and return it as an .xlsx file with the same sheets and the same column headers.

IDs
- The first column of every sheet is the ID. Never change, invent or reuse an ID.
- To add something new, add a row with the ID left blank.
- To change something, change cells on its existing row and keep its ID.
- Removing a row does nothing. To archive, retire or delete, use the Action column:
  Categories and Baskets: Archive. Basket items: Retire or Delete. Transactions: Delete.
  Debts are never deleted from this file; delete them in Dreda.

Columns
- Grey columns and sheets marked (read only) are for reading. Changes to them are ignored.
- A blank cell on an existing row means no change. Write CLEAR to empty a value.
- Columns that point at another record come in pairs, its ID then its name (Wallet ID, Wallet).
  Use the ID of an existing record. For a new one, leave the ID blank and write the name,
  copying it exactly from its own sheet where it exists.
- Never create a category, basket, item or debt that already exists under another spelling.
- Use only values from the Lists sheet.

Amounts and dates
- Amounts as plain numbers, no currency sign or thousands separator.
- Dates as dd/mm/yyyy. Times as HH:mm, 24-hour, in ${v.timeZone}. Months as yyyy-mm.
- Write dates, times and months as text, not as spreadsheet dates.
- A transaction's month is always its date's month. A new transaction with no time takes the time it is imported.

Wallets and transactions
- Every transaction has one wallet: a real wallet, or Unaccounted money (WL-000000). Never both.
- To wallet is for transfers only.
- Wallet balances are never changed by this file; Dreda works them out from the transactions.

Plans
- Amount, Due day and Kind on Basket items are plan figures. A change applies from the month in
  Applies from (${v.appliesFrom} unless you change it); earlier months keep what they had.
- Item names, categories and notes are labels and change everywhere.
- Retire stops an item from the month in Applies from. Delete only works for an item with no payments.
- Link each basket item to the income line that pays for it, using the line's ID from the Basket items of the Income baskets,
  or to a loan you owe, using its ID from Debts. The link applies from the month in Applies from. Items marked Split are changed in Dreda.

Where the money came from and went (read only)
- Income use: one row per income line or loan per month. Received less Spent as planned, Spent without a plan and Moved out is Left.
- Income trail: every payment in and out of each income line or loan in date order, with Left after each one.
- Transactions: Paid from line and Linked by say which income or loan paid for each expense and how it was linked.
- Debts lists every debt, archived and paid off ones too; Shown under says where Dreda lists it.`;
}
