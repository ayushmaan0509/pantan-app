/**
 * MOCK BACKEND STATE — stands in for Firestore + Cloud Functions until api/openapi.yaml is wired.
 *
 * Seeded from xyz-rewards-prototype.html (XYZ -> Pantan). The prototype shows Home before the
 * 24 Sep claim is approved (420 + 100 pending) and Rewards/History after (520), so instead of
 * hard-coding each screen's snapshot this holds one state that the flow moves through:
 *   start 420 (+100 pending) -> claim approved 520 -> redeem 500 -> 20.
 *
 * Point/₹ arithmetic below is the *server's* job (ADR-0003: one implementation, not in UI).
 * It lives here only because this module is the server stand-in; screens must read
 * balance/valueInr from here and never compute them. When the API lands, replace this module's
 * internals with API calls and keep screens unchanged.
 */
import { useSyncExternalStore } from 'react';

export type ClaimStatus = 'pending_approval' | 'approved' | 'rejected';
export type RedemptionStatus = 'requested' | 'paid';

export type MockClaim = {
  id: string;
  productName: string;
  /** Rejection reason shown after the product name in History, e.g. "QR already used". */
  rejectionNote?: string;
  points: number;
  status: ClaimStatus;
  /** Display-ready labels — real data will carry ISO timestamps formatted in the UI. */
  dateLabel: string;
  monthLabel: string;
};

export type MockRedemption = {
  id: string;
  points: number;
  valueInr: number;
  status: RedemptionStatus;
  dealerName: string;
  dateLabel: string;
  monthLabel: string;
};

type State = {
  user: {
    firstName: string;
    fullName: string;
    initials: string;
    roleLabel: string;
    location: string;
    phone: string;
  };
  dealer: { name: string };
  account: { balance: number; valueInr: number; pendingPoints: number };
  /** Flat-cash redemption (rules/reward-rules.yaml rule 12 — no catalogue). */
  redeem: { thresholdPoints: number; rewardValueInr: number };
  claims: MockClaim[];
  redemptions: MockRedemption[];
  hasUnreadNotifications: boolean;
};

const POINT_VALUE_INR = 1;
const TODAY = { dateLabel: '24 Sep', monthLabel: 'September 2026' };

let state: State = recompute({
  user: {
    firstName: 'Ramesh',
    fullName: 'Ramesh Kumar',
    initials: 'RK',
    roleLabel: 'Verified Electrician',
    location: 'Dhanbad',
    phone: '+91 98765 43210',
  },
  dealer: { name: 'ABC Electricals' },
  account: { balance: 420, valueInr: 0, pendingPoints: 0 },
  redeem: { thresholdPoints: 500, rewardValueInr: 500 },
  claims: [
    { id: 'CL-48210', productName: 'Pantan Modular Switch', points: 100, status: 'pending_approval', ...TODAY },
    { id: 'CL-47982', productName: 'Pantan FR Wire 2.5 sq mm', rejectionNote: 'QR already used', points: 40, status: 'rejected', dateLabel: '21 Sep', monthLabel: 'September 2026' },
    { id: 'CL-47610', productName: 'Pantan MCB 32 A', points: 100, status: 'approved', dateLabel: '18 Sep', monthLabel: 'September 2026' },
    { id: 'CL-47105', productName: 'Pantan Ceiling Fan 1200 mm', points: 250, status: 'approved', dateLabel: '12 Sep', monthLabel: 'September 2026' },
    { id: 'CL-46033', productName: 'Pantan 6 A Socket × 4', points: 120, status: 'approved', dateLabel: '14 Aug', monthLabel: 'August 2026' },
  ],
  redemptions: [
    { id: 'RD-2208', points: 500, valueInr: 500, status: 'paid', dealerName: 'ABC Electricals', dateLabel: '20 Aug', monthLabel: 'August 2026' },
  ],
  hasUnreadNotifications: true,
});

function recompute(s: State): State {
  const pendingPoints = s.claims
    .filter((c) => c.status === 'pending_approval')
    .reduce((sum, c) => sum + c.points, 0);
  return {
    ...s,
    account: { ...s.account, valueInr: s.account.balance * POINT_VALUE_INR, pendingPoints },
  };
}

const listeners = new Set<() => void>();

function setState(next: State) {
  state = recompute(next);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMockStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

let nextClaimNumber = 48211;
let nextRedemptionNumber = 2209;

/** Stand-in for POST /claims. Returns the new claim id. */
export function submitClaim(input: { productName: string; points: number }): string {
  const id = `CL-${nextClaimNumber++}`;
  setState({
    ...state,
    claims: [{ id, ...input, status: 'pending_approval', ...TODAY }, ...state.claims],
  });
  return id;
}

/** Stand-in for the dealer approving a claim (happens on the dealer's device in reality). */
export function approveClaim(id: string) {
  const claim = state.claims.find((c) => c.id === id);
  if (!claim || claim.status !== 'pending_approval') return;
  setState({
    ...state,
    account: { ...state.account, balance: state.account.balance + claim.points },
    claims: state.claims.map((c) => (c.id === id ? { ...c, status: 'approved' } : c)),
  });
}

/** Stand-in for POST /redemptions. Returns the new redemption id, or null if under threshold. */
export function requestRedemption(): string | null {
  const { thresholdPoints, rewardValueInr } = state.redeem;
  if (state.account.balance < thresholdPoints) return null;
  const id = `RD-${nextRedemptionNumber++}`;
  setState({
    ...state,
    account: { ...state.account, balance: state.account.balance - thresholdPoints },
    redemptions: [
      { id, points: thresholdPoints, valueInr: rewardValueInr, status: 'requested', dealerName: state.dealer.name, ...TODAY },
      ...state.redemptions,
    ],
  });
  return id;
}

export function markNotificationsRead() {
  if (state.hasUnreadNotifications) setState({ ...state, hasUnreadNotifications: false });
}

export function getClaim(id: string): MockClaim | undefined {
  return state.claims.find((c) => c.id === id);
}
