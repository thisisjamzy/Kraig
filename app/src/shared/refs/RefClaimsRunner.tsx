'use client';

// Settles ref claims left open by a session that closed while offline
// (shared/refs/claims.ts): once when the app starts signed in, and again
// whenever the device comes back online.

import { useEffect } from 'react';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { resumeRefClaims } from './registry';

export function RefClaimsRunner() {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    const run = () => {
      if (navigator.onLine) void resumeRefClaims(uid);
    };
    run();
    window.addEventListener('online', run);
    return () => window.removeEventListener('online', run);
  }, [uid]);
  return null;
}
