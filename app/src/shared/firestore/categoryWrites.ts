"use client";

// A category made from a picker (the transaction forms' "Add category",
// owner, 25 Nov 2026): a name and its money type, the rest as Settings'
// Create category leaves it. It is an ordinary category from then on, so
// it shows in every later picker of that type.

import { categoryRef } from "./refs";
import { guardWrite } from "./writeGuard";
import { setDocWithRef } from '@/src/shared/refs/registry';

export type CategoryKind = "Expense" | "Income" | "Savings";

async function createCategoryWrite(
  uid: string,
  name: string,
  transactionType: CategoryKind,
): Promise<string> {
  const id = crypto.randomUUID();
  await setDocWithRef(uid, 'category', categoryRef(uid, id), {
    name: name.trim(),
    transactionType,
    group: null,
    notes: "",
    archived: false,
  });
  return id;
}

/** Unguarded: only for bulk imports (the Money file import). */
export const createCategoryImportWrite = createCategoryWrite;

// Guarded against double submits (writeGuard.ts).
export const quickCreateCategory = guardWrite(
  "quickCreateCategory",
  createCategoryWrite,
);
