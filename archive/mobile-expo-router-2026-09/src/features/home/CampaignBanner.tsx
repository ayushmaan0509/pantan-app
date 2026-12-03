import { MOCK_NOW } from '../offers/mockOffers';
import { PromotionHeroCard } from '../offers/PromotionHeroCard';
import type { Promotion } from '../offers/types';

/** Home's campaign banner — same card as the Offers feed's campaign, shown instead of the carousel. */
export function CampaignBanner({ promotion }: { promotion: Promotion }) {
  return <PromotionHeroCard promotion={promotion} now={MOCK_NOW} />;
}
