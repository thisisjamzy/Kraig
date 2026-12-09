// The item selector (brief "Debts rebuild", Phase 2; W3A, D09A, D04P step
// 4): basket items a planned debt pays for, grouped by basket, with a
// search, ticks and a summary. One logic for the phone sheet and the web
// popover, so both behave the same. Pure; tested in test/itemSelector.test.ts.
//
// Rules (W3A, 9 Dec 2026):
//   - only items due on or after the expected date are offered;
//   - an item already paid for by this loan is shown greyed and cannot be
//     ticked;
//   - an item bigger than what is left can be ticked and says how much of
//     it the loan would cover; once nothing is left, unticked items cannot
//     be ticked;
//   - the summary counts the ticked items and how much of the amount they
//     use ("50,000 of 50,000").

export interface SelectableItem {
  id: string;
  bucketId: string;
  bucketName: string;
  name: string;
  dueDate: Date | null;
  amount: number;
  /** Already paid for by this loan. */
  onThisLoan?: boolean;
}

export interface SelectorRow {
  item: SelectableItem;
  selected: boolean;
  disabled: boolean;
  /** The grey line under the name, or null. */
  note: string | null;
  /** What the loan would put towards it if ticked now (or does, once ticked). */
  covers: number;
}

export interface SelectorGroup {
  bucketId: string;
  bucketName: string;
  rows: SelectorRow[];
}

export interface SelectorView {
  groups: SelectorGroup[];
  /** Ticked items, in the order shown. */
  selectedCount: number;
  /** How much of `amount` the ticked items use. */
  used: number;
  amount: number;
  left: number;
  /** Nothing matched the search or the date. */
  empty: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/**
 * The selector's rows. `selected` is the ids ticked so far, in the order
 * they were ticked: earlier ticks are covered first.
 */
export function selectorView(
  items: SelectableItem[],
  input: { amount: number; selected: string[]; query?: string; dueFrom?: Date | null },
  format: (n: number) => string
): SelectorView {
  const q = (input.query ?? '').trim().toLowerCase();
  const from = input.dueFrom ? dayOf(input.dueFrom) : null;
  const byId = new Map(items.map((i) => [i.id, i]));

  // What each ticked item takes, in tick order.
  const takes = new Map<string, number>();
  let left = r2(Math.max(0, input.amount));
  for (const id of input.selected) {
    const item = byId.get(id);
    if (!item || item.onThisLoan) continue;
    const take = r2(Math.min(item.amount, left));
    takes.set(id, take);
    left = r2(left - take);
  }
  const used = r2(Math.max(0, input.amount) - left);

  const shown = items.filter((i) => {
    if (from !== null && i.dueDate && dayOf(i.dueDate) < from) return false;
    if (!q) return true;
    return i.name.toLowerCase().includes(q) || i.bucketName.toLowerCase().includes(q);
  });

  const groups: SelectorGroup[] = [];
  const groupOf = new Map<string, SelectorGroup>();
  for (const item of shown) {
    let group = groupOf.get(item.bucketId);
    if (!group) {
      group = { bucketId: item.bucketId, bucketName: item.bucketName, rows: [] };
      groupOf.set(item.bucketId, group);
      groups.push(group);
    }
    const selected = takes.has(item.id);
    let disabled = false;
    let note: string | null = null;
    let covers = selected ? (takes.get(item.id) ?? 0) : Math.min(item.amount, left);
    if (item.onThisLoan) {
      disabled = true;
      note = 'Already paid for by this loan';
      covers = 0;
    } else if (!selected && left <= 0.005) {
      disabled = true;
      note = 'Nothing left to assign';
      covers = 0;
    } else if (covers < item.amount - 0.005) {
      note = selected ? `${format(covers)} of it is covered` : `Bigger than what is left: ${format(covers)} would cover part of it`;
    }
    group.rows.push({ item, selected, disabled, note, covers: r2(covers) });
  }

  return { groups, selectedCount: takes.size, used, amount: r2(Math.max(0, input.amount)), left, empty: groups.length === 0 };
}

/** Ticks or unticks an item; a disabled row stays as it is. */
export function toggleSelected(selected: string[], row: Pick<SelectorRow, 'item' | 'selected' | 'disabled'>): string[] {
  if (row.selected) return selected.filter((id) => id !== row.item.id);
  if (row.disabled) return selected;
  return [...selected, row.item.id];
}

/** "name, due 20 Jan" (web) or "name, 20 Jan" (phone). */
export function itemLabel(item: SelectableItem, withDue = true): string {
  if (!item.dueDate) return item.name;
  const day = item.dueDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `${item.name}, ${withDue ? 'due ' : ''}${day}`;
}

/** "2 items selected" */
export function selectedWords(count: number): string {
  return count === 0 ? 'Nothing selected' : `${count} ${count === 1 ? 'item' : 'items'} selected`;
}
