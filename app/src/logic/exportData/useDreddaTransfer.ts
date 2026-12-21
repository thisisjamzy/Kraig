'use client';

// "Move to Dredda" on Export data: reads every money record the signed-in
// user has, all time, and downloads it as one dreda-transfer zip
// (shared/exchange/transfer/build.ts, docs/DREDA-TRANSFER-FORMAT.md).
// Subcollections are read by listing each parent, as useLogic.ts does.
// Read only: nothing is written.

import { useState } from 'react';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/src/shared/config/firebaseClient';
import { useFirebaseUser } from '@/src/shared/hooks/useFirebaseUser';
import { buildTransfer, STATS_COLLECTIONS, TRANSFER_COLLECTIONS, type TransferFileEntry } from '@/src/shared/exchange/transfer/build';
import pkg from '@/package.json';

export interface TransferProgress {
  done: number;
  total: number;
  /** What is being read now, in plain words. */
  label: string;
}

export interface TransferResult {
  fileName: string;
  files: TransferFileEntry[];
  records: number;
  warnings: number;
}

const SUBCOLLECTIONS: Record<string, string[]> = { goals: ['lineItems'], debts: ['repayments', 'activity'] };

const appVersion = () => {
  const sha = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA;
  return sha ? `${pkg.version}+${sha.slice(0, 7)}` : pkg.version;
};

function download(bytes: Uint8Array, fileName: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useDreddaTransfer() {
  const { user } = useFirebaseUser();
  const uid = user?.uid;
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [result, setResult] = useState<TransferResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!uid || progress) return;
    setError(null);
    setResult(null);
    const db = getFirebaseFirestore();
    const docs: { path: string; data: Record<string, unknown> }[] = [];
    const tops = TRANSFER_COLLECTIONS.filter((c) => !c.collection.includes('/') && !c.docIds).map((c) => c.collection);
    const settingsIds = TRANSFER_COLLECTIONS.find((c) => c.collection === 'settings')?.docIds ?? [];
    let done = 0;
    let total = settingsIds.length + tops.length + STATS_COLLECTIONS.length;
    const step = (label: string) => setProgress({ done, total, label });
    try {
      for (const id of settingsIds) {
        step(`Settings (${id})`);
        const snap = await getDoc(doc(db, 'users', uid, 'settings', id));
        if (snap.exists()) docs.push({ path: `settings/${id}`, data: snap.data() });
        done++;
      }
      const parents: Record<string, string[]> = {};
      for (const name of [...tops, ...STATS_COLLECTIONS]) {
        step(name);
        const snap = await getDocs(collection(db, 'users', uid, name));
        for (const d of snap.docs) docs.push({ path: `${name}/${d.id}`, data: d.data() });
        if (SUBCOLLECTIONS[name]) {
          parents[name] = snap.docs.map((d) => d.id);
          total += parents[name].length * SUBCOLLECTIONS[name].length;
        }
        done++;
      }
      // Each parent's own subcollections, one after another (a household has a handful).
      for (const [name, ids] of Object.entries(parents)) {
        for (const id of ids) {
          for (const sub of SUBCOLLECTIONS[name]) {
            step(`${name === 'goals' ? 'Basket items' : sub === 'repayments' ? 'Repayments' : 'Debt activity'}`);
            const snap = await getDocs(collection(db, 'users', uid, name, id, sub));
            for (const d of snap.docs) docs.push({ path: `${name}/${id}/${sub}/${d.id}`, data: d.data() });
            done++;
          }
        }
      }
      setProgress({ done, total, label: 'Making the file' });
      const built = await buildTransfer({ docs, exportId: crypto.randomUUID(), exportedAt: new Date(), appVersion: appVersion(), fallbackTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      download(built.zip, built.fileName);
      setResult({ fileName: built.fileName, files: built.manifest.files, records: built.manifest.files.reduce((s, f) => s + f.count, 0), warnings: built.manifest.warnings.length });
    } catch (err) {
      console.error('[Move to Dredda] export failed', err);
      setError(err instanceof Error ? `The file was not made: ${err.message}` : 'The file was not made. Try again.');
    } finally {
      setProgress(null);
    }
  }

  return { run, progress, result, error, busy: progress !== null };
}
