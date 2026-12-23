import type { PartyRef, RedemptionState } from '@/api';

/**
 * The receiver side of redemption (build spec §9.4 #36–39, §9.5 #47): one component per screen,
 * parameterised by the receiving role. Dealers receive from electricians, distributors from
 * their dealers. Everything role-specific (routes, copy keys, small layout differences the
 * HTML makes between the two) lives here.
 */
export type ReceiverRole = 'DEALER' | 'DISTRIBUTOR';

export const RECEIVERS = {
  DEALER: {
    routes: {
      list: 'DealerRequests',
      detail: 'DealerRequestDetail',
      cancel: 'DealerCancelNotice',
      reported: 'DealerReported',
      history: 'DealerHistory',
    },
    /** receiver.json keys that differ between DealerX.html and DistX.html. */
    copy: {
      intro: 'requests.introDealer',
      empty: 'requests.emptyBodyDealer',
      cancelInfo: 'cancel.infoDealer',
    },
    /** DealerRequests shows "PAN-10245 · 4:20 PM" in IN PROGRESS; DistRequests "DL-2231 · Today, 5:10 PM". */
    inProgressDateTime: false,
  },
  DISTRIBUTOR: {
    routes: {
      list: 'DistRequests',
      detail: 'DistRequestDetail',
      cancel: 'DistCancelNotice',
      reported: 'DistReported',
      history: 'DistHistory',
    },
    copy: {
      intro: 'requests.introDistributor',
      empty: 'requests.emptyBodyDistributor',
      cancelInfo: 'cancel.infoDistributor',
    },
    inProgressDateTime: true,
  },
} as const;

/** Which receiver screen shows a redemption in a given state. */
export type ReceiverScreen = 'detail' | 'cancel' | 'reported';

export function screenFor(state: RedemptionState): ReceiverScreen {
  switch (state) {
    case 'HELD':
    case 'CASH_GIVEN':
    case 'COMPLETED':
    case 'RETURNED':
      // ADR-0014: Give cash / Decline, waiting for the slide, and how it ended.
      return 'detail';
    case 'CANCELLED_RETURNING':
      // Only redemptions cancelled before ADR-0014 can still be reported.
      return 'cancel';
    case 'DISPUTED':
    case 'RESOLVED_RECEIVER':
    case 'RESOLVED_REDEEMER':
      return 'reported';
  }
}

/**
 * Electricians are people (round avatar in DealerRequestDetail.html); dealers are businesses
 * (16 dp rounded-square avatar in DistRequestDetail.html).
 */
export const isPerson = (p: PartyRef) => p.role === 'ELECTRICIAN';
