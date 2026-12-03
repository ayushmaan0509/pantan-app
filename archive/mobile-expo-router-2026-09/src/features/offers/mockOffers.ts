/**
 * MOCK promotions feed until it comes from the API (GET /promotions, api/openapi.yaml;
 * Promotion per spec/domain/promotion.schema.json). Copy from xyz-rewards-prototype.html #Offers,
 * XYZ -> Pantan.
 */
import type { Promotion, PromotionKind } from './types';

/** The mock world's "today" (matches mockStore's 24 Sep); use Date.now() once data is live. */
export const MOCK_NOW = new Date('2026-09-24T12:00:00+05:30').getTime();

export const doublePointsWeek: Promotion = {
  id: 'PR-1042',
  kind: 'reward_campaign',
  title: 'Double Points Week',
  body: '2× points on Pantan switches & sockets.',
  ctaLabel: 'Start scanning',
  ctaTarget: 'scan',
  startsAt: '2026-09-23T00:00:00+05:30',
  endsAt: '2026-09-30T12:00:00+05:30',
  rewardMultiplier: 2,
  bonusPoints: null,
  showOnHomeCarousel: true,
  status: 'active',
};

export const mockPromotions: Promotion[] = [
  doublePointsWeek,
  {
    id: 'PR-1039',
    kind: 'new_product',
    title: 'New: Pantan Fan Regulator',
    body: 'A compact step regulator for all Pantan ceiling fans. See specs in the catalogue.',
    ctaLabel: 'Know more',
    ctaTarget: 'catalogue',
    startsAt: '2026-09-22T12:00:00+05:30',
    endsAt: null,
    status: 'active',
  },
  {
    id: 'PR-1036',
    kind: 'offer',
    title: 'Festive Bonus: +50 Points',
    body: 'Scan 10 eligible Pantan products in October and get 50 bonus points.',
    ctaLabel: 'Know more',
    ctaTarget: 'scan',
    startsAt: '2026-09-19T12:00:00+05:30',
    endsAt: null,
    bonusPoints: 50,
    status: 'active',
  },
  {
    id: 'PR-1031',
    kind: 'announcement',
    title: 'App now available in Hindi',
    body: 'Change the app language anytime from your Profile.',
    ctaLabel: 'Know more',
    ctaTarget: 'profile',
    startsAt: '2026-09-15T12:00:00+05:30',
    endsAt: null,
    status: 'active',
  },
  {
    id: 'PR-1024',
    kind: 'reward_campaign',
    title: 'Wire Month is back',
    body: 'Earn extra points on every eligible Pantan house wire coil.',
    ctaLabel: 'Know more',
    ctaTarget: 'scan',
    startsAt: '2026-09-02T12:00:00+05:30',
    endsAt: null,
    status: 'active',
  },
];

export type PromotionFilter = 'all' | PromotionKind;

export const PROMOTION_FILTERS: { value: PromotionFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'offer', label: 'Offers' },
  { value: 'new_product', label: 'New Products' },
  { value: 'announcement', label: 'Announcements' },
  { value: 'reward_campaign', label: 'Reward Campaigns' },
];
