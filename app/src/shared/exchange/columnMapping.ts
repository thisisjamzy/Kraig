// Columns whose headers don't match (brief 3 Dec 2026, data workflow, 3.5;
// the 24 Nov columns step, owner 4 Dec 2026): an AI may rename "Start" to
// "Start time" or "Date" to "Scheduled date". For each unknown header this
// suggests the sheet's column it most likely is; the person picks or
// ignores each one, and readTimeWorkbook reads the file with those choices.
//
// Pure.

import { isNear, normalizeName } from '@/src/shared/import/taskList';
import { TIME_EDITABLE } from './schema/time';
import { MONEY_EDITABLE } from './schema/money';
import { plainHeader, type SheetDef } from './schema/types';
import type { FileRead } from './readWorkbook';

/** Per sheet name: header as written → column key, or 'ignore'. */
export type ColumnChoices = Record<string, Record<string, string>>;

/** Other names an AI or a person might give a column, by column key. Compared after normalizeName. */
const ALIASES: Record<string, string[]> = {
  name: ['name', 'title'],
  title: ['task name', 'title', 'name', 'to do', 'todo', 'action item', 'goal', 'priority name', 'description of task'],
  project: ['project name'],
  area: ['area name'],
  folder: ['folder name', 'section'],
  projectId: ['project ref', 'project code'],
  date: ['day', 'scheduled', 'scheduled date', 'scheduled for', 'planned date', 'plan date', 'do date', 'do on', 'work date', 'when', 'on'],
  start: ['start time', 'starts', 'starts at', 'start at', 'begin', 'begins', 'from', 'time from', 'begin time'],
  end: ['end time', 'ends', 'ends at', 'end at', 'finish', 'finish time', 'finishes', 'until', 'to', 'time to', 'stop'],
  due: ['due date', 'deadline', 'due by', 'due on', 'deadline date'],
  starts: ['start date', 'first date', 'begins on', 'from date'],
  ends: ['end date', 'last date', 'until date', 'ends on'],
  estimate: ['estimate', 'estimated minutes', 'estimate minutes', 'duration', 'duration min', 'duration minutes', 'minutes', 'length', 'est'],
  blockTime: ['block', 'blocked', 'time block', 'time blocked', 'block it'],
  notes: ['note', 'description', 'details', 'comments', 'comment'],
  priority: ['importance', 'prio'],
  status: ['state', 'progress'],
  subtasks: ['sub tasks', 'checklist', 'steps'],
  tags: ['tag', 'labels', 'label'],
  repeats: ['repeat', 'recurrence', 'frequency', 'rule'],
  linked: ['linked tasks', 'tasks', 'task ids', 'linked'],
  doneWhen: ['done if', 'success', 'definition of done', 'outcome'],
  weekPriority: ['priority of the week', 'weekly priority', 'goal'],
  rank: ['order', 'number', 'no', 'position'],
  week: ['iso week', 'week number'],
  colour: ['color'],
  amount: ['value', 'sum', 'price', 'cost', 'total'],
  walletId: ['account id', 'wallet ref'],
  wallet: ['account', 'paid from', 'from wallet', 'source'],
  toWallet: ['to account', 'destination'],
  basket: ['basket name', 'budget', 'envelope'],
  item: ['item name', 'budget item', 'line'],
  category: ['category name'],
  description: ['details', 'memo', 'payee', 'label', 'what'],
  dueDay: ['day due', 'due', 'day of month'],
  appliesFrom: ['from month', 'effective from', 'starting', 'start month'],
  person: ['name', 'who', 'lender', 'borrower'],
  time: ['hour'],
  action: ['what to do', 'operation'],
};

export interface ColumnQuestion {
  sheet: string;
  header: string;
  /** Up to three values from the column, to recognise it by. */
  samples: string[];
  /** The columns it can be: the sheet's editable columns not already in the file. */
  options: { key: string; label: string }[];
  /** The likely column, or null. */
  suggested: string | null;
}

/** The sheet's editable columns, by key, that a header could be. */
function candidates(def: SheetDef) {
  return def.columns.filter((c) => !c.readOnly && c.key !== 'id');
}

/** The likely column for a header, among those not taken. */
export function suggestColumn(def: SheetDef, header: string, taken: Set<string>): string | null {
  const name = normalizeName(plainHeader(header));
  if (!name) return null;
  const free = candidates(def).filter((c) => !taken.has(c.key));
  // 1. A known other name.
  const byAlias = free.find((c) => (ALIASES[c.key] ?? []).includes(name));
  if (byAlias) return byAlias.key;
  // 2. The header with a unit or a filler word: "Start (hh:mm)", "Due date dd/mm".
  const stripped = name.replace(/\b(hh mm|dd mm yyyy|dd mm|min|mins|minutes|time|date|the|of|planned)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const byStripped = stripped ? free.find((c) => normalizeName(c.header) === stripped || (ALIASES[c.key] ?? []).includes(stripped)) : undefined;
  if (byStripped) return byStripped.key;
  // 3. A near spelling of the column's own header ("Projct"), or its letters
  // swapped ("Strat").
  const letters = (x: string) => x.replace(/\s/g, '').split('').sort().join('');
  const near = free.find((c) => {
    const own = normalizeName(c.header);
    return isNear(own, name) || (own.length >= 4 && letters(own) === letters(name));
  });
  return near?.key ?? null;
}

/** One question per unknown header, in sheet order, with what was chosen before put first. */
export function columnQuestions(read: Extract<FileRead, { ok: true }>, sheets: Record<string, unknown[][]>, remembered: ColumnChoices = {}): ColumnQuestion[] {
  const out: ColumnQuestion[] = [];
  for (const s of read.sheets) {
    if (!s.unknownColumns.length) continue;
    const def = s.def;
    const rows = Object.entries(sheets).find(([n]) => normalizeName(n) === normalizeName(def.name))?.[1] ?? [];
    const head = (rows[0] ?? []).map((h) => String(h ?? '').trim());
    // Columns the file already has by their own name are not on offer.
    const present = new Set(def.columns.filter((c) => !s.missingColumns.includes(c.header)).map((c) => c.key));
    const taken = new Set(present);
    const options = candidates(def).filter((c) => !present.has(c.key)).map((c) => ({ key: c.key, label: c.header }));
    for (const header of s.unknownColumns) {
      const index = head.indexOf(header);
      const samples = rows
        .slice(1)
        .map((r) => String(r[index] ?? '').trim())
        .filter(Boolean)
        .slice(0, 3);
      const before = remembered[def.name]?.[normalizeName(header)];
      const suggested = before && (before === 'ignore' || (options.some((o) => o.key === before) && !taken.has(before))) ? before : suggestColumn(def, header, taken);
      if (suggested && suggested !== 'ignore') taken.add(suggested);
      out.push({ sheet: def.name, header, samples, options, suggested: suggested === 'ignore' ? null : suggested });
    }
  }
  return out;
}

/** The starting choices: each question's suggestion, or Ignore. */
export function startingChoices(questions: ColumnQuestion[]): ColumnChoices {
  const out: ColumnChoices = {};
  for (const q of questions) (out[q.sheet] ??= {})[q.header] = q.suggested ?? 'ignore';
  return out;
}

/** The choices to remember for next time, by normalised header. */
export function rememberable(choices: ColumnChoices): ColumnChoices {
  const out: ColumnChoices = {};
  for (const [sheet, m] of Object.entries(choices)) for (const [h, key] of Object.entries(m)) (out[sheet] ??= {})[normalizeName(h)] = key;
  return out;
}

/** A column chosen for two headers on one sheet: the second can't be read. */
export function choiceProblem(choices: ColumnChoices): string | null {
  for (const [sheet, m] of Object.entries(choices)) {
    const used = Object.values(m).filter((k) => k !== 'ignore');
    const twice = used.find((k, i) => used.indexOf(k) !== i);
    if (twice) {
      const label = [...TIME_EDITABLE, ...MONEY_EDITABLE].find((d) => d.name === sheet)?.columns.find((c) => c.key === twice)?.header ?? twice;
      return `${sheet}: ${label} is chosen for two columns. Choose it for one.`;
    }
  }
  return null;
}
