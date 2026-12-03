/**
 * MOCK notification inbox until the FCM-delivered feed exists (ADR-0005 §5; claim/redemption
 * status-change events and new promotions, api/openapi.yaml). Copy from
 * xyz-rewards-prototype.html #Notifications, XYZ -> Pantan. Labels are display-ready; real items
 * will carry ISO timestamps formatted in the UI.
 */

export type NotificationKind =
  | 'claim_approved'
  | 'claim_rejected'
  | 'claim_submitted'
  | 'redemption_requested'
  | 'promotion';

export type MockNotification = {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  timeLabel: string;
  section: 'today' | 'earlier';
  unread: boolean;
  claimId?: string;
  promotionId?: string;
};

export const mockNotifications: MockNotification[] = [
  {
    id: 'NT-9012',
    kind: 'claim_approved',
    title: 'Claim Approved',
    body: 'Your product claim has been approved. 100 points have been added to your account.',
    timeLabel: '4:15 PM',
    section: 'today',
    unread: true,
    // Pantan Modular Switch, +100 points, ABC Electricals — the only entry point to Claim Approved.
    claimId: 'CL-48210',
  },
  {
    id: 'NT-9013',
    kind: 'redemption_requested',
    title: 'Reward Request',
    body: 'Your ₹500 reward request has been submitted.',
    timeLabel: '4:20 PM',
    section: 'today',
    unread: true,
  },
  {
    id: 'NT-8977',
    kind: 'promotion',
    title: 'New Offer',
    body: 'Check out the latest Pantan reward campaign — Double Points Week.',
    timeLabel: '20 Sep',
    section: 'earlier',
    unread: false,
    promotionId: 'PR-1042',
  },
  {
    id: 'NT-8981',
    kind: 'claim_rejected',
    title: 'Claim Not Approved',
    body: 'Your claim for Pantan FR Wire was rejected: QR code already used.',
    timeLabel: '21 Sep',
    section: 'earlier',
    unread: false,
    claimId: 'CL-47982',
  },
  {
    id: 'NT-8960',
    kind: 'claim_submitted',
    title: 'Claim Submitted',
    body: 'Your claim for Pantan MCB 32 A is waiting for dealer approval.',
    timeLabel: '18 Sep',
    section: 'earlier',
    unread: false,
    claimId: 'CL-47610',
  },
];
