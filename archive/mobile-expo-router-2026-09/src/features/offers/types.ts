import type { Href } from 'expo-router';

/** Mirrors spec/domain/promotion.schema.json. */
export type PromotionKind = 'offer' | 'new_product' | 'announcement' | 'reward_campaign';

/**
 * Schema enum plus 'profile', which the "App now available in Hindi" announcement needs
 * ("change the language from your Profile") — pending a schema change.
 */
export type PromotionCtaTarget =
  | 'scan'
  | 'catalogue'
  | 'product_detail'
  | 'rewards'
  | 'profile'
  | 'none';

export type Promotion = {
  id: string;
  kind: PromotionKind;
  title: string;
  body: string;
  ctaLabel?: string;
  ctaTarget?: PromotionCtaTarget;
  startsAt?: string;
  endsAt?: string | null;
  rewardMultiplier?: number | null;
  bonusPoints?: number | null;
  showOnHomeCarousel?: boolean;
  status: 'scheduled' | 'active' | 'ended' | 'draft';
};

/** Null means the CTA is hidden. product_detail has no productId in the schema yet, so it opens the catalogue. */
export function ctaHref(target: PromotionCtaTarget | undefined): Href | null {
  switch (target) {
    case 'scan':
      return '/scan';
    case 'catalogue':
    case 'product_detail':
      return '/catalogue';
    case 'rewards':
      return '/rewards';
    case 'profile':
      return '/profile';
    default:
      return null;
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "02 Sep" — the prototype's card date format. */
export function formatDayMonth(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
}

/** "ENDS IN 6 DAYS", or null once ended. */
export function countdownLabel(endsAt: string | null | undefined, now: number): string | null {
  if (!endsAt) return null;
  const days = Math.ceil((new Date(endsAt).getTime() - now) / 86_400_000);
  if (days <= 0) return null;
  return `ENDS IN ${days} ${days === 1 ? 'DAY' : 'DAYS'}`;
}
