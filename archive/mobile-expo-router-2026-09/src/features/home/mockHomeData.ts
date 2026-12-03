/**
 * MOCK carousel content until promotions come from the API (active Promotion records with
 * showOnHomeCarousel, promotion.schema.json). User, points and notifications come from
 * src/mocks/mockStore.ts.
 */

export type HomeSlideVariant = 'scan' | 'points' | 'products';

export type HomeSlide = {
  id: string;
  variant: HomeSlideVariant;
  tag: string;
  title: string;
  body: string;
  ctaLabel: string;
  ctaTarget: '/scan' | '/rewards' | '/catalogue';
};

export const mockHomeSlides: HomeSlide[] = [
  {
    id: 'scan',
    variant: 'scan',
    tag: 'PANTAN REWARDS',
    title: 'Scan. Earn. Redeem.',
    body: 'Earn points on eligible Pantan products.',
    ctaLabel: 'Scan now',
    ctaTarget: '/scan',
  },
  {
    id: 'points',
    variant: 'points',
    tag: '1 POINT = ₹1',
    title: 'Your Points.\nYour Rewards.',
    body: 'Redeem when you reach 500 points.',
    ctaLabel: 'View rewards',
    ctaTarget: '/rewards',
  },
  {
    id: 'products',
    variant: 'products',
    tag: 'PRODUCT RANGE',
    // Prototype says "Discover XYZ Products"; "Pantan" is wider and wraps to 3 lines.
    title: 'Discover Our Products',
    body: 'Explore the full Pantan range.',
    ctaLabel: 'Explore',
    ctaTarget: '/catalogue',
  },
];
