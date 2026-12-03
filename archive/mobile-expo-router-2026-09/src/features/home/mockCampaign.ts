/**
 * MOCK Home campaign until promotions come from the API (GET /promotions — an active Promotion
 * with showOnHomeCarousel, spec/domain/promotion.schema.json). When one is active, Home shows it
 * in place of the carousel (the prototype's orphaned #HomeCampaign screen, spec Main knownIssue).
 */
import { doublePointsWeek } from '../offers/mockOffers';
import type { Promotion } from '../offers/types';

// Flip to true to preview the campaign banner; the 3-slide carousel is the default Home.
const PREVIEW_CAMPAIGN = false;

export const mockHomeCampaign: Promotion = {
  ...doublePointsWeek,
  status: PREVIEW_CAMPAIGN ? 'active' : 'scheduled',
};

export function isHomeCampaignActive(promotion: Promotion): boolean {
  return promotion.showOnHomeCarousel === true && promotion.status === 'active';
}
