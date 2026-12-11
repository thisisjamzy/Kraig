'use client';

// Development only: Phase 1 of the money planning brief (revision 4) on
// the sample month (2.1), for comparing with N1, N2 and N8. ?screen=
// overview (the Budget card, rows and callout with the bottom buttons),
// menu-money, menu-time.

import { BottomActions } from '@/src/phone/widgets/BottomActions/BottomActions';
import { MenuSheet } from '@/src/phone/widgets/MenuSheet/MenuSheet';
import { BudgetCard, Callout, MoneyList, MoneyRow } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { ringShare, splitParts, wholePercent } from '@/src/viewmodels/budgetCard';
import { formatMoney } from '@/src/widgets/Money/Money';
import styles from './Preview.module.css';

function Overview() {
  const parts = splitParts(
    [
      { key: 'spending', name: 'Spending', amount: 770_000 },
      { key: 'savings', name: 'Savings', amount: 100_000 },
    ],
    { key: 'left', name: 'Not planned', amount: 115_000 }
  );
  // The planned parts are tones 1 and 2; Not planned is the third grey on N1.
  const shown = parts.map((p) => (p.key === 'left' ? { ...p, tone: 3 as const } : p));
  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1>Budget</h1>
        <span className={styles.chip}>Dec 2026</span>
      </div>
      <BudgetCard
        label="Not planned yet in December"
        pill={`${wholePercent(870_000, 985_000)}% planned`}
        figure={formatMoney(115_000)}
        line="985,000 coming in. 870,000 already has a job."
        parts={shown}
        format={formatMoney}
        stats={[
          { label: 'Paid so far', value: formatMoney(402_000) },
          { label: 'Next 7 days', value: formatMoney(208_000) },
          { label: 'Still to move', value: formatMoney(186_000) },
        ]}
      />
      <h2 className={styles.section}>
        Breakdown <span>4</span>
      </h2>
      <div className={styles.bleed}>
        <MoneyList>
          <MoneyRow name="Expenses" detail="402,000 paid, 368,000 to go" amount={formatMoney(770_000)} caption="52% paid" ring={{ share: ringShare(402_000, 770_000) }} href="#" />
          <MoneyRow name="Income" detail="740,000 received, 245,000 to come" amount={formatMoney(985_000)} caption="75% received" ring={{ share: ringShare(740_000, 985_000) }} href="#" />
          <MoneyRow name="Savings" detail="Emergency fund and New laptop" amount={formatMoney(570_000)} caption="of 1,600,000" ring={{ share: ringShare(570_000, 1_600_000) }} href="#" />
          <MoneyRow name="Transfers" detail="330,000 moved, charges due 612" amount={formatMoney(516_000)} caption="186,000 to go" ring={{ share: ringShare(330_000, 516_000) }} href="#" />
        </MoneyList>
      </div>
      <Callout tone="warning" title="Move 50,000 to UBA by 12 Dec" text="Cheapest: cash out at an MTN agent, deposit at UBA, charge 604." action={{ label: 'Move', href: '#' }} />
      <BottomActions at="/budget" />
    </div>
  );
}

export function MoneyPlanningPreview({ screen }: { screen: string }) {
  if (screen === 'menu-money')
    return (
      <>
        <Overview />
        <MenuSheet pathname="/budget" initialMode="money" onClose={() => undefined} onAdd={() => undefined} />
      </>
    );
  if (screen === 'menu-time')
    return (
      <>
        <Overview />
        <MenuSheet pathname="/projects" initialMode="time" onClose={() => undefined} onAdd={() => undefined} />
      </>
    );
  return <Overview />;
}
