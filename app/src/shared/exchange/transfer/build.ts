// "Move to Dredda" (dreda-transfer v1, docs/DREDA-TRANSFER-FORMAT.md):
// every money record, all time, whole, with its document ID, as one
// stored zip of CSVs and a manifest. Records in, files out; the same
// records always give the same bytes.
//
// Nothing is filtered but what the format leaves out: the settings docs
// other than app, finance, moves and notifications, and refs of Time kinds.
// A document of a collection the format does not know throws, so a record
// is never dropped without a word.
//
// Pure: no Firebase. SHA-256 comes from Web Crypto (browsers and Node).

import { modeOfKind, REF_PREFIXES, type RefKind } from '@/src/shared/refs/format';
import { encodeRecord } from './encode';
import { toTransferCsv } from './csv';
import { dateOf, dayIn, transferControls, transferWarnings, type Docs, type TransferControls, type TransferDoc, type TransferWarning } from './manifest';
import { zip } from './zip';

export const TRANSFER_FORMAT = 'dreda-transfer';
export const TRANSFER_VERSION = 1;

export interface TransferCollection {
  /** The collection path without ids, e.g. "goals/lineItems". */
  collection: string;
  /** Only these documents (settings). */
  docIds?: string[];
  /** A file only when the collection has documents (legacy collections). */
  onlyIfAny?: boolean;
  /** refs: only the money kinds. */
  moneyRefsOnly?: boolean;
}

/** Every money collection, in file order. */
export const TRANSFER_COLLECTIONS: TransferCollection[] = [
  { collection: 'settings', docIds: ['app', 'finance', 'moves', 'notifications'] },
  { collection: 'accounts' },
  { collection: 'categories' },
  { collection: 'incomeLines' },
  { collection: 'savingsGoals' },
  { collection: 'goals' },
  { collection: 'goals/lineItems' },
  { collection: 'debts' },
  { collection: 'debts/repayments' },
  { collection: 'debts/activity' },
  { collection: 'transactions' },
  { collection: 'transfers' },
  { collection: 'allocations' },
  { collection: 'overspendJustifications' },
  { collection: 'transactionTemplates' },
  { collection: 'plannedPayments' },
  { collection: 'budgetMonths' },
  { collection: 'paymentQueue' },
  { collection: 'moveResolutions' },
  { collection: 'exchangeRates' },
  { collection: 'reconciliations' },
  { collection: 'auditReports' },
  // Added 21 Dec 2026: money migrations that ran (baskets, flow types, the
  // USD fix, the payment queue repair), so Dredda need not run them again.
  { collection: 'migrations' },
  { collection: 'budgetRules', onlyIfAny: true },
  // Added 21 Dec 2026: the legacy per-month budget figures (firestore.rules).
  { collection: 'budgetPlans', onlyIfAny: true },
  { collection: 'refs', moneyRefsOnly: true },
];

/** Read into controls.stats, not into files. */
export const STATS_COLLECTIONS = ['stats', 'statsMonthly', 'statsBudgetProgress'] as const;

export const fileOfCollection = (collection: string) => `${collection.replace(/\//g, '__')}.csv`;

export interface TransferInput {
  /** Every document read, path under users/{uid} and data as Firestore gave it. */
  docs: { path: string; data: Record<string, unknown> }[];
  exportId: string;
  exportedAt: Date;
  appVersion: string;
  /** Used only when settings/app has no time zone. */
  fallbackTimeZone?: string;
}

export interface TransferFileEntry {
  path: string;
  collection: string;
  count: number;
  sha256: string;
}

export interface TransferManifest {
  format: typeof TRANSFER_FORMAT;
  version: typeof TRANSFER_VERSION;
  exportId: string;
  exportedAt: string;
  appVersion: string;
  timeZone: string;
  currency: { default: string | null; display: string | null };
  files: TransferFileEntry[];
  controls: TransferControls;
  warnings: TransferWarning[];
}

export interface TransferPackage {
  fileName: string;
  manifest: TransferManifest;
  /** manifest.json first, then the CSVs in TRANSFER_COLLECTIONS order. */
  files: { name: string; bytes: Uint8Array }[];
  zip: Uint8Array;
}

/** Codepoint order, never the locale's, so every machine sorts the same. */
const byCodepoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Splits a path under users/{uid} into its collection, id and parent id. */
export function placeOf(path: string): Omit<TransferDoc, 'data'> {
  const parts = path.split('/');
  if (parts.length < 2 || parts.length % 2 !== 0 || parts.some((p) => !p)) throw new Error(`"${path}" is not a document path`);
  return {
    path,
    collection: parts.filter((_, i) => i % 2 === 0).join('/'),
    id: parts[parts.length - 1],
    parentId: parts.length > 2 ? parts[parts.length - 3] : null,
  };
}

const MONEY_REF_KINDS = new Set((Object.keys(REF_PREFIXES) as RefKind[]).filter((k) => modeOfKind(k) === 'money'));

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const firstOf = <T>(data: Record<string, unknown>, keys: string[], pick: (v: unknown) => T | null): T | null => {
  for (const k of keys) {
    const v = pick(data[k]);
    if (v !== null) return v;
  }
  return null;
};
const asText = (v: unknown) => (typeof v === 'string' && v ? v : null);
const asNumber = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export async function buildTransfer(input: TransferInput): Promise<TransferPackage> {
  const docs: Docs = new Map();
  const stats = { stats: [] as TransferDoc[], statsMonthly: [] as TransferDoc[], statsBudgetProgress: [] as TransferDoc[] };
  const specs = new Map(TRANSFER_COLLECTIONS.map((c) => [c.collection, c]));
  const seen = new Set<string>();
  for (const raw of input.docs) {
    if (seen.has(raw.path)) throw new Error(`"${raw.path}" was read twice`);
    seen.add(raw.path);
    const doc: TransferDoc = { ...placeOf(raw.path), data: raw.data };
    if ((STATS_COLLECTIONS as readonly string[]).includes(doc.collection)) {
      stats[doc.collection as keyof typeof stats].push(doc);
      continue;
    }
    const spec = specs.get(doc.collection);
    if (!spec) throw new Error(`"${doc.collection}" is not a collection a transfer knows (${raw.path})`);
    if (spec.docIds && !spec.docIds.includes(doc.id)) continue;
    if (spec.moneyRefsOnly && !MONEY_REF_KINDS.has(doc.data.kind as RefKind)) continue;
    const list = docs.get(doc.collection) ?? [];
    list.push(doc);
    docs.set(doc.collection, list);
  }
  for (const list of [...docs.values(), ...Object.values(stats)]) list.sort((a, b) => byCodepoint(a.path, b.path));

  const app = docs.get('settings')?.find((d) => d.id === 'app')?.data ?? {};
  const timeZone = asText(app.timezone) ?? input.fallbackTimeZone ?? 'UTC';
  const currency = { default: asText(app.defaultCurrency), display: asText(app.displayCurrency) };

  const walletNames = new Map((docs.get('accounts') ?? []).map((a) => [a.id, asText(a.data.name) ?? a.id]));
  const walletCell = (d: Record<string, unknown>) => {
    const one = asText(d.accountId);
    if (one) return walletNames.get(one) ?? one;
    const from = asText(d.fromAccountId);
    const to = asText(d.toAccountId);
    if (from || to) return `${from ? (walletNames.get(from) ?? from) : ''} to ${to ? (walletNames.get(to) ?? to) : ''}`;
    return '';
  };
  const row = (d: TransferDoc): string[] => {
    const at = firstOf(d.data, ['date', 'occurredAt', 'startDate', 'performedAt', 'expectedDate', 'at', 'createdAt'], dateOf);
    const amount = firstOf(d.data, ['amount', 'principalAmount', 'currentBalance', 'expectedAmount'], asNumber);
    return [
      d.path,
      d.id,
      d.parentId ?? '',
      asText(d.data.ref) ?? '',
      firstOf(d.data, ['name', 'description', 'title', 'lender', 'householdName'], asText) ?? '',
      at ? dayIn(at, timeZone) : '',
      amount === null ? '' : String(amount),
      walletCell(d.data),
      encodeRecord(d.data),
    ];
  };

  const enc = new TextEncoder();
  const csvFiles: { name: string; bytes: Uint8Array }[] = [];
  const entries: TransferFileEntry[] = [];
  for (const spec of TRANSFER_COLLECTIONS) {
    const list = docs.get(spec.collection) ?? [];
    if (spec.onlyIfAny && !list.length) continue;
    const bytes = enc.encode(toTransferCsv(list.map(row)));
    const name = fileOfCollection(spec.collection);
    csvFiles.push({ name, bytes });
    entries.push({ path: name, collection: spec.collection, count: list.length, sha256: await sha256(bytes) });
  }

  const manifest: TransferManifest = {
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    exportId: input.exportId,
    exportedAt: input.exportedAt.toISOString(),
    appVersion: input.appVersion,
    timeZone,
    currency,
    files: entries,
    controls: transferControls(docs, stats, timeZone),
    warnings: transferWarnings(docs),
  };
  const files = [{ name: 'manifest.json', bytes: enc.encode(JSON.stringify(manifest, null, 2) + '\n') }, ...csvFiles];
  return { fileName: `dreda-transfer-${dayIn(input.exportedAt, timeZone)}.zip`, manifest, files, zip: zip(files, input.exportedAt) };
}
