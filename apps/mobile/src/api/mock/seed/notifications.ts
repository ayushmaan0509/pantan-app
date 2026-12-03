/**
 * Seeded inboxes: the HTML Notifications / DealerNotifications / DistNotifications items, built
 * with the same builders the app uses for live notifications and dated from the seeded data
 * they describe. Items the HTML shows that describe demo actions which have not happened yet at
 * first launch (Nabil's "today" scan, redemption, cancel and review; PQR's claim CL-0937) are
 * not seeded: the demo flows generate them with identical copy.
 */
import type { MockDb } from '../db';
import {
  claimNotices,
  deliver,
  newOfferNotice,
  pointsAddedNotice,
  redemptionNotices,
  scanNotAcceptedNotice,
  type Notice,
} from '../notifications';
import type { HistoryRefs } from './history';
import { DEMO_CODES } from './catalog';
import { OFFER_IDS } from './offers';
import { UID } from './people';
import type { SeedTime } from './time';

export function seedNotifications(db: MockDb, t: SeedTime, refs: HistoryRefs): void {
  const r = db.redemptions;
  const offerStart = new Date(db.offers[OFFER_IDS.doublePoints].startsAt!);
  const markRead = (ns: Notice[], read: boolean) => ns.map((n) => ({ ...n, item: { ...n.item, read } }));
  const forUid = (ns: Notice[], uid: string) => ns.filter((n) => n.uid === uid);

  const notices: Notice[] = [
    // Electrician (Nabil) — EARLIER
    newOfferNotice(UID.nabil, 'ELECTRICIAN', OFFER_IDS.doublePoints, t.plusMinutes(offerStart, 600), true),
    scanNotAcceptedNotice(
      UID.nabil,
      DEMO_CODES.alreadyUsed,
      refs.mcbScanAt.toISOString(),
      t.daysAgo(5, 18, 40),
      true,
    ),
    ...markRead([pointsAddedNotice(UID.nabil, 100, 'SP 32A Mini Modular', refs.mcbScanAt)], true),

    // Dealer (ABC Electricals) — TODAY unread, EARLIER read
    ...forUid(redemptionNotices(db, r['RD-20930'], 'CREATE', r['RD-20930'].createdAt), UID.abc),
    ...forUid(redemptionNotices(db, r['RD-20925'], 'CONFIRM', r['RD-20925'].completedAt!), UID.abc),
    ...forUid(redemptionNotices(db, r['RD-20918'], 'CANCEL', r['RD-20918'].cancelledAt!), UID.abc),
    newOfferNotice(UID.abc, 'DEALER', OFFER_IDS.doublePoints, t.plusMinutes(offerStart, 600), true),
    ...markRead(
      forUid(redemptionNotices(db, r['ST-5480'], 'CONFIRM', r['ST-5480'].completedAt!), UID.abc),
      true,
    ),

    // Distributor (PQR) — TODAY unread, EARLIER read
    ...forUid(redemptionNotices(db, r['ST-5521'], 'CREATE', r['ST-5521'].createdAt), UID.pqr),
    newOfferNotice(UID.pqr, 'DISTRIBUTOR', OFFER_IDS.doublePoints, t.plusMinutes(offerStart, 600), true),
    ...markRead(claimNotices(db.claims['CL-0912'], 'PAY', new Date(db.claims['CL-0912'].paidAt!)), true),
  ];
  deliver(db, notices);
}
