// The basket and basket item pickers (brief 19 Dec 2026, Task 1). Pure.
//
// A basket lasts: the month of the transaction never hides one. It only
// sorts the list into "Planned for <Month>" first and "Not planned for
// <Month>" after, each in the usual order, and decides the note under the
// field. Spending against something not planned that month still saves,
// linked to its basket and item, and counts as unplanned spending in that
// basket for that month.

export interface PickerOption {
  value: string;
  label: string;
  /** A small tag beside the label ("Retired"). */
  tag?: string;
}

export interface PickerGroup {
  label: string;
  options: PickerOption[];
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "December" for this year's months, "December 2027" for another year's. */
export function pickerMonthName(month: string, today: Date = new Date()): string {
  const [year, monthNum] = month.split('-').map(Number);
  const name = MONTH_NAMES[monthNum - 1] ?? month;
  return year === today.getFullYear() ? name : `${name} ${year}`;
}

/**
 * Planned first, then everything else, each keeping the order it came in.
 * Empty groups are dropped; nothing is ever left out.
 */
export function plannedGroups<T>(
  entries: T[],
  month: string,
  isPlanned: (entry: T) => boolean,
  toOption: (entry: T) => PickerOption,
  today: Date = new Date()
): PickerGroup[] {
  const name = pickerMonthName(month, today);
  const planned = entries.filter(isPlanned).map(toOption);
  const notPlanned = entries.filter((entry) => !isPlanned(entry)).map(toOption);
  return [
    { label: `Planned for ${name}`, options: planned },
    { label: `Not planned for ${name}`, options: notPlanned },
  ].filter((group) => group.options.length > 0);
}

/** The note under the field when an item is not planned in the month of the date. Saving is never blocked. */
export function notPlannedNote(itemName: string, month: string, basketName: string, today: Date = new Date()): string {
  return `${itemName} is not planned for ${pickerMonthName(month, today)}. This will be recorded as unplanned spending in ${basketName}.`;
}

/** The same note while only the basket is chosen and nothing in it is planned that month. */
export function basketNotPlannedNote(basketName: string, month: string, today: Date = new Date()): string {
  return `Nothing in ${basketName} is planned for ${pickerMonthName(month, today)}. This will be recorded as unplanned spending in ${basketName}.`;
}

/** The note under the category when it has nothing planned in the month of the date (no basket chosen). */
export function categoryNotPlannedNote(categoryName: string, month: string, today: Date = new Date()): string {
  return `${categoryName} is not planned for ${pickerMonthName(month, today)}. This will be recorded as unplanned spending.`;
}

/** Case-blind search over a label and its tag, across every group. */
export function searchGroups(groups: PickerGroup[], query: string): PickerGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((group) => ({ ...group, options: group.options.filter((option) => `${option.label} ${option.tag ?? ''}`.toLowerCase().includes(q)) }))
    .filter((group) => group.options.length > 0);
}
