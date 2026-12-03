import type { MockClaim, MockRedemption } from '../../mocks/mockStore';

export type LedgerEntry =
  | { kind: 'claim'; key: string; item: MockClaim }
  | { kind: 'redemption'; key: string; item: MockRedemption };

export type LedgerFilter = 'all' | 'earned' | 'redeemed';

export type LedgerMonth = { monthLabel: string; entries: LedgerEntry[] };

export type StatusTone = 'success' | 'danger' | 'warning';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const formatNumber = (n: number) => n.toLocaleString('en-IN');

/**
 * Mock entries only carry display labels ("24 Sep" + "September 2026"); real API entries will
 * carry ISO timestamps. Until then, derive an orderable yyyymmdd key from the labels.
 */
function sortKey(dateLabel: string, monthLabel: string): number {
  const [day, month] = dateLabel.split(' ');
  const year = Number(monthLabel.split(' ')[1]);
  return year * 10000 + (MONTHS.indexOf(month) + 1) * 100 + Number(day);
}

/** "24 Sep" + "September 2026" -> "24 Sep 2026". Stand-in until entries carry timestamps. */
export function fullDateLabel(dateLabel: string, monthLabel: string): string {
  return `${dateLabel} ${monthLabel.split(' ')[1]}`;
}

/**
 * Settled ledger, newest first. Pending claims are excluded (screens.yaml History dataBindings:
 * approved + rejected only). On the same day a redemption sorts above claims, since it spends
 * points that were already credited; within a type the store's newest-first order is kept
 * (Array.prototype.sort is stable).
 */
export function buildLedger(
  claims: MockClaim[],
  redemptions: MockRedemption[],
  filter: LedgerFilter,
): LedgerEntry[] {
  const rows: { entry: LedgerEntry; key: number; rank: number }[] = [];
  if (filter !== 'redeemed') {
    for (const c of claims) {
      if (c.status === 'pending_approval') continue;
      rows.push({ entry: { kind: 'claim', key: c.id, item: c }, key: sortKey(c.dateLabel, c.monthLabel), rank: 1 });
    }
  }
  if (filter !== 'earned') {
    for (const r of redemptions) {
      rows.push({ entry: { kind: 'redemption', key: r.id, item: r }, key: sortKey(r.dateLabel, r.monthLabel), rank: 0 });
    }
  }
  rows.sort((a, b) => b.key - a.key || a.rank - b.rank);
  return rows.map((r) => r.entry);
}

export function groupByMonth(entries: LedgerEntry[]): LedgerMonth[] {
  const groups: LedgerMonth[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last && last.monthLabel === entry.item.monthLabel) last.entries.push(entry);
    else groups.push({ monthLabel: entry.item.monthLabel, entries: [entry] });
  }
  return groups;
}

export type EntryDisplay = {
  title: string;
  subtitle: string;
  sign: '+' | '−';
  points: number;
  pointsTone: 'earned' | 'void' | 'spent';
  status: { label: string; tone: StatusTone };
};

export function describeEntry(entry: LedgerEntry): EntryDisplay {
  if (entry.kind === 'claim') {
    const c = entry.item;
    const rejected = c.status === 'rejected';
    return {
      title: 'Product Reward',
      subtitle: rejected && c.rejectionNote ? `${c.productName} · ${c.rejectionNote}` : c.productName,
      sign: '+',
      points: c.points,
      pointsTone: rejected ? 'void' : 'earned',
      status: rejected ? { label: 'Rejected', tone: 'danger' } : { label: 'Approved', tone: 'success' },
    };
  }
  const r = entry.item;
  return {
    title: 'Reward Redeemed',
    subtitle: `₹${formatNumber(r.valueInr)} from ${r.dealerName}`,
    sign: '−',
    points: r.points,
    pointsTone: 'spent',
    status: r.status === 'paid' ? { label: 'Paid', tone: 'success' } : { label: 'Requested', tone: 'warning' },
  };
}
