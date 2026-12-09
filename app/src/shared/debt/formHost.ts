'use client';

// Where a debt form shows (brief "Debts rebuild", Phase 8). On phones a
// form is a page of its own (FormFrame). From 768px up the same form opens
// over the page: New debt and Plan a debt in a centred step dialog (W4),
// the quick actions in a side sheet (W5). The web page provides a host
// here; the phone FormFrame hands its parts to it. No host: a page.

import { createContext, useContext, type ReactNode } from 'react';

export interface HostedForm {
  title: string;
  steps?: { at: number; total: number; name: string; names?: string[] };
  /** Close, asking "Discard?" first when something was filled in. */
  close: () => void;
  onBack?: () => void;
  primary: { label: string; busy?: boolean; busyLabel?: string; onClick: () => void };
  error?: string | null;
  body: ReactNode;
  /** The discard confirmation, when it is showing. */
  confirm: ReactNode;
}

export const FormHostContext = createContext<((form: HostedForm) => ReactNode) | null>(null);

export function useFormHost() {
  return useContext(FormHostContext);
}
