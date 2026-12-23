/**
 * Pre-demo history (build spec §11.4), replayed through the real rules in time order: every
 * seeded scan, redemption and claim goes through the same create/transition functions the API
 * uses, with its own timestamp. Wallets and ledgers therefore come out consistent by
 * construction, and a seed that breaks a rule (balance, one-active, minimum) throws.
 *
 * Resulting balances (asserted in __tests__/seed.test.ts):
 *   Nabil 420 (today +0) · ABC Electricals 2,000 (today +1,500) · PQR Distributors 8,500
 *   (today +2,000).
 * Rows beyond the §11.4 tables are the minimum needed to make those numbers reachable; each one
 * is marked "extra" below.
 */
import { ApiError } from '../../types';
import type { MockDb } from '../db';
import {
  assertCanClaim,
  assertCanCreateRedemption,
  createClaimRecord,
  createRedemptionRecord,
  creditScan,
  transitionClaim,
  transitionRedemption,
  walletOf,
  type ClaimAction,
  type RedemptionAction,
} from '../rules';
import { DEMO_STAND_INS, demoCode, usedQr } from './catalog';
import { UID } from './people';
import type { SeedTime } from './time';

/** The prototype's demo products → the real products standing in for them (catalog.ts). */
const S = {
  MS16: DEMO_STAND_INS.switch16.id,
  SK06: DEMO_STAND_INS.socket6.id,
  CF12: DEMO_STAND_INS.regulator.id,
  MC32: DEMO_STAND_INS.mcb32.id,
  FR25: DEMO_STAND_INS.plate.id,
};

type SeedEvent =
  | { at: Date; kind: 'scan'; uid: string; sku: string; count?: number; codes?: string[] }
  | { at: Date; kind: 'create'; id: string; from: string; to: string; points: number }
  | { at: Date; kind: 'act'; id: string; action: RedemptionAction }
  | { at: Date; kind: 'claim'; id: string; uid: string; points: number }
  | { at: Date; kind: 'claimAct'; id: string; action: ClaimAction; paymentRef?: string };

export interface HistoryRefs {
  /** Nabil's earlier MCB scan (DEMO_CODES.alreadyUsed, the ScanError demo code). */
  mcbScanAt: Date;
}

export function seedHistory(db: MockDb, t: SeedTime): HistoryRefs {
  const ev: SeedEvent[] = [];
  const scan = (at: Date, uid: string, sku: string, count = 1, codes?: string[]) =>
    ev.push({ at, kind: 'scan', uid, sku, count, codes });
  const create = (at: Date, id: string, from: string, to: string, points: number) =>
    ev.push({ at, kind: 'create', id, from, to, points });
  const act = (at: Date, id: string, action: RedemptionAction) =>
    ev.push({ at, kind: 'act', id, action });
  /**
   * A redemption the receiver gave cash for and the redeemer confirmed (ADR-0014 §1): Give cash
   * two minutes in, the slide at `confirmAt`.
   */
  const completed = (
    at: Date,
    id: string,
    from: string,
    to: string,
    points: number,
    confirmAt = t.plusMinutes(at, 8),
  ) => {
    create(at, id, from, to, points);
    act(new Date(Math.min(t.plusMinutes(at, 2).getTime(), confirmAt.getTime() - 1000)), id, 'GIVE_CASH');
    act(confirmAt, id, 'CONFIRM');
  };
  const d = t.daysAgo;

  // ---- Nabil (§11.4 electrician ledger; "earlier items" = the 58/52/47-day rows, extra)
  scan(d(58, 10, 15), UID.nabil, S.SK06, 2, [demoCode(S.SK06, 288), demoCode(S.SK06, 289)]);
  scan(d(52, 12, 40), UID.nabil, S.MS16, 1, [demoCode(S.MS16, 377)]);
  scan(d(47, 16, 5), UID.nabil, S.CF12, 1, [demoCode(S.CF12, 8)]);
  scan(d(41, 11, 30), UID.nabil, S.SK06, 4, [
    demoCode(S.SK06, 301),
    demoCode(S.SK06, 302),
    demoCode(S.SK06, 303),
    demoCode(S.SK06, 304),
  ]);
  completed(d(35, 17, 20), 'RD-20377', UID.nabil, UID.sen, 500);
  scan(d(12, 15, 10), UID.nabil, S.CF12, 1, [demoCode(S.CF12, 19)]);
  const mcbScanAt = d(6, 11, 5);
  scan(mcbScanAt, UID.nabil, S.MC32, 1, [demoCode(S.MC32, 187)]);
  scan(d(3, 14, 25), UID.nabil, S.FR25, 1, [demoCode(S.FR25, 912)]);

  // ---- Background electricians' scans (extra; bulk rows like the spec's "× 4")
  scan(d(50, 10, 0), UID.sourav, S.CF12, 16);
  scan(d(38, 10, 0), UID.sourav, S.MC32, 30);
  scan(d(12, 10, 0), UID.sourav, S.MS16, 25);
  scan(d(40, 10, 30), UID.mithun, S.CF12, 12);
  scan(d(15, 10, 30), UID.mithun, S.MC32, 20);
  scan(d(45, 10, 45), UID.arup, S.CF12, 10);
  scan(d(25, 10, 45), UID.arup, S.MS16, 20);
  scan(d(6, 10, 45), UID.arup, S.FR25, 25);
  scan(d(42, 11, 15), UID.rahul, S.CF12, 14);
  scan(d(24, 11, 15), UID.rahul, S.MC32, 10);
  scan(d(40, 11, 45), UID.imran, S.CF12, 8);
  scan(d(26, 11, 45), UID.imran, S.MS16, 30);

  // ---- Electrician → dealer
  completed(d(32, 12, 10), 'RD-20402', UID.arup, UID.sen, 2000); // extra
  completed(d(30, 11, 0), 'RD-20431', UID.sourav, UID.kumar, 3000); // extra
  completed(d(30, 16, 30), 'RD-20436', UID.imran, UID.abc, 500); // extra
  completed(d(28, 12, 0), 'RD-20480', UID.rahul, UID.kumar, 2500); // extra
  completed(d(27, 15, 45), 'RD-20512', UID.rahul, UID.abc, 500); // §11.4 Rahul Das, earlier
  completed(d(22, 13, 20), 'RD-20577', UID.imran, UID.sen, 1500); // extra
  completed(d(21, 17, 0), 'RD-20590', UID.rahul, UID.sen, 1000); // extra
  completed(d(20, 11, 30), 'RD-20611', UID.mithun, UID.kumar, 2000); // extra
  completed(d(20, 16, 10), 'RD-20614', UID.mithun, UID.abc, 500); // extra
  completed(d(19, 12, 50), 'RD-20633', UID.arup, UID.kumar, 1500); // extra
  completed(d(16, 15, 30), 'RD-20702', UID.sourav, UID.abc, 1000); // extra
  completed(d(10, 13, 40), 'RD-20790', UID.imran, UID.kumar, 2000); // extra
  completed(d(8, 12, 15), 'RD-20811', UID.mithun, UID.sen, 1500); // extra
  completed(d(5, 16, 20), 'RD-20850', UID.sourav, UID.kumar, 2500); // extra
  completed(d(3, 11, 50), 'RD-20871', UID.sourav, UID.sen, 1500); // extra
  // Today at ABC Electricals (§11.4 dealer table)
  completed(t.today(10, 30), 'RD-20911', UID.imran, UID.abc, 500, t.today(10, 36));
  // Arup cancelled before ABC answered (ADR-0014: points back at once).
  create(t.today(11, 15), 'RD-20918', UID.arup, UID.abc, 1000);
  act(t.today(11, 19), 'RD-20918', 'CANCEL');
  completed(t.today(13, 5), 'RD-20925', UID.sourav, UID.abc, 1000, t.today(13, 12));
  // HELD: waiting for ABC's Give cash / Decline (expires receiverAnswerMinutes after this).
  create(t.minutesAgo(2), 'RD-20930', UID.mithun, UID.abc, 500);

  // ---- Dealer → distributor (PQR)
  completed(d(25, 17, 30), 'ST-5361', UID.kumar, UID.pqr, 5000); // extra
  completed(d(18, 16, 0), 'ST-5390', UID.sen, UID.pqr, 4000); // extra
  completed(d(16, 17, 45), 'ST-5402', UID.kumar, UID.pqr, 3000); // extra
  ev.push({ at: d(14, 12, 0), kind: 'claim', id: 'CL-0912', uid: UID.pqr, points: 10000 });
  ev.push({
    at: d(12, 11, 30),
    kind: 'claimAct',
    id: 'CL-0912',
    action: 'PAY',
    paymentRef: 'UTR 2026 0912 4471',
  });
  completed(d(9, 16, 30), 'ST-5480', UID.abc, UID.pqr, 2000); // §11.4 dealer ledger, 9 days ago
  completed(d(2, 15, 0), 'ST-5502', UID.kumar, UID.pqr, 2500); // §11.4 Kumar, 2 days ago
  // §11.4 Sen Lighting, yesterday: PQR declined it (ADR-0014: points back at once).
  const senAsked = t.daysAgo(1, 18, 5);
  create(senAsked, 'ST-5517', UID.sen, UID.pqr, 1500);
  act(t.plusMinutes(senAsked, 4), 'ST-5517', 'DECLINE');
  // extra: PQR's "+2,000 points today" needs a credit completed today.
  completed(t.today(9, 40), 'ST-5519', UID.sen, UID.pqr, 2000, t.today(9, 46));
  // §11.4 lists ABC Electricals here; ABC must be free to redeem in §15 #17, so (as the spec
  // does with Mithun Kar for Nabil) the seeded open request is Kumar Electric House's. PQR gave
  // the cash a few minutes ago; Kumar hasn't slid to confirm yet (CASH_GIVEN).
  create(t.minutesAgo(12), 'ST-5521', UID.kumar, UID.pqr, 2000);
  act(t.minutesAgo(9), 'ST-5521', 'GIVE_CASH');

  replay(db, ev);

  // Sen Lighting has paused redemptions (§11.4, the "paused dealer" demo).
  db.users[UID.sen].takingRedemptions = false;
  // Festive campaign progress: 4/10 for Nabil (§9.6 #60).
  db.campaignProgress.festive = { [UID.nabil]: { count: 4, bonusCredited: false } };

  return { mcbScanAt };
}

function replay(db: MockDb, events: SeedEvent[]): void {
  const sorted = events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.at.getTime() - b.e.at.getTime() || a.i - b.i)
    .map((x) => x.e);
  let n = 0;
  for (const e of sorted) {
    try {
      switch (e.kind) {
        case 'scan': {
          const sku = db.skus[e.sku];
          for (const code of e.codes ?? []) db.qrCodes[code] = usedQr(code, e.sku, e.uid, e.at);
          const count = e.count ?? 1;
          creditScan(db, {
            uid: e.uid,
            sku,
            points: sku.points * count,
            at: e.at,
            refId: e.codes?.[0],
            count,
            ledgerId: `led_seed_scan_${++n}`,
          });
          break;
        }
        case 'create': {
          const from = db.users[e.from];
          const to = db.users[e.to];
          assertCanCreateRedemption(db, from, to, e.points, db.settings);
          createRedemptionRecord(db, { id: e.id, redeemer: from, receiver: to, points: e.points, at: e.at });
          break;
        }
        case 'act':
          transitionRedemption(db, db.redemptions[e.id], e.action, e.at);
          break;
        case 'claim': {
          const user = db.users[e.uid];
          assertCanClaim(user, e.points, walletOf(db, e.uid).available, true, false);
          createClaimRecord(db, {
            id: e.id,
            distributorUid: e.uid,
            points: e.points,
            invoice: { name: `Invoice-${e.id}.pdf`, mimeType: 'application/pdf' },
            at: e.at,
          });
          break;
        }
        case 'claimAct':
          transitionClaim(db, db.claims[e.id], e.action, e.at, { paymentRef: e.paymentRef });
          break;
      }
    } catch (err) {
      const why = err instanceof ApiError ? `${err.code}: ${err.message}` : String(err);
      throw new Error(`Seed history event failed (${JSON.stringify(e)}): ${why}`);
    }
  }
}
