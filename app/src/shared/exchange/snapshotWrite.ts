// Saving and reading an export's snapshot, inline or in pages
// (snapshotStore.ts has the rule).

import { useMemo } from 'react';
import { setDoc } from 'firebase/firestore';
import { exportPartRef, exportPartsRef, exportRef } from '@/src/shared/firestore/refs';
import { useFirestoreCollection } from '@/src/shared/firestore/hooks';
import type { FirestoreExportSnapshot } from '@/src/shared/firestore/types';
import { packSnapshot, unpackSnapshot, type SnapshotPart, type SnapshotSheets } from './snapshotStore';

/** The pages first, then the export document: a document that says `parts: n` always has its pages. */
export async function saveExportSnapshot(uid: string, exportId: string, fields: Record<string, unknown>, sheets: SnapshotSheets): Promise<void> {
  const packed = packSnapshot(sheets);
  for (let i = 0; i < packed.parts.length; i++) await setDoc(exportPartRef(uid, exportId, i), packed.parts[i]);
  await setDoc(exportRef(uid, exportId), { ...fields, sheets: packed.sheets, ...(packed.parts.length ? { parts: packed.parts.length } : {}) } as never);
}

/** An export's whole snapshot: its own sheets, or its pages once they have loaded. */
export function useExportSheets(uid: string | null | undefined, exp: Pick<FirestoreExportSnapshot, 'id' | 'sheets' | 'parts'> | null | undefined): { sheets: SnapshotSheets | null; loading: boolean } {
  const paged = Boolean(uid && exp?.parts);
  const id = exp?.id;
  const q = useMemo(() => (paged && uid && id ? exportPartsRef(uid, id) : null), [paged, uid, id]);
  const parts = useFirestoreCollection<SnapshotPart>(q);
  return useMemo(() => {
    if (!exp) return { sheets: null, loading: false };
    if (!paged) return { sheets: (exp.sheets ?? {}) as SnapshotSheets, loading: false };
    // A missing page leaves its rows without a snapshot: they fall back to
    // the Last changed check, as a file with no snapshot does.
    if (parts.loading) return { sheets: null, loading: true };
    return { sheets: unpackSnapshot(exp.sheets as SnapshotSheets, parts.data), loading: false };
  }, [exp, paged, parts.loading, parts.data]);
}
