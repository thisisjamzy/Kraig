// Record refs (brief 3 Dec 2026, data workflow, section 1.1): a short,
// stable ID on every Time and Money record, used in exports, imports and
// the UI. Firestore document ids stay as they are; a ref is an extra field.
//
// Format: a two-letter type prefix, a hyphen, five random Crockford base32
// characters and one check character, e.g. "PJ-7K2QXM". Crockford base32
// leaves out I, L, O and U, so nothing reads as 1 or 0.
//
// The check character is a Luhn mod 32 over the five body characters: it
// catches any single mistyped character and any swap of two neighbours,
// the usual slips of a person or an LLM copying an ID, except a swap of a
// neighbouring 0 and Z (the one pair Luhn mod 32 cannot tell apart).
//
// Pure: no Firestore, no React.

export const REF_PREFIXES = {
  area: 'AR',
  folder: 'FD',
  project: 'PJ',
  task: 'TK',
  recurring: 'RC',
  weekPriority: 'PR',
  wallet: 'WL',
  category: 'CT',
  basket: 'BK',
  basketItem: 'BI',
  transaction: 'TX',
  debt: 'DB',
} as const;

export type RefKind = keyof typeof REF_PREFIXES;
export type RefPrefix = (typeof REF_PREFIXES)[RefKind];
export type RefMode = 'time' | 'money';

const KIND_BY_PREFIX = new Map<string, RefKind>(
  (Object.entries(REF_PREFIXES) as [RefKind, RefPrefix][]).map(([kind, prefix]) => [prefix, kind])
);

const TIME_KINDS: ReadonlySet<RefKind> = new Set(['area', 'folder', 'project', 'task', 'recurring', 'weekPriority']);

export function modeOfKind(kind: RefKind): RefMode {
  return TIME_KINDS.has(kind) ? 'time' : 'money';
}

export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const BODY_LENGTH = 5;

function valueOf(char: string): number {
  return ALPHABET.indexOf(char);
}

/** The check character for a body of Crockford characters (Luhn mod 32). */
export function checkChar(body: string): string {
  const n = ALPHABET.length;
  let factor = 2;
  let sum = 0;
  for (let i = body.length - 1; i >= 0; i--) {
    let addend = factor * valueOf(body[i]);
    factor = factor === 2 ? 1 : 2;
    addend = Math.floor(addend / n) + (addend % n);
    sum += addend;
  }
  return ALPHABET[(n - (sum % n)) % n];
}

/** Five random characters from a CSPRNG (browser and Node both have one). */
function randomBody(random: () => number): string {
  let body = '';
  for (let i = 0; i < BODY_LENGTH; i++) body += ALPHABET[Math.floor(random() * ALPHABET.length) % ALPHABET.length];
  return body;
}

function cryptoRandom(): number {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

/** Unaccounted money, the one wallet with no account of its own to
 *  choose: a reserved ref, the same in every household. */
export const UNACCOUNTED_WALLET_REF = `WL-00000${checkChar('00000')}`;

/** A new ref of a kind. `random` is only passed in tests. */
export function newRef(kind: RefKind, random: () => number = cryptoRandom): string {
  for (;;) {
    const body = randomBody(random);
    const ref = `${REF_PREFIXES[kind]}-${body}${checkChar(body)}`;
    if (ref !== UNACCOUNTED_WALLET_REF) return ref;
  }
}

export type RefProblem = 'empty' | 'format' | 'prefix' | 'check';

export type ParsedRef =
  | { ok: true; ref: string; kind: RefKind; mode: RefMode; occurrenceKey: string | null }
  | { ok: false; problem: RefProblem; text: string };

const OCCURRENCE = /@(\d{4}-\d{2}-\d{2})$/;

/**
 * Reads a ref as a person or an LLM typed it. Forgiving about case, spaces,
 * a missing hyphen and O for 0 or I and L for 1 in the body; never about the
 * check character (a wrong one is a problem, never a near match).
 *
 * A copy of a repeating task is written as its series ref and the date,
 * "RC-7K2QXM@2026-12-08"; `occurrenceKey` carries the date.
 */
export function parseRef(input: unknown): ParsedRef {
  const text = input == null ? '' : String(input).trim();
  if (!text) return { ok: false, problem: 'empty', text };

  let occurrenceKey: string | null = null;
  let rest = text.replace(/\s+/g, '');
  const occ = rest.match(OCCURRENCE);
  if (occ) {
    occurrenceKey = occ[1];
    rest = rest.slice(0, occ.index);
  }

  rest = rest.toUpperCase();
  const m = rest.match(/^([A-Z]{2})[-_]?([0-9A-Z]{6})$/);
  if (!m) return { ok: false, problem: 'format', text };

  // The prefix keeps its letters (BI and WL hold I and L); only the body
  // reads O as 0 and I or L as 1.
  const kind = KIND_BY_PREFIX.get(m[1]);
  if (!kind) return { ok: false, problem: 'prefix', text };

  const body = m[2].replace(/O/g, '0').replace(/[IL]/g, '1');
  if (/[^0-9A-HJKMNP-TV-Z]/.test(body)) return { ok: false, problem: 'format', text };
  if (checkChar(body.slice(0, BODY_LENGTH)) !== body[BODY_LENGTH]) return { ok: false, problem: 'check', text };
  if (occurrenceKey && kind !== 'recurring') return { ok: false, problem: 'format', text };

  return { ok: true, ref: `${m[1]}-${body}`, kind, mode: modeOfKind(kind), occurrenceKey };
}

/** True when a string is a ref in its stored form ("PJ-7K2QXM"). */
export function isStoredRef(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const p = parseRef(value);
  return p.ok && p.ref === value && p.occurrenceKey === null;
}

/** "RC-7K2QXM@2026-12-08": the ID a copy of a repeating task shows. */
export function occurrenceRef(seriesRef: string, key: string): string {
  return `${seriesRef}@${key}`;
}

/** Plain-words reason for a ref that could not be read. */
export function refProblemText(problem: RefProblem): string {
  switch (problem) {
    case 'empty':
      return 'No ID given.';
    case 'prefix':
      return 'This ID does not start with a Dreda type (like PJ- or TX-).';
    case 'check':
      return 'This ID has a typing mistake: its last character does not match.';
    default:
      return 'This is not a Dreda ID. IDs look like PJ-7K2QXM.';
  }
}
