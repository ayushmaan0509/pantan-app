/**
 * Builds the whole seeded database relative to first launch (build spec §11.4).
 */
import {
  AUTO_COMPLETE_HOURS,
  CANCEL_RETURN_HOURS,
  DEALER_PENDING_REQUESTS_MAX,
  DEALER_REQUESTS_PER_DAY,
  DISTRIBUTOR_PENDING_REQUESTS_MAX,
  ELECTRICIAN_REQUESTS_PER_DAY,
  MIN_REDEEM_ELECTRICIAN,
  POINT_VALUE_INR,
  RECEIVER_ANSWER_MINUTES,
  REPORT_WINDOW_HOURS,
} from '@/config/app';

import { allFlagsOn, emptyDb, type AppSettings, type MockDb } from '../db';
import {
  buildBrochures,
  buildCategories,
  buildDocuments,
  buildDownloads,
  buildSkus,
  buildUnusedQrCodes,
} from './catalog';
import { buildContent } from './content';
import { seedDealerData } from './dealers';
import { seedHistory } from './history';
import { seedNotifications } from './notifications';
import { buildBanners, buildOffers } from './offers';
import { buildApplications, buildUsers } from './people';
import { seedTime } from './time';

export {
  GUEST_DEALER_USERNAME,
  GUEST_ELECTRICIAN_USERNAME,
  PERSONA_UID,
  UID,
  NEW_DISTRIBUTOR_APPLICATION,
} from './people';
export { OFFER_IDS } from './offers';
export { SEEDED_DEALER_REQUEST_ID, SEEDED_REQUEST_ID } from './dealers';

/** settings/app from src/config/app.ts. */
export const appSettings = (): AppSettings => ({
  pointValueInr: POINT_VALUE_INR,
  minRedeemElectrician: MIN_REDEEM_ELECTRICIAN,
  cancelReturnHours: CANCEL_RETURN_HOURS,
  autoCompleteHours: AUTO_COMPLETE_HOURS,
  reportWindowHours: REPORT_WINDOW_HOURS,
  electricianRequestsPerDay: ELECTRICIAN_REQUESTS_PER_DAY,
  dealerPendingRequestsMax: DEALER_PENDING_REQUESTS_MAX,
  receiverAnswerMinutes: RECEIVER_ANSWER_MINUTES,
  dealerRequestsPerDay: DEALER_REQUESTS_PER_DAY,
  distributorPendingRequestsMax: DISTRIBUTOR_PENDING_REQUESTS_MAX,
});

/**
 * Applied after every load: config-driven settings and content always win over stored copies.
 * Flags the Demo Panel flipped are kept; any flag the stored database lacks starts on.
 */
export function refreshFromConfig(db: MockDb): void {
  db.settings = appSettings();
  db.content = buildContent();
  db.flags = { ...allFlagsOn(), ...db.flags };
  db.pictureBanners ??= [];
  db.electricianRequests ??= {};
  db.dealerRequests ??= {};
}

export function buildSeed(now: Date): MockDb {
  const t = seedTime(now);
  const db = emptyDb(now, appSettings());
  db.users = buildUsers(t);
  db.distributorApplications = buildApplications(t);
  db.skus = buildSkus();
  db.categories = buildCategories(db.skus);
  db.documents = buildDocuments();
  db.brochures = buildBrochures();
  db.downloads = buildDownloads();
  db.qrCodes = buildUnusedQrCodes();
  db.offers = buildOffers(t);
  db.banners = buildBanners();
  db.content = buildContent();
  const refs = seedHistory(db, t);
  seedNotifications(db, t, refs);
  seedDealerData(db, t);
  return db;
}
