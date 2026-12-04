'use client';

// Search by ID (brief 3 Dec 2026, data workflow, 1.3): when the search text
// reads as a ref, look it up and offer its record first.

import { useEffect, useState } from 'react';
import { parseRef, refProblemText } from './format';
import { resolveRef, unresolvedText, type Resolved } from './resolve';

export type RefSearch =
  | { state: 'none' }
  | { state: 'looking'; ref: string }
  | { state: 'found'; ref: string; href: string; label: string }
  | { state: 'notFound'; ref: string; message: string };

export function useRefSearch(uid: string | undefined, text: string): RefSearch {
  const parsed = parseRef(text);
  const key = parsed.ok ? `${parsed.ref}${parsed.occurrenceKey ? `@${parsed.occurrenceKey}` : ''}` : null;
  const [result, setResult] = useState<{ key: string; resolved: Resolved } | null>(null);

  useEffect(() => {
    if (!uid || !key) return;
    let live = true;
    resolveRef(uid, key)
      .then((resolved) => live && setResult({ key, resolved }))
      .catch(() => live && setResult({ key, resolved: { status: 'missing', ref: key } }));
    return () => {
      live = false;
    };
  }, [uid, key]);

  // A typed ID with a wrong last character is worth saying so; only when it
  // looks like an ID (a hyphen), so a word like "projects" is just searched.
  if (!parsed.ok) {
    return parsed.problem === 'check' && parsed.text.includes('-') ? { state: 'notFound', ref: parsed.text.toUpperCase(), message: refProblemText('check') } : { state: 'none' };
  }
  // A plain word can read as a ref by chance ("projects"); it only shows
  // when it opens a record, unless it looks like an ID (a hyphen or digit).
  const looksLikeId = /[-\d]/.test(text);
  if (!result || result.key !== key) return looksLikeId ? { state: 'looking', ref: key! } : { state: 'none' };
  const r = result.resolved;
  if (r.status === 'found') return { state: 'found', ref: key!, href: r.href, label: r.label };
  return looksLikeId ? { state: 'notFound', ref: key!, message: unresolvedText(r) } : { state: 'none' };
}
