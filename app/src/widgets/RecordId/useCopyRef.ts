'use client';

import { useEffect, useState } from 'react';

/** Copies a ref to the clipboard; `copied` stays true for a moment after. */
export function useCopyRef(value: string | null | undefined) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  async function copy() {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return { copied, copy };
}
