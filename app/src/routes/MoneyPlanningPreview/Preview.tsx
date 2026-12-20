'use client';

// Development only: Phase 1 of the money planning brief (revision 4) on
// the sample month (2.1), for comparing with N1, N2 and N8. ?screen=
// overview (the Budget card, rows and callout with the bottom buttons),
// menu-money, menu-time; Phase 2: budget, expenses, income, savings,
// transfers (the real Budget pages on the sample month).

import { useState } from 'react';
import { BudgetWebLayout } from '@/src/screens/BudgetWeb/BudgetWebScreen';
import { webBudget } from '@/src/viewmodels/webBudget';
import { BottomActions } from '@/src/phone/widgets/BottomActions/BottomActions';
import { MenuSheet } from '@/src/phone/widgets/MenuSheet/MenuSheet';
import { BudgetCard, Callout, MoneyList, MoneyRow } from '@/src/widgets/MoneyPlanning/MoneyPlanning';
import { ringShare, splitParts, wholePercent } from '@/src/viewmodels/budgetCard';
import { formatMoney } from '@/src/widgets/Money/Money';
import { BudgetPageLayout } from '@/src/phone/screens/Budget/BudgetPages';
import { areaPage, movesBanner, overviewPage, type BudgetArea } from '@/src/viewmodels/budgetPages';
import { moneyMonth } from '@/src/viewmodels/moneyMonth';
import { sampleMonth, SAMPLE_TODAY } from '@/src/viewmodels/moneyMonthSample';
import { cameroonRates } from '@/src/shared/fees/cameroonRates';
import { GoalLayout } from '@/src/phone/screens/Goal/GoalScreen';
import { GoalForm } from '@/src/phone/screens/Goal/GoalForm';
import { addMoneyHint, addMoneyOptions, goalDetail } from '@/src/viewmodels/goalDetail';
import type { GoalView } from '@/src/logic/goal/useLogic';
import { MoveLayout } from '@/src/phone/screens/Move/MoveScreen';
import { BasketLayout } from '@/src/phone/screens/Basket/BasketScreen';
import { ItemLayout } from '@/src/phone/screens/Basket/ItemScreen';
import { ItemForm } from '@/src/phone/screens/Basket/ItemForm';
import { BasketForm } from '@/src/phone/screens/Basket/BasketForm';
import { MovePaymentSheet } from '@/src/widgets/MovePayment/MovePaymentSheet';
import { PaymentsCalendar } from '@/src/phone/screens/Payments/PaymentsCalendar';
import type { MonthPayment } from '@/src/logic/planning/usePaymentsTab';
import { basketMonthSummary } from '@/src/viewmodels/basketMonthSummary';
import { basketDetail, basketOverview, itemDetail } from '@/src/viewmodels/basketDetail';
import { chargeHint, forecastCharge, moveDetail, resolutionAmount, resolutionChoices } from '@/src/viewmodels/moveDetail';
import { IncomeLineLayout } from '@/src/phone/screens/IncomeLine/IncomeLineScreen';
import { IncomeLineForm } from '@/src/phone/screens/IncomeLine/IncomeLineForm';
import { incomeLineDetail } from '@/src/viewmodels/incomeLineDetail';
import styles from './Preview.module.css';

const SAMPLE_WALLETS: Record<string, { name: string; type: string; balance: number; feeRates: ReturnType<typeof cameroonRates> }> = {
  sgc: { name: 'SGC', type: 'Bank', balance: 180_000, feeRates: cameroonRates('bank', 'SGC') },
  uba: { name: 'UBA', type: 'Bank', balance: 12_000, feeRates: cameroonRates('bank', 'UBA') },
  mtn: { name: 'MTN MoMo', type: 'Mobile Money', balance: 128_000, feeRates: cameroonRates('mtn_momo') },
  afl: { name: 'Afriland savings', type: 'Savings Account', balance: 570_000, feeRates: cameroonRates('bank', 'Afriland') },
};

function useSampleBanner(b: ReturnType<typeof movesBanner>) {
  const [hidden, setHidden] = useState(false);
  return b && !hidden ? { ...b, onHide: () => setHidden(true) } : null;
}

function SamplePage({ area, all = null }: { area: BudgetArea | 'overview'; all?: string | null }) {
  const input = sampleMonth();
  const ctx = { input, month: moneyMonth(input), fmt: formatMoney, walletName: (id: string) => SAMPLE_WALLETS[id]?.name ?? id };
  const type = (id: string) => SAMPLE_WALLETS[id]?.type ?? null;
  const page = area === 'overview' ? overviewPage(ctx) : areaPage(area, ctx, type, Boolean(all));
  const banner = useSampleBanner(movesBanner(ctx));
  const path = area === 'overview' ? '/budget' : `/budget/${area}`;
  return (
    <>
      <BudgetPageLayout area={area} month="2026-12" setMonth={() => undefined} page={page} banner={banner} all={all} withMonth={(h) => h} loading={false} />
      <BottomActions at={path} />
    </>
  );
}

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

function SampleIncomeLine({ id }: { id: string }) {
  const input = sampleMonth();
  const ctx = { input, month: moneyMonth(input), fmt: formatMoney, walletName: (w: string) => SAMPLE_WALLETS[w]?.name ?? w };
  const bond = id === 'bond';
  const detail = incomeLineDetail(ctx, id, bond ? [{ id: 'c1', amount: 25_000, date: new Date(2026, 5, 20), walletId: 'uba' }] : [], bond ? { id: 'bond-buy', name: 'Treasury bond, 3 years', amount: 500_000, date: new Date(2026, 5, 12), walletId: 'sgc' } : null);
  return (
    <>
      <IncomeLineLayout detail={detail} loading={false} withMonth={(h) => h} />
      <BottomActions at={`/budget/income/${id}`} />
    </>
  );
}

function SampleGoal({ id, view, sheet = false }: { id: string; view: GoalView; sheet?: boolean }) {
  const input = sampleMonth();
  const goal = input.goals.find((g) => g.id === id)!;
  const moves = input.contributions.filter((c) => c.goalId === id).map((c, i) => ({ id: `m${i}`, amount: c.amount, date: c.date, fromWalletId: c.debtId ? 'afl' : 'sgc', debtId: c.debtId ?? null }));
  const walletName = (w: string) => SAMPLE_WALLETS[w]?.name ?? w;
  const detail = goalDetail({ goal, moves, incomeLines: input.incomeLines, today: SAMPLE_TODAY, currency: 'XAF', fmt: formatMoney, walletName, debtName: () => 'Afriland loan' });
  const amount = detail.stillThisMonth;
  const wallets = Object.entries(SAMPLE_WALLETS).map(([wid, w]) => ({ id: wid, name: w.name, type: w.type, balance: w.balance, feeRates: w.feeRates }));
  const options = addMoneyOptions({ amount, goalWalletId: goal.walletId, wallets, fmt: formatMoney, walletName });
  const noop = () => undefined;
  const add = { open: sheet, openAdd: noop, close: noop, amount: String(amount), setAmount: noop, hint: addMoneyHint(amount, detail.stillThisMonth, detail.plan.planned, formatMoney), options, picked: options.find((o) => o.cheapest)?.key ?? null, setChoice: noop, loans: [], loanId: null, setLoanId: noop, saving: false, submit: async () => undefined, label: `Add ${formatMoney(amount)}` };
  return <GoalLayout detail={detail} loading={false} view={view} onView={noop} editHref={`/budget/savings/${id}/edit`} onArchive={noop} add={add} />;
}

function SampleMove({ moveKey, sheet }: { moveKey: string; sheet?: 'record' | 'resolve' }) {
  const input = sampleMonth();
  const ctx = { input, month: moneyMonth(input), fmt: formatMoney, walletName: (w: string) => SAMPLE_WALLETS[w]?.name ?? w };
  const detail = moveDetail(ctx, moveKey, { wallet: (id) => input.wallets.find((w) => w.id === id), balance: (id) => SAMPLE_WALLETS[id]?.balance ?? null, walletType: (id) => SAMPLE_WALLETS[id]?.type ?? null })!;
  const m = detail.move;
  const fromW = input.wallets.find((w) => w.id === m.fromWalletId);
  const toW = input.wallets.find((w) => w.id === m.toWalletId);
  const way = detail.chosen ?? 'direct';
  const forecast = forecastCharge(fromW, toW, m.toGo, way);
  const noop = () => undefined;
  const picked = moveKey === 'sgc>uba' ? ['tv'] : [];
  const record = { open: sheet === 'record', openRecord: noop, close: noop, amount: String(m.toGo), setAmount: noop, way, setWay: noop, ways: detail.ways, date: '2026-12-09', setDate: noop, charge: forecast === null ? '' : String(forecast), setCharge: noop, hint: chargeHint(forecast, formatMoney), askMonth: false, forMonth: m.month, setForMonth: noop, months: [m.month], saving: false, submit: async () => undefined };
  const resolve = { open: sheet === 'resolve', openResolve: noop, close: noop, lead: detail.lead, choices: resolutionChoices(ctx, m, picked), how: 'from_wallet' as const, setHow: noop, shares: m.shares.filter((x) => !x.savings).map((x) => ({ id: x.itemId, name: x.name, amount: x.amount })), items: picked, toggleItem: noop, amount: String(resolutionAmount(m, picked)), setAmount: noop, via: '', setVia: noop, wallets: [], currency: 'XAF', saving: false, submit: async () => undefined };
  return <MoveLayout detail={detail} loading={false} back="/budget/transfers" way={way} onWay={noop} record={record} resolve={resolve} />;
}

function sampleCtx() {
  const input = sampleMonth();
  return { input, month: moneyMonth(input), fmt: formatMoney, walletName: (w: string) => SAMPLE_WALLETS[w]?.name ?? w };
}
const sampleBalance = (id: string) => SAMPLE_WALLETS[id]?.balance ?? null;

function SampleBasket({ view }: { view: 'items' | 'activity' }) {
  const detail = basketDetail(sampleCtx(), 'bills', sampleBalance);
  // An item retired before December still shows, muted (brief 19 Dec 2026).
  const overview = basketOverview({
    basket: { id: 'bills', name: 'Bills', type: 'Expense', kind: 'Fixed', notes: 'Paid on the first working day.' },
    month: '2026-12',
    summary: basketMonthSummary({
      lines: [
        { itemId: 'rent', name: 'Rent', planned: 250_000, actual: 250_000, transactionIds: ['t1'], transferIds: [] },
        { itemId: 'internet', name: 'Internet', planned: 50_000, actual: 0, transactionIds: [], transferIds: [] },
        { itemId: 'electricity', name: 'Electricity', planned: 12_000, actual: 0, transactionIds: [], transferIds: [] },
        { itemId: 'water', name: 'Water', planned: 8_000, actual: 8_000, transactionIds: ['t2'], transferIds: [] },
        { itemId: 'tv', name: 'TV subscription', planned: 54_000, actual: 54_000, transactionIds: ['t3'], transferIds: [] },
        { itemId: 'phone', name: 'Phone plan', planned: 146_000, actual: 0, transactionIds: [], transferIds: [] },
      ],
      items: [{ id: 'gym', name: 'Gym', retired: true, lastPlan: 15_000 }],
      offPlan: { amount: 0, count: 0 },
    }),
    fundingName: 'Salary',
    fmt: formatMoney,
  });
  return <BasketLayout detail={detail} overview={overview} loading={false} view={view} onView={() => undefined} addHref="/budget/item/new?basket=bills" month="2026-12" />;
}

/** A basket with nothing planned in December but money recorded against it: never a blank page. */
function SampleBasketNotPlanned() {
  const overview = basketOverview({
    basket: { id: 'car', name: 'Car', type: 'Expense', kind: 'Variable' },
    month: '2026-12',
    summary: basketMonthSummary({
      lines: [],
      items: [
        { id: 'fuel', name: 'Fuel', retired: false, lastPlan: 40_000 },
        { id: 'service', name: 'Service', retired: false, lastPlan: 60_000 },
      ],
      offPlan: { amount: 12_000, count: 2 },
    }),
    fundingName: null,
    fmt: formatMoney,
  });
  return <BasketLayout detail={null} overview={overview} loading={false} view="items" onView={() => undefined} addHref="/budget/item/new?basket=car" month="2026-12" />;
}

function SampleItem({ ask }: { ask?: boolean }) {
  const detail = itemDetail(sampleCtx(), 'bills', ask ? 'phone' : 'internet', sampleBalance, { amount: 50_000, date: new Date(2026, 10, 12), walletId: 'uba' });
  const phone = { name: 'Phone plan', month: '2026-12', due: new Date(2026, 11, 15), recurring: true, amount: 146_000 };
  return (
    <>
      <ItemLayout detail={detail} loading={false} month="2026-12" payHref="/add-transaction" onChangeDate={() => undefined} />
      {ask && <MovePaymentSheet payment={phone} to={new Date(2026, 11, 18)} busy={false} onMove={() => undefined} onCancel={() => undefined} />}
    </>
  );
}

function SampleWebBudget({ area }: { area: BudgetArea }) {
  const input = sampleMonth();
  const ctx = { input, month: moneyMonth(input), fmt: formatMoney, walletName: (id: string) => SAMPLE_WALLETS[id]?.name ?? id };
  const banner = useSampleBanner(movesBanner(ctx));
  const view = webBudget(ctx, area, (id) => SAMPLE_WALLETS[id]?.type ?? null);
  return (
    <div style={{ padding: 32, maxWidth: 1200 }}>
      <BudgetWebLayout banner={banner} view={view} area={area} onPick={() => undefined} />
    </div>
  );
}

function SampleCalendar() {
  const [dropped, setDropped] = useState<{ name: string; to: Date } | null>(null);
  const pay = (id: string, name: string, amount: number, day: number, status: MonthPayment['status'] = 'upcoming'): MonthPayment => ({ id, bucketId: 'bills', bucketName: 'Monthly bills', itemId: id, name, categoryId: null, categoryName: '', categoryType: 'Expense', frequency: 'Monthly', method: '', accountId: 'uba', toAccountId: null, charges: null, amount, paid: status === 'paid' ? amount : 0, remaining: status === 'paid' ? 0 : amount, due: new Date(2026, 11, day), dueKey: `2026-12-${day}`, status, movedFrom: null, recurring: true });
  const payments = [pay('rent', 'Rent', 250_000, 1, 'paid'), pay('internet', 'Internet', 50_000, 12), pay('phone', 'Phone plan', 146_000, 15)];
  return (
    <>
      <PaymentsCalendar month="2026-12" onMonth={() => undefined} payments={payments} onOpen={() => undefined} onDrop={(p, to) => setDropped({ name: p.name, to })} />
      {dropped && <MovePaymentSheet payment={{ name: dropped.name, month: '2026-12', due: new Date(2026, 11, 15), recurring: true, amount: 146_000 }} to={dropped.to} busy={false} onMove={() => setDropped(null)} onCancel={() => setDropped(null)} />}
    </>
  );
}

export function MoneyPlanningPreview({ screen }: { screen: string }) {
  if (screen === 'calendar') return <SampleCalendar />;
  if (screen.startsWith('web-')) return <SampleWebBudget area={screen.slice(4) as BudgetArea} />;
  if (screen === 'basket') return <SampleBasket view="items" />;
  if (screen === 'basket-activity') return <SampleBasket view="activity" />;
  if (screen === 'basket-not-planned') return <SampleBasketNotPlanned />;
  if (screen === 'item') return <SampleItem />;
  if (screen === 'move-ask') return <SampleItem ask />;
  if (screen === 'item-new') return <ItemForm />;
  if (screen === 'basket-new') return <BasketForm />;
  if (screen === 'move') return <SampleMove moveKey="mtn>uba" />;
  if (screen === 'move-record') return <SampleMove moveKey="mtn>uba" sheet="record" />;
  if (screen === 'move-resolve') return <SampleMove moveKey="sgc>uba" sheet="resolve" />;
  if (screen === 'move-sgc') return <SampleMove moveKey="sgc>uba" />;
  if (screen === 'goal') return <SampleGoal id="ef" view="plan" />;
  if (screen === 'goal-history') return <SampleGoal id="ef" view="history" />;
  if (screen === 'goal-add') return <SampleGoal id="ef" view="plan" sheet />;
  if (screen === 'goal-laptop') return <SampleGoal id="laptop" view="plan" />;
  if (screen === 'goal-new') return <GoalForm />;
  if (screen === 'income-salary') return <SampleIncomeLine id="salary" />;
  if (screen === 'income-shop') return <SampleIncomeLine id="shop" />;
  if (screen === 'income-bond') return <SampleIncomeLine id="bond" />;
  if (screen === 'income-new') return <IncomeLineForm />;
  if (screen === 'expenses-covered') return <SamplePage area="expenses" all="covered" />;
  if (screen === 'budget') return <SamplePage area="overview" />;
  if (screen === 'expenses' || screen === 'income' || screen === 'savings' || screen === 'transfers') return <SamplePage area={screen} />;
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
