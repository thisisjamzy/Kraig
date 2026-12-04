'use client';

// Planning > Budget on a phone, minimal (Minimal.module.css), top to bottom:
//   1. the month card, laid out like Home's balance card: planned spending
//      (expenses and transfer fees, one money type) as the main figure, a
//      bar against income, then Income expected, Savings planned and Left
//      to plan (or Over income) in smaller type; Details opens the full
//      breakdown, moves between wallets included;
//   2. the baskets, grouped under Income, Expenses, Savings and Transfers
//      (empty groups hidden, each collapsible), no second row of tabs;
//   3. "+ New basket" as a quiet row, then "Money files" (brief 3 Dec 2026,
//      data workflow, 8): a sheet to export last month and this month for
//      an AI chat (download or Copy for AI) and to import the file back.
// Alerts (overdue payments, baskets over plan, items to check) are only in
// Notifications, never on this page.
// Wide screens get the Budget page instead (src/screens/BudgetMonth).

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, FileSpreadsheet } from 'lucide-react';
import { addMonths, monthOf, useMoneyExport } from '@/src/logic/moneyExchange/useMoneyExchange';
import { Modal } from '@/src/widgets/Modal/Modal';
import tabStyles from '@/src/phone/screens/Planning/PlanningTabs.module.css';
import { basketList, monthSummary } from '@/src/logic/planning/basketList';
import { unhealthySpend } from '@/src/shared/budget/unaccounted';
import { useMonthUnaccounted } from '@/src/shared/hooks/useMonthUnaccounted';
import type { PlanningData } from '@/src/logic/planning/useLogic';
import { BasketGroups, BudgetCard } from '@/src/phone/screens/Planning/MinimalParts';
import m from '@/src/phone/screens/Planning/Minimal.module.css';

export function BudgetTab({ month, data }: { month: string; data: PlanningData }) {
  const groups = useMemo(() => basketList(data.budget, data.buckets, new Date()), [data.budget, data.buckets]);
  const summary = monthSummary(data.totals);
  // The month's unhealthy spend: unplanned spending plus unaccounted money.
  const unaccounted = useMonthUnaccounted(month);
  const unhealthy = { ...unhealthySpend(data.budget.flows.unplannedSpent, unaccounted.unaccounted), checks: unaccounted.checks };

  return (
    <>
      <BudgetCard summary={summary} totals={data.totals} currency={data.ctx.display} month={month} unhealthy={unhealthy} />

      {groups.length === 0 ? (
        <div className={`${m.bleed} ${m.section}`}>
          <p className={m.empty}>Nothing planned for this month yet.</p>
        </div>
      ) : null}
      <BasketGroups groups={groups} month={month} newHref="/baskets/new" />
      <MoneyFilesRow />
    </>
  );
}

function MoneyFilesRow() {
  const [open, setOpen] = useState(false);
  return (
    <div className={m.bleed}>
      <div className={`${m.list} ${m.section}`}>
        <button type="button" className={m.quiet} onClick={() => setOpen(true)}>
          <FileSpreadsheet size={16} strokeWidth={2.25} aria-hidden />
          Money files
        </button>
      </div>
      {open && <MoneyFilesSheet onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Mounted only when opened: the export reads every Money record. */
function MoneyFilesSheet({ onClose }: { onClose: () => void }) {
  const money = useMoneyExport();
  const today = monthOf(new Date(), money.timeZone);
  const from = addMonths(today, -1);
  const off = money.busy || money.loading;
  // Plan changes apply from next month in all three (a row's Applies from decides).
  const run = (format: 'xlsx' | 'copy') => void money.exportMonths(from, today, undefined, format).then((name) => name && onClose());
  return (
    <Modal title="Money files" onClose={onClose}>
      <p className={tabStyles.sheetHint}>Last month and this month for your AI chat. Plan changes in the file apply from next month. Bring the file back with Import.</p>
      <div className={tabStyles.sheetList}>
        <button type="button" disabled={off} onClick={() => run('xlsx')}>
          {money.busy ? 'Preparing the file…' : money.loading ? 'Loading…' : 'Download the Money file'}
          <ChevronRight size={16} strokeWidth={2} aria-hidden />
        </button>
        <button type="button" disabled={off} onClick={() => run('copy')}>
          Copy for AI
          <ChevronRight size={16} strokeWidth={2} aria-hidden />
        </button>
        <Link href="/settings/money-import" className={tabStyles.sheetLink}>
          Import a Money file
          <ChevronRight size={16} strokeWidth={2} aria-hidden />
        </Link>
      </div>
    </Modal>
  );
}
