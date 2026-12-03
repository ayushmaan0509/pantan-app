/**
 * ADR-0013 seed data: one box scan before the demo, and one electrician waiting for ABC
 * Electricals' approval.
 *
 * - Kumar Electric House scanned the box of Nabil's earlier MCB yesterday, so a dealer scanning
 *   DEMO_CODES.boxAlreadyUsed sees "already used" (by another dealer). ABC's balances (§11.4)
 *   are unchanged.
 * - Bikash Mondal (people.ts) signed up this morning naming ABC: a guest with one PENDING
 *   request, so ABC's "New electricians" list and bell have something to show.
 */
import type { MockDb } from '../db';
import { deliver, electricianRequestNotice } from '../notifications';
import { creditBoxScan, openElectricianRequest } from '../rules';
import { DEMO_CODES, DEMO_STAND_INS, usedQr } from './catalog';
import { UID } from './people';
import type { SeedTime } from './time';

/** The seeded request (people.ts' guest → ABC Electricals). */
export const SEEDED_REQUEST_ID = 'ER-104512';

export function seedDealerData(db: MockDb, t: SeedTime): void {
  // Kumar's box scan, yesterday.
  const sku = db.skus[DEMO_STAND_INS.mcb32.id];
  const at = t.daysAgo(1, 12, 30);
  db.qrCodes[DEMO_CODES.boxAlreadyUsed] = usedQr(DEMO_CODES.boxAlreadyUsed, sku.id, UID.kumar, at, 'BOX');
  creditBoxScan(db, { uid: UID.kumar, sku, points: sku.dealerPoints ?? 0, code: DEMO_CODES.boxAlreadyUsed, at });

  // Bikash's request to ABC, made when he signed up.
  const guest = db.users[UID.bikash];
  const r = openElectricianRequest(db, {
    id: SEEDED_REQUEST_ID,
    electricianUid: guest.uid,
    dealerUid: UID.abc,
    at: new Date(guest.createdAt),
  });
  deliver(db, [electricianRequestNotice(UID.abc, guest, r.createdAt)]);
}
