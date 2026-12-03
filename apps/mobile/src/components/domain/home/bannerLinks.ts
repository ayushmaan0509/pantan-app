import type { DeepLink, Role } from '@/api';

/**
 * Where a picture banner's tap goes (ADR-0012 §1, CONTRACT-0012-0013 get_home_banners). The
 * server sends `{screen:'Scan'}` for "the Scan screen": a dealer's is DealerScan, and a
 * distributor doesn't scan products, so for him the banner opens nothing. Groups, products and
 * PDFs pass through; their screens show "no longer available" if Pantan has since removed them.
 */
export function pictureBannerTarget(link: DeepLink | undefined, role: Role | undefined): DeepLink | null {
  if (!link) return null;
  if (link.screen === 'Scan') {
    if (role === 'DEALER') return { screen: 'DealerScan' };
    if (role === 'DISTRIBUTOR') return null;
  }
  return link;
}
