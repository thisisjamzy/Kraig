// "Link items to incomes" (brief "income links", 7 Dec 2026, Part 7), the
// pure part: for the month, the items not linked yet grouped by the wallet
// they are paid from, with the recurring income lines that arrive in that
// wallet. A wallet with exactly one recurring income: its items are
// proposed for it, ticked. A wallet with several: the items are listed for
// the user to choose, per item or in bulk. Nothing is linked here.
// Tested in test/incomeLinks.test.ts.

export interface HelperItem {
  bucketId: string;
  bucketName: string;
  itemId: string;
  name: string;
  planned: number;
  accountId: string | null;
  linked: boolean;
  recurring: boolean;
}

export interface HelperLine {
  lineId: string;
  name: string;
  accountId: string | null;
  recurring: boolean;
}

export interface WalletGroup {
  walletId: string;
  lines: HelperLine[];
  /** The one recurring line, when there is exactly one. */
  proposed: string | null;
  items: HelperItem[];
}

export function linkHelperGroups(items: HelperItem[], lines: HelperLine[]): { groups: WalletGroup[]; noWallet: number; noIncome: number } {
  const recurringByWallet = new Map<string, HelperLine[]>();
  for (const l of lines) {
    if (!l.recurring || !l.accountId) continue;
    recurringByWallet.set(l.accountId, [...(recurringByWallet.get(l.accountId) ?? []), l]);
  }
  const groups = new Map<string, WalletGroup>();
  let noWallet = 0;
  let noIncome = 0;
  for (const i of items) {
    if (i.linked) continue;
    if (!i.accountId) {
      noWallet++;
      continue;
    }
    const ls = recurringByWallet.get(i.accountId);
    if (!ls?.length) {
      noIncome++;
      continue;
    }
    const g = groups.get(i.accountId) ?? { walletId: i.accountId, lines: ls, proposed: ls.length === 1 ? ls[0].lineId : null, items: [] };
    g.items.push(i);
    groups.set(i.accountId, g);
  }
  for (const g of groups.values()) g.items.sort((a, b) => a.bucketName.localeCompare(b.bucketName) || a.name.localeCompare(b.name));
  return { groups: [...groups.values()].sort((a, b) => Number(a.proposed === null) - Number(b.proposed === null)), noWallet, noIncome };
}
