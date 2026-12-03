/**
 * Offers, campaigns, announcements and home banners (build spec §8, §9.6 #60–61), copy verbatim
 * from the HTML Main / Offers / OfferDetail screens.
 *
 * Dates: the HTML is a snapshot taken on 24 Sep 2026. Double Points Week ("Valid 20–30 Sep",
 * "Ends in 6d 14h") is seeded relative to first launch so it is LIVE at the pitch: it started
 * 4 days before launch and ends 6 d 14 h 32 min after it. The festive campaign's scan window is
 * relative too (5 days before launch to 37 days after, mirroring 19 Sep → 31 Oct) so the
 * progress bar moves; its printed texts ("Till 31 Oct") stay as given. Card dates ("19 Sep")
 * are printed publish dates and stay as given.
 */
import { OFFER_TERMS_TEXT } from '@/config/app';

import type { BannerDoc, OfferDoc } from '../db';
import type { SeedTime } from './time';

export const OFFER_IDS = {
  doublePoints: 'double-points',
  festive: 'festive',
  wireMonth: 'wire-month',
} as const;

const MIN_MS = 60_000;

const howToDouble = [
  'Buy an eligible Pantan switch or socket',
  'Scan the QR code on the product',
  'Double points are added instantly',
];

export function buildOffers(t: SeedTime): Record<string, OfferDoc> {
  const dpStart = t.daysAgo(4, 0, 0);
  const dpEnd = new Date(t.now.getTime() + ((6 * 24 + 14) * 60 + 32) * MIN_MS);
  const festiveStart = t.daysAgo(5, 0, 0);
  const festiveEnd = t.daysAgo(-37, 23, 59);

  const offers: OfferDoc[] = [
    {
      id: OFFER_IDS.doublePoints,
      type: 'MULTIPLIER',
      order: 1,
      title: 'Double Points Week',
      subtitle: '2× points on Pantan switches & sockets.',
      dateText: '20 Sep',
      startsAt: dpStart.toISOString(),
      endsAt: dpEnd.toISOString(),
      eligibleCategories: ['switches', 'sockets'],
      multiplier: 2,
      label: 'Double Points Week',
      detail: {
        eyebrow: 'PANTAN DHAMAKA',
        title: 'Double Points Week',
        subtitle: '2× points on Pantan switches & sockets.',
        showEndsAt: true,
        coinBig: '2×',
        coinSmall: 'POINTS',
        rows: [
          { label: 'Eligible products', value: 'Switches & Sockets' },
          { label: 'Reward', value: '2× points per scan' },
          { label: 'Where', value: 'Any Pantan dealer' },
        ],
        steps: howToDouble,
      },
    },
    {
      id: OFFER_IDS.festive,
      type: 'CAMPAIGN',
      order: 2,
      title: 'Festive Bonus: +50 Points',
      subtitle: 'Scan 10 eligible Pantan products in October.',
      dateText: '19 Sep',
      startsAt: festiveStart.toISOString(),
      endsAt: festiveEnd.toISOString(),
      goal: 10,
      bonus: 50,
      bonusTitle: 'Festive Bonus',
      card: { kind: 'OFFER', tag: 'Offer', showProgress: true, linkLabel: 'Know more →' },
      detail: {
        eyebrow: 'FESTIVE BONUS',
        title: '+50 Bonus Points',
        subtitle: 'Scan 10 eligible Pantan products and get 50 bonus points.',
        validText: 'Valid till 31 Oct 2026',
        showEndsAt: false,
        coinBig: '+50',
        coinSmall: 'BONUS',
        rows: [
          { label: 'Eligible products', value: 'All eligible Pantan products' },
          { label: 'Reward', value: '+50 bonus points on your 10th scan' },
          { label: 'Where', value: 'Any Pantan dealer' },
        ],
        steps: [
          'Buy eligible Pantan products',
          'Scan the QR code on each product',
          'Get 50 bonus points on your 10th scan',
        ],
      },
    },
    {
      // Informational only: the HTML gives no rate for "extra points", so no rule is applied.
      id: OFFER_IDS.wireMonth,
      type: 'CAMPAIGN',
      order: 3,
      title: 'Wire Month is back',
      subtitle: 'Extra points on every eligible house wire coil.',
      dateText: '02 Sep',
      card: { kind: 'CAMPAIGN', tag: 'Reward Campaign', showProgress: false, linkLabel: 'Know more →' },
      detail: {
        eyebrow: 'REWARD CAMPAIGN',
        title: 'Wire Month is back',
        subtitle: 'Extra points on every eligible house wire coil.',
        validText: 'Valid 2–30 Sep 2026',
        showEndsAt: false,
        coinBig: 'EXTRA',
        coinSmall: 'POINTS',
        rows: [
          { label: 'Eligible products', value: 'FR & FRLS house wires' },
          { label: 'Reward', value: 'Extra points per coil' },
          { label: 'Where', value: 'Any Pantan dealer' },
        ],
        steps: [
          'Buy an eligible Pantan house wire coil',
          'Scan the QR code on the coil',
          'Points are added instantly',
        ],
      },
    },
    {
      id: 'np-switch-range-2026',
      type: 'NEW_PRODUCT',
      order: 1,
      title: 'Modular Switch Range 2026',
      subtitle: 'New finishes, same easy wiring. Full specs in the PDF.',
      dateText: '28 Sep',
      kind: 'switch',
      link: { screen: 'PdfViewer', params: { id: 'switches' } },
      linkLabel: 'Catalogue dekho →',
    },
    {
      id: 'np-fan-regulator',
      type: 'NEW_PRODUCT',
      order: 2,
      title: 'Pantan Fan Regulator',
      subtitle: 'Compact step regulator for all Pantan ceiling fans.',
      dateText: '22 Sep',
      kind: 'acc',
      link: { screen: 'PdfViewer', params: { id: 'accessories' } },
      linkLabel: 'Catalogue dekho →',
    },
    {
      id: 'up-switch-range',
      type: 'ANNOUNCEMENT',
      order: 1,
      title: 'New Pantan modular switch range launched',
      subtitle: '',
      dateText: '28 Sep',
      isNew: true,
      link: { screen: 'PdfViewer', params: { id: 'switches' } },
    },
    {
      id: 'up-window-extended',
      type: 'ANNOUNCEMENT',
      order: 2,
      title: 'Points redemption window extended',
      subtitle: '',
      dateText: '15 Sep',
      isNew: false,
    },
    {
      id: 'up-languages',
      type: 'ANNOUNCEMENT',
      order: 3,
      title: 'App now available in Bangla & Hindi',
      subtitle: '',
      dateText: '15 Sep',
      isNew: false,
      link: { screen: 'Language' },
    },
  ];
  return Object.fromEntries(offers.map((o) => [o.id, o]));
}

/** Home carousel (§8 table). Slide 1's "Ends in" pill is live from the offer's endsAt. */
export function buildBanners(): BannerDoc[] {
  return [
    {
      id: 'banner-double-points',
      order: 1,
      offerId: OFFER_IDS.doublePoints,
      pill: 'LIVE SCHEME',
      eyebrow: 'PANTAN DHAMAKA',
      title: 'Double Points Week',
      subtitle: 'Switches & sockets par 2× points',
      heroSubtitle: 'Switches & sockets par har scan pe 2× points',
      coinBig: '2×',
      coinSmall: 'POINTS',
      cta: {
        label: 'Scheme Dekho',
        link: { screen: 'OfferDetail', params: { id: OFFER_IDS.doublePoints } },
      },
    },
    {
      id: 'banner-festive',
      order: 2,
      pill: 'NEW OFFER',
      rightPillText: 'Till 31 Oct',
      eyebrow: 'FESTIVE BONUS',
      title: '+50 Bonus Points',
      subtitle: 'October mein 10 products scan karo',
      coinBig: '+50',
      coinSmall: 'BONUS',
      cta: {
        label: 'Offer Dekho',
        link: { screen: 'OfferDetail', params: { id: OFFER_IDS.festive } },
      },
    },
    {
      id: 'banner-new-range',
      order: 3,
      pill: 'NEW LAUNCH',
      rightPillText: '28 Sep',
      eyebrow: 'NEW RANGE',
      title: 'Modular Switches 2026',
      subtitle: 'Naya range, har scan pe points',
      coinBig: 'NEW',
      coinSmall: 'RANGE',
      cta: { label: 'Catalogue Dekho', link: { screen: 'PdfViewer', params: { id: 'switches' } } },
    },
  ];
}

/** "Offer rules: [ADD OFFER TERMS]. See Terms & Conditions." — the placeholder until config. */
export const offerRulesText = () => OFFER_TERMS_TEXT ?? '[ADD OFFER TERMS]';
