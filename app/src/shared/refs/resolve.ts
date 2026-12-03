// From a typed ref to its record (brief 3 Dec 2026, data workflow, 1.2 and
// 1.3): search opens it, and the import (phase 3) matches rows with it.
//
// A ref resolves through the registry only, never by name. A ref whose
// entry is marked deleted, or whose record is gone (a delete made before
// deletes marked refs, or one that took the record's contents with it),
// is "deleted": it is never matched to anything else.

import { doc, getDoc, type Timestamp } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { UNJUSTIFIED_WALLET_ID } from '@/src/shared/firestore/refs';
import { UNACCOUNTED_WALLET_REF, parseRef, refProblemText, type RefKind } from './format';
import { lookupRefs, type RefEntry } from './registry';

export type Resolved =
  | { status: 'found'; ref: string; kind: RefKind; path: string; docId: string; occurrenceKey: string | null; href: string; label: string }
  | { status: 'deleted'; ref: string; deletedAt: Timestamp | null }
  | { status: 'missing'; ref: string }
  | { status: 'invalid'; text: string; reason: string };

const UNACCOUNTED_ENTRY = { kind: 'wallet' as const, collection: 'accounts', docId: UNJUSTIFIED_WALLET_ID, path: `accounts/${UNJUSTIFIED_WALLET_ID}` };

/** A wallet's ref: Unaccounted money has the reserved one. */
export function walletRefOf(wallet: { id: string; ref?: string | null } | null | undefined): string | null {
  if (!wallet) return null;
  return wallet.id === UNJUSTIFIED_WALLET_ID ? UNACCOUNTED_WALLET_REF : (wallet.ref ?? null);
}

/** Where a record's page is, from its registry entry. */
export function hrefFor(entry: Pick<RefEntry, 'kind' | 'collection' | 'docId' | 'path'>, occurrenceKey: string | null = null): string {
  const id = encodeURIComponent(entry.docId);
  switch (entry.kind) {
    case 'area':
      return `/areas/${id}`;
    case 'folder':
      return `/sections/${id}`;
    case 'project':
      return `/projects/${id}`;
    case 'task':
    case 'recurring':
      // A copy of a repeating task opens that date.
      return `/tasks/${occurrenceKey ? encodeURIComponent(`${entry.docId}@${occurrenceKey}`) : id}/edit`;
    case 'wallet':
      return `/wallets/${id}`;
    case 'category':
      return `/budget/category/${id}`;
    case 'basket':
      return `/budget/basket/${id}`;
    case 'basketItem': {
      // goals/{basket}/lineItems/{item}
      const basket = entry.path.split('/')[1];
      return `/budget/item/${encodeURIComponent(basket)}/${id}`;
    }
    case 'transaction':
      return `/transactions/${id}`;
    case 'debt':
      return `/debts/${id}`;
    default:
      return '/';
  }
}

export async function resolveRef(uid: string, input: string): Promise<Resolved> {
  const parsed = parseRef(input);
  if (!parsed.ok) return { status: 'invalid', text: parsed.text, reason: refProblemText(parsed.problem) };
  const { ref, occurrenceKey } = parsed;
  if (ref === UNACCOUNTED_WALLET_REF) {
    return { status: 'found', ref, kind: 'wallet', path: UNACCOUNTED_ENTRY.path, docId: UNACCOUNTED_ENTRY.docId, occurrenceKey: null, href: hrefFor(UNACCOUNTED_ENTRY), label: 'Unaccounted money' };
  }
  const entry = (await lookupRefs(uid, [ref])).get(ref);
  if (!entry) return { status: 'missing', ref };
  if (entry.deletedAt) return { status: 'deleted', ref, deletedAt: entry.deletedAt };
  const record = await getDoc(doc(getFirebaseFirestore(), 'users', uid, ...entry.path.split('/')));
  if (!record.exists()) return { status: 'deleted', ref, deletedAt: null };
  const data = record.data() as { title?: string; name?: string; description?: string; type?: string };
  const label = data.title || data.name || data.description || data.type || ref;
  return { status: 'found', ref, kind: entry.kind, path: entry.path, docId: entry.docId, occurrenceKey, href: hrefFor(entry, occurrenceKey), label: occurrenceKey ? `${label} (${occurrenceKey})` : label };
}

/** Plain words for a ref that did not open a record. */
export function unresolvedText(r: Exclude<Resolved, { status: 'found' }>): string {
  if (r.status === 'invalid') return r.reason;
  if (r.status === 'missing') return 'This ID is not in your Dreda.';
  if (!r.deletedAt) return 'This was deleted.';
  return `This was deleted on ${r.deletedAt.toDate().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.`;
}
