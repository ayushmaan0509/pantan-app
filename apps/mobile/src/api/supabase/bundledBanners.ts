/**
 * The home banners, bundled in the app (owner's decision, 2026-11-29).
 *
 * Until Pantan manages banners from the admin portal (later, stored in the database), the live
 * app shows exactly the demo's three banners whenever the server has none. That covers the
 * Home carousel, the Offers hero, and the two offer pages the banners open. They're built by the
 * same seed code as the demo (mock/seed/offers.ts), so the copy can't drift.
 *
 * They're display only: the backend doesn't run these schemes, so a scan still credits the
 * product's normal points. As in the demo, the Double Points countdown is relative to the first
 * time this app showed it; when it runs out, it starts again, so the banner never shows an
 * expired "Ends in 0h 0m".
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { buildBanners, buildOffers, OFFER_IDS, offerRulesText } from '../mock/seed/offers';
import { seedTime } from '../mock/seed/time';
import type { Banner, OfferDetail, OffersFeed } from '../types';

const ANCHOR_KEY = 'pantan.bundledBanners.anchor';

async function bundle() {
  let anchor = new Date();
  try {
    const saved = await AsyncStorage.getItem(ANCHOR_KEY);
    if (saved) anchor = new Date(saved);
  } catch {
    // No storage: anchor at now, which still shows a live countdown.
  }
  let offers = buildOffers(seedTime(anchor));
  const end = offers[OFFER_IDS.doublePoints]?.endsAt;
  if (end && new Date(end).getTime() <= Date.now()) {
    anchor = new Date();
    offers = buildOffers(seedTime(anchor));
  }
  try {
    await AsyncStorage.setItem(ANCHOR_KEY, anchor.toISOString());
  } catch {
    // Not fatal: the next call anchors again.
  }
  return { offers, banners: [...buildBanners()].sort((a, b) => a.order - b.order) };
}

/** The Home carousel, as the demo's getHomeBanners returns it. */
export async function bundledHomeBanners(): Promise<Banner[]> {
  const { offers, banners } = await bundle();
  return banners.map(({ offerId, heroSubtitle: _h, ...b }) => ({
    ...b,
    endsAt: offerId ? offers[offerId]?.endsAt : undefined,
  }));
}

/** The Offers screen's hero, as the demo's getOffers builds it. */
export async function bundledHero(): Promise<NonNullable<OffersFeed['hero']>> {
  const { offers, banners } = await bundle();
  const list = await bundledHomeBanners();
  const first = list[0];
  return {
    ...first,
    subtitle: banners[0].heroSubtitle ?? first.subtitle,
    endsAt: first.endsAt ?? offers[OFFER_IDS.doublePoints].endsAt!,
    total: list.length,
    index: 0,
  };
}

/** "Valid 20–30 Sep 2026" (the same wording as the demo's MockApi). */
function validRange(startIso: string, endIso: string): string {
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const a = new Date(startIso);
  const b = new Date(endIso);
  if (a.getFullYear() !== b.getFullYear()) {
    return `Valid ${a.getDate()} ${M[a.getMonth()]} ${a.getFullYear()} – ${b.getDate()} ${M[b.getMonth()]} ${b.getFullYear()}`;
  }
  if (a.getMonth() !== b.getMonth()) {
    return `Valid ${a.getDate()} ${M[a.getMonth()]} – ${b.getDate()} ${M[b.getMonth()]} ${b.getFullYear()}`;
  }
  return `Valid ${a.getDate()}–${b.getDate()} ${M[b.getMonth()]} ${b.getFullYear()}`;
}

/** The offer page a bundled banner opens, or undefined if `id` isn't one of them. */
export async function bundledOffer(id: string): Promise<OfferDetail | undefined> {
  const { offers, banners } = await bundle();
  const linked = new Set(banners.map((b) => b.offerId).filter(Boolean));
  for (const b of banners) {
    const link = b.cta.link;
    if (link.screen === 'OfferDetail' && typeof link.params?.id === 'string') linked.add(link.params.id);
  }
  const o = offers[id];
  if (!linked.has(id) || !o?.detail) return undefined;
  const d = o.detail;
  return {
    id: o.id,
    eyebrow: d.eyebrow,
    title: d.title,
    subtitle: d.subtitle,
    endsAt: d.showEndsAt ? o.endsAt : undefined,
    validText: d.validText ?? (o.startsAt && o.endsAt ? validRange(o.startsAt, o.endsAt) : ''),
    coinBig: d.coinBig,
    coinSmall: d.coinSmall,
    rows: d.rows,
    steps: d.steps,
    rules: offerRulesText(),
  };
}
