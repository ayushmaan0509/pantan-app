jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import { ApiError } from '../../types';
import { emptyDb, type AppSettings, type MockDb, type OfferDoc, type RedemptionDoc, type UserDoc } from '../db';
import { QrCodeService } from '../qrCodeService';
import {
  REDEMPTION_TRANSITIONS,
  addHours,
  advanceCampaigns,
  applyMultiplier,
  applyWalletDelta,
  assertCanClaim,
  assertCanCreateRedemption,
  assertCanReport,
  assertPartner,
  createClaimRecord,
  createRedemptionRecord,
  creditScan,
  isValidMobile,
  isValidUsername,
  ledgerBalance,
  ledgerFor,
  minRedeemFor,
  nextRedemptionState,
  paginate,
  processTimers,
  selectMultiplier,
  syncRedemptionLedger,
  todayEarned,
  transitionClaim,
  transitionRedemption,
  walletOf,
  type RedemptionAction,
} from '../rules';
import { buildSkus } from '../seed/catalog';

const SETTINGS: AppSettings = {
  pointValueInr: 1,
  minRedeemElectrician: 100,
  cancelReturnHours: 24,
  autoCompleteHours: 2,
  reportWindowHours: 24,
  electricianRequestsPerDay: 3,
  dealerPendingRequestsMax: 50,
  receiverAnswerMinutes: 15,
  dealerRequestsPerDay: 3,
  distributorPendingRequestsMax: 100,
};
const T0 = new Date(2026, 10, 2, 10, 0);

function user(uid: string, role: UserDoc['role'], extra: Partial<UserDoc> = {}): UserDoc {
  return {
    uid,
    role,
    status: 'ACTIVE',
    name: uid,
    businessName: role === 'ELECTRICIAN' ? undefined : `${uid} Biz`,
    username: uid,
    mobile: '9876543210',
    mobileVerified: true,
    publicId: uid.toUpperCase(),
    city: 'Kolkata',
    state: 'West Bengal',
    pincode: '700001',
    language: 'en',
    createdAt: T0.toISOString(),
    takingRedemptions: role === 'ELECTRICIAN' ? undefined : true,
    ...extra,
  };
}

function makeDb(): MockDb {
  const db = emptyDb(T0, SETTINGS);
  db.skus = buildSkus();
  const users = [
    user('elec', 'ELECTRICIAN'),
    user('dealer', 'DEALER', { linkedDistributorUid: 'dist', publicId: 'DL-0001' }),
    user('other_dealer', 'DEALER', { linkedDistributorUid: 'dist', publicId: 'DL-0002' }),
    user('dist', 'DISTRIBUTOR', { publicId: 'DS-0001' }),
    user('dist2', 'DISTRIBUTOR', { publicId: 'DS-0002' }),
  ];
  for (const u of users) db.users[u.uid] = u;
  // Opening balances via scans (electrician) and direct deltas (partners).
  creditScan(db, { uid: 'elec', sku: db.skus['P-146'], points: 1000, at: T0, ledgerId: 'l1' });
  creditScan(db, { uid: 'dealer', sku: db.skus['P-146'], points: 2000, at: T0, ledgerId: 'l2' });
  creditScan(db, { uid: 'dist', sku: db.skus['P-146'], points: 5000, at: T0, ledgerId: 'l3' });
  return db;
}

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ApiError) return { code: e.code, meta: e.meta };
    throw e;
  }
  return null;
};

const redeem = (db: MockDb, from = 'elec', to = 'dealer', points = 500, at = T0, id = 'RD-1') => {
  assertCanCreateRedemption(db, db.users[from], db.users[to], points, SETTINGS);
  return createRedemptionRecord(db, { id, redeemer: db.users[from], receiver: db.users[to], points, at });
};

const balanced = (db: MockDb) => {
  for (const uid of Object.keys(db.users)) expect(ledgerBalance(db, uid)).toBe(walletOf(db, uid).available);
};

describe('accounts (§10.4)', () => {
  it('validates usernames', () => {
    expect(isValidUsername('nabil')).toBe(true);
    expect(isValidUsername('abc.electricals_2')).toBe(true);
    expect(isValidUsername('ab')).toBe(false);
    expect(isValidUsername('Nabil')).toBe(false);
    expect(isValidUsername('a'.repeat(21))).toBe(false);
    expect(isValidUsername('no-dash')).toBe(false);
  });
  it('validates mobiles', () => {
    expect(isValidMobile('9876543210')).toBe(true);
    expect(isValidMobile('6000000000')).toBe(true);
    expect(isValidMobile('5876543210')).toBe(false);
    expect(isValidMobile('987654321')).toBe(false);
  });
});

describe('redemption minimums and partner rules', () => {
  it('electrician minimum is 100, partners have none', () => {
    expect(minRedeemFor('ELECTRICIAN', SETTINGS)).toBe(100);
    expect(minRedeemFor('DEALER', SETTINGS)).toBe(1);
    const db = makeDb();
    expect(code(() => assertCanCreateRedemption(db, db.users.elec, db.users.dealer, 50, SETTINGS))).toEqual({
      code: 'BELOW_MIN',
      meta: { min: 100 },
    });
    expect(code(() => assertCanCreateRedemption(db, db.users.dealer, db.users.dist, 1, SETTINGS))).toBeNull();
  });

  it('blocks more than the available balance', () => {
    const db = makeDb();
    expect(code(() => assertCanCreateRedemption(db, db.users.elec, db.users.dealer, 1001, SETTINGS))).toEqual({
      code: 'INSUFFICIENT',
      meta: { available: 1000 },
    });
  });

  it('electrician can use any dealer; dealer only its linked distributor', () => {
    const db = makeDb();
    expect(code(() => assertPartner(db, db.users.elec, db.users.other_dealer))).toBeNull();
    const r = code(() => assertPartner(db, db.users.dealer, db.users.dist2));
    expect(r?.code).toBe('NOT_LINKED');
    expect((r?.meta as { linked: { publicId: string } }).linked.publicId).toBe('DS-0001');
    expect(code(() => assertPartner(db, db.users.dealer, db.users.dist))).toBeNull();
  });

  it('wrong partner type is INVALID, paused is PAUSED, distributor cannot redeem', () => {
    const db = makeDb();
    expect(code(() => assertPartner(db, db.users.elec, db.users.dist))?.code).toBe('INVALID');
    expect(code(() => assertPartner(db, db.users.elec, undefined))?.code).toBe('INVALID');
    db.users.dealer.takingRedemptions = false;
    const p = code(() => assertPartner(db, db.users.elec, db.users.dealer));
    expect(p?.code).toBe('PAUSED');
    expect((p?.meta as { partner: { name: string } }).partner.name).toBe('dealer Biz');
    expect(code(() => assertPartner(db, db.users.dist, db.users.dealer))?.code).toBe('WRONG_ROLE');
  });

  it('allows one open (HELD or CASH_GIVEN) redemption per redeemer', () => {
    const db = makeDb();
    redeem(db);
    expect(code(() => assertCanCreateRedemption(db, db.users.elec, db.users.other_dealer, 100, SETTINGS))).toEqual({
      code: 'ACTIVE_EXISTS',
      meta: { redemptionId: 'RD-1' },
    });
    transitionRedemption(db, db.redemptions['RD-1'], 'GIVE_CASH', T0);
    expect(code(() => assertCanCreateRedemption(db, db.users.elec, db.users.other_dealer, 100, SETTINGS))?.code).toBe(
      'ACTIVE_EXISTS',
    );
    transitionRedemption(db, db.redemptions['RD-1'], 'CONFIRM', T0);
    expect(code(() => assertCanCreateRedemption(db, db.users.elec, db.users.other_dealer, 100, SETTINGS))).toBeNull();
  });
});

/** An old (pre-ADR-0014) cancelled row: points still held, waiting out the report window. */
const legacyCancel = (db: MockDb, r: RedemptionDoc, at = T0) => {
  r.state = 'CANCELLED_RETURNING';
  r.cancelledAt = at.toISOString();
  r.returnAt = addHours(at, 24).toISOString();
  r.reportDeadline = addHours(at, 24).toISOString();
  syncRedemptionLedger(db, r);
};

describe('cash handshake state machine and wallet effects (ADR-0014 §1)', () => {
  const w = (db: MockDb, uid: string) => {
    const x = walletOf(db, uid);
    return { available: x.available, onHold: x.onHold, frozen: x.frozen };
  };

  it('create: HELD, answerBy = +15 min; redeemer available −p, onHold +p; receiver unchanged', () => {
    const db = makeDb();
    const r = redeem(db);
    expect(r.state).toBe('HELD');
    expect(r.answerBy).toBe(new Date(T0.getTime() + 15 * 60_000).toISOString());
    expect(r.autoCompleteAt).toBeUndefined();
    expect(w(db, 'elec')).toEqual({ available: 500, onHold: 500, frozen: 0 });
    expect(w(db, 'dealer')).toEqual({ available: 2000, onHold: 0, frozen: 0 });
    expect(ledgerFor(db, 'elec', 'ALL')[0]).toMatchObject({ points: -500, struck: false });
    expect(ledgerFor(db, 'dealer', 'ALL').find((l) => l.refId === 'RD-1')).toBeUndefined();
    balanced(db);
  });

  it('GIVE_CASH: CASH_GIVEN, autoCompleteAt = +2 h, points still held', () => {
    const db = makeDb();
    const r = redeem(db);
    const at = addHours(T0, 0.1);
    transitionRedemption(db, r, 'GIVE_CASH', at);
    expect(r).toMatchObject({ state: 'CASH_GIVEN', cashGivenAt: at.toISOString() });
    expect(r.autoCompleteAt).toBe(addHours(at, 2).toISOString());
    expect(w(db, 'elec')).toEqual({ available: 500, onHold: 500, frozen: 0 });
    expect(w(db, 'dealer').available).toBe(2000);
    balanced(db);
  });

  it('CASH_GIVEN → COMPLETED by confirm: points move to the receiver', () => {
    const db = makeDb();
    const r = redeem(db);
    transitionRedemption(db, r, 'GIVE_CASH', T0);
    transitionRedemption(db, r, 'CONFIRM', T0);
    expect(r).toMatchObject({ state: 'COMPLETED', completedBy: 'REDEEMER' });
    expect(w(db, 'elec')).toEqual({ available: 500, onHold: 0, frozen: 0 });
    expect(w(db, 'dealer')).toEqual({ available: 2500, onHold: 0, frozen: 0 });
    expect(ledgerFor(db, 'elec', 'ALL')[0]).toMatchObject({ title: 'Reward Redeemed', status: 'done' });
    expect(ledgerFor(db, 'dealer', 'ALL')[0]).toMatchObject({
      type: 'REDEEM_CREDIT',
      title: 'From elec',
      subtitle: 'Gave ₹500 cash',
      points: 500,
      status: 'credited',
    });
    expect(todayEarned(db, 'dealer', T0)).toBe(2500);
    balanced(db);
  });

  it.each([
    ['CANCEL', 'CANCELLED', 'Redemption Cancelled', 'Request Cancelled'],
    ['DECLINE', 'DECLINED', 'Redemption Declined', 'Request Declined'],
    ['EXPIRE', 'EXPIRED', 'Redemption Expired', 'Request Expired'],
  ] as const)('HELD → RETURNED by %s: points back at once, reason %s', (action, reason, outTitle, inTitle) => {
    const db = makeDb();
    const r = redeem(db);
    transitionRedemption(db, r, action, addHours(T0, 0.1));
    expect(r).toMatchObject({ state: 'RETURNED', returnReason: reason });
    expect(r.returnedAt).toBeDefined();
    expect(w(db, 'elec')).toEqual({ available: 1000, onHold: 0, frozen: 0 });
    expect(w(db, 'dealer').available).toBe(2000);
    expect(ledgerFor(db, 'elec', 'ALL')[0]).toMatchObject({ title: outTitle, status: 'cancelled', struck: true });
    expect(ledgerFor(db, 'dealer', 'ALL')[0]).toMatchObject({ type: 'REDEEM_CANCELLED', title: inTitle, struck: true });
    balanced(db);
  });

  it('CASH_GIVEN → DISPUTED by NO_CASH: onHold → frozen, disputed by the redeemer', () => {
    const db = makeDb();
    const r = redeem(db);
    transitionRedemption(db, r, 'GIVE_CASH', T0);
    transitionRedemption(db, r, 'NO_CASH', addHours(T0, 0.5));
    expect(r).toMatchObject({ state: 'DISPUTED', disputedBy: 'REDEEMER' });
    expect(w(db, 'elec')).toEqual({ available: 500, onHold: 0, frozen: 500 });
    expect(ledgerFor(db, 'elec', 'ALL')[0]).toMatchObject({ status: 'review' });
    expect(ledgerFor(db, 'dealer', 'ALL')[0]).toMatchObject({ title: 'Cash Disputed', status: 'review', struck: false });
    balanced(db);
  });

  it('DISPUTED → RESOLVED_RECEIVER: frozen points go to the receiver', () => {
    const db = makeDb();
    const r = redeem(db);
    transitionRedemption(db, r, 'GIVE_CASH', T0);
    transitionRedemption(db, r, 'NO_CASH', T0);
    transitionRedemption(db, r, 'RESOLVE_RECEIVER', T0);
    expect(r.resolution).toBe('RECEIVER');
    expect(w(db, 'elec')).toEqual({ available: 500, onHold: 0, frozen: 0 });
    expect(w(db, 'dealer').available).toBe(2500);
    expect(ledgerFor(db, 'dealer', 'ALL')[0]).toMatchObject({ type: 'REDEEM_CREDIT', status: 'credited' });
    balanced(db);
  });

  it('DISPUTED → RESOLVED_REDEEMER: frozen points go back', () => {
    const db = makeDb();
    const r = redeem(db);
    transitionRedemption(db, r, 'GIVE_CASH', T0);
    transitionRedemption(db, r, 'NO_CASH', T0);
    transitionRedemption(db, r, 'RESOLVE_REDEEMER', T0);
    expect(w(db, 'elec')).toEqual({ available: 1000, onHold: 0, frozen: 0 });
    expect(w(db, 'dealer').available).toBe(2000);
    balanced(db);
  });

  it('old CANCELLED_RETURNING rows still return or go to review', () => {
    const db = makeDb();
    const a = redeem(db, 'elec', 'dealer', 300, T0, 'RD-A');
    legacyCancel(db, a);
    transitionRedemption(db, a, 'RETURN', addHours(T0, 24));
    expect(a).toMatchObject({ state: 'RETURNED' });
    const b = redeem(db, 'elec', 'dealer', 200, T0, 'RD-B');
    legacyCancel(db, b);
    expect(code(() => assertCanReport(b, addHours(T0, 23)))).toBeNull();
    expect(code(() => assertCanReport(b, addHours(T0, 25)))?.code).toBe('WINDOW_CLOSED');
    transitionRedemption(db, b, 'REPORT', addHours(T0, 1));
    expect(b).toMatchObject({ state: 'DISPUTED' });
    expect(db.fraudFlags.elec.reportedCancels).toBe(1);
    expect(walletOf(db, 'elec')).toMatchObject({ available: 800, onHold: 0, frozen: 200 });
    expect(code(() => assertCanReport(a, addHours(T0, 24)))?.code).toBe('WINDOW_CLOSED');
    balanced(db);
  });

  it('rejects every transition not in the diagram', () => {
    const states = [
      'HELD',
      'CASH_GIVEN',
      'COMPLETED',
      'CANCELLED_RETURNING',
      'RETURNED',
      'DISPUTED',
      'RESOLVED_RECEIVER',
      'RESOLVED_REDEEMER',
    ] as const;
    for (const s of states) {
      for (const a of Object.keys(REDEMPTION_TRANSITIONS) as RedemptionAction[]) {
        const allowed = REDEMPTION_TRANSITIONS[a].from === s;
        expect([s, a, nextRedemptionState(s, a) !== null]).toEqual([s, a, allowed]);
      }
    }
    const db = makeDb();
    const r = redeem(db);
    // The redeemer can't confirm before the shop says it gave the cash.
    expect(code(() => transitionRedemption(db, r, 'CONFIRM', T0))?.code).toBe('INVALID_STATE');
    transitionRedemption(db, r, 'GIVE_CASH', T0);
    expect(code(() => transitionRedemption(db, r, 'CANCEL', T0))?.code).toBe('INVALID_STATE');
    expect(code(() => transitionRedemption(db, r, 'DECLINE', T0))?.code).toBe('INVALID_STATE');
  });
});

describe('timers', () => {
  it('expires HELD 15 minutes after create with no answer', () => {
    const db = makeDb();
    const r = redeem(db);
    expect(processTimers(db, new Date(T0.getTime() + 14 * 60_000))).toEqual([]);
    const done = processTimers(db, addHours(T0, 1));
    expect(done).toEqual([{ redemptionId: 'RD-1', action: 'EXPIRE', from: 'HELD', to: 'RETURNED', at: r.answerBy }]);
    expect(r).toMatchObject({ returnReason: 'EXPIRED', returnedAt: r.answerBy });
    expect(walletOf(db, 'elec')).toMatchObject({ available: 1000, onHold: 0 });
    balanced(db);
  });

  it('auto-completes CASH_GIVEN 2 hours after Give cash', () => {
    const db = makeDb();
    const r = redeem(db);
    const given = addHours(T0, 0.2);
    transitionRedemption(db, r, 'GIVE_CASH', given);
    expect(processTimers(db, addHours(given, 1.99))).toEqual([]);
    const done = processTimers(db, addHours(given, 3));
    expect(done).toEqual([
      { redemptionId: 'RD-1', action: 'AUTO_COMPLETE', from: 'CASH_GIVEN', to: 'COMPLETED', at: r.autoCompleteAt },
    ]);
    expect(r).toMatchObject({ completedBy: 'AUTO', completedAt: r.autoCompleteAt });
    expect(walletOf(db, 'dealer').available).toBe(2500);
    balanced(db);
  });

  it('returns an old CANCELLED_RETURNING after 24 hours, but not a reported one', () => {
    const db = makeDb();
    const a = redeem(db, 'elec', 'dealer', 300, T0, 'RD-A');
    legacyCancel(db, a);
    const b = redeem(db, 'elec', 'dealer', 200, T0, 'RD-B');
    legacyCancel(db, b);
    transitionRedemption(db, b, 'REPORT', T0);
    expect(processTimers(db, addHours(T0, 23))).toEqual([]);
    const done = processTimers(db, addHours(T0, 30));
    expect(done.map((t) => [t.redemptionId, t.to])).toEqual([['RD-A', 'RETURNED']]);
    expect(walletOf(db, 'elec')).toMatchObject({ available: 800, onHold: 0, frozen: 200 });
    balanced(db);
  });
});

describe('claims (§10.3)', () => {
  it('reserves on submit, deducts on PAID', () => {
    const db = makeDb();
    expect(code(() => assertCanClaim(db.users.dist, 0, 5000, true, true))?.code).toBe('BELOW_MIN');
    expect(code(() => assertCanClaim(db.users.dist, 6000, 5000, true, true))?.code).toBe('INSUFFICIENT');
    expect(code(() => assertCanClaim(db.users.dist, 100, 5000, false, true))?.code).toBe('VALIDATION');
    expect(code(() => assertCanClaim(db.users.dealer, 100, 5000, true, true))?.code).toBe('WRONG_ROLE');
    const c = createClaimRecord(db, { id: 'CL-1', distributorUid: 'dist', points: 4000, at: T0 });
    expect(walletOf(db, 'dist')).toMatchObject({ available: 1000, inClaims: 4000 });
    expect(ledgerFor(db, 'dist', 'ALL')[0]).toMatchObject({ title: 'Claim to Pantan', subtitle: 'CL-1 · Under review', status: 'pending' });
    transitionClaim(db, c, 'PAY', T0, { paymentRef: 'UTR1' });
    expect(walletOf(db, 'dist')).toMatchObject({ available: 1000, inClaims: 0 });
    expect(ledgerFor(db, 'dist', 'ALL')[0]).toMatchObject({ subtitle: 'CL-1 · Paid to bank', status: 'paid' });
    expect(code(() => transitionClaim(db, c, 'REJECT', T0))?.code).toBe('INVALID_STATE');
    balanced(db);
  });

  it('returns points on REJECTED', () => {
    const db = makeDb();
    const c = createClaimRecord(db, { id: 'CL-2', distributorUid: 'dist', points: 4000, at: T0 });
    transitionClaim(db, c, 'REJECT', T0);
    expect(walletOf(db, 'dist')).toMatchObject({ available: 5000, inClaims: 0 });
    expect(ledgerFor(db, 'dist', 'ALL')[0]).toMatchObject({ status: 'rejected', struck: true });
    balanced(db);
  });
});

describe('QR codes (ADR-0006)', () => {
  const qrDb = () => {
    const db = makeDb();
    db.qrCodes['PAN-0A7K-3M2Q-9XR4'] = { id: 'PAN-0A7K-3M2Q-9XR4', skuId: 'P-107', code: 'PAN-0A7K-3M2Q-9XR4', status: 'UNUSED', batchId: 'b' };
    db.qrCodes['PAN-0B00-0001-ABCD'] = { id: 'PAN-0B00-0001-ABCD', skuId: 'P-108K', code: 'PAN-0B00-0001-ABCD', status: 'UNUSED', batchId: 'b' };
    return db;
  };
  const elec = { uid: 'elec', role: 'ELECTRICIAN' as const };

  it('validates bare codes, dashless codes and payloads', () => {
    const db = qrDb();
    expect(QrCodeService.validate(db, 'PANTAN:P:PAN-0A7K-3M2Q-9XR4', elec).sku.id).toBe('P-107');
    expect(QrCodeService.validate(db, 'pan 0a7k 3m2q 9xr4', elec).qr.id).toBe('PAN-0A7K-3M2Q-9XR4');
    expect(code(() => QrCodeService.validate(db, 'PANTAN:D:DL-2231', elec))?.code).toBe('INVALID');
    expect(code(() => QrCodeService.validate(db, 'hello', elec))?.code).toBe('INVALID');
    expect(code(() => QrCodeService.validate(db, 'PAN-ZZZZ-ZZZZ-ZZZZ', elec))?.code).toBe('INVALID');
    expect(code(() => QrCodeService.validate(db, 'PAN-0B00-0001-ABCD', elec))?.code).toBe('NOT_ELIGIBLE');
    expect(code(() => QrCodeService.validate(db, 'PAN-0A7K-3M2Q-9XR4', { uid: 'dealer', role: 'DEALER' }))?.code).toBe('WRONG_ROLE');
  });

  it('can be used once: reuse is ALREADY_USED with usedAt and byYou', () => {
    const db = qrDb();
    QrCodeService.consume(db, 'PAN-0A7K-3M2Q-9XR4', elec, T0);
    expect(code(() => QrCodeService.validate(db, 'PAN-0A7K-3M2Q-9XR4', elec))).toEqual({
      code: 'ALREADY_USED',
      meta: { usedAt: T0.toISOString(), byYou: true, productName: '16A 1-Way Switch' },
    });
    db.users.elec2 = user('elec2', 'ELECTRICIAN');
    const other = code(() => QrCodeService.consume(db, 'PAN-0A7K-3M2Q-9XR4', { uid: 'elec2', role: 'ELECTRICIAN' }, T0));
    expect(other).toMatchObject({ code: 'ALREADY_USED', meta: { byYou: false } });
  });
});

describe('offers (§10.1)', () => {
  const dp: OfferDoc = {
    id: 'double-points',
    type: 'MULTIPLIER',
    order: 1,
    title: 'Double Points Week',
    subtitle: '',
    dateText: '',
    startsAt: addHours(T0, -24).toISOString(),
    endsAt: addHours(T0, 24).toISOString(),
    eligibleCategories: ['switches', 'sockets'],
    multiplier: 2,
    label: 'Double Points Week',
  };

  it('applies 2× to switches and sockets only while active', () => {
    expect(selectMultiplier([dp], 'switches', T0)).toEqual({ factor: 2, label: 'Double Points Week', offerId: 'double-points' });
    expect(selectMultiplier([dp], 'sockets', T0)?.factor).toBe(2);
    expect(selectMultiplier([dp], 'wires', T0)).toBeUndefined();
    expect(selectMultiplier([dp], 'switches', addHours(T0, 25))).toBeUndefined();
    expect(selectMultiplier([dp], 'switches', addHours(T0, -25))).toBeUndefined();
    expect(applyMultiplier(100, { factor: 2 })).toBe(200);
    expect(applyMultiplier(100)).toBe(100);
  });

  it('labels the ledger row with the multiplier', () => {
    const db = makeDb();
    const item = creditScan(db, { uid: 'elec', sku: db.skus['P-107'], points: 200, at: T0, multiplier: { factor: 2, label: 'Double Points Week' }, refId: 'X' });
    expect(item.subtitle).toBe('16A 1-Way Switch · 2× Double Points Week');
  });

  it('credits the campaign bonus once on the goal scan', () => {
    const db = makeDb();
    db.offers.festive = { id: 'festive', type: 'CAMPAIGN', order: 2, title: 'Festive', subtitle: '', dateText: '', goal: 10, bonus: 50, bonusTitle: 'Festive Bonus', startsAt: addHours(T0, -1).toISOString(), endsAt: addHours(T0, 100).toISOString() };
    db.campaignProgress.festive = { elec: { count: 8, bonusCredited: false } };
    expect(advanceCampaigns(db, 'elec', db.skus['P-107'], T0)).toEqual([]);
    const b = advanceCampaigns(db, 'elec', db.skus['P-107'], T0);
    expect(b.map((x) => [x.points, x.title])).toEqual([[50, 'Festive Bonus']]);
    expect(advanceCampaigns(db, 'elec', db.skus['P-107'], T0)).toEqual([]);
    expect(walletOf(db, 'elec').available).toBe(1050);
    balanced(db);
  });
});

describe('ledger pagination and wallet guard', () => {
  it('pages newest first with a keyset cursor', () => {
    const items = Array.from({ length: 45 }, (_, i) => ({ id: `i${String(i).padStart(2, '0')}`, createdAt: addHours(T0, -i).toISOString() }));
    const p1 = paginate(items);
    expect(p1.items).toHaveLength(20);
    const p2 = paginate(items, p1.nextCursor);
    expect(p2.items[0].id).toBe('i20');
    const p3 = paginate(items, p2.nextCursor);
    expect(p3.items).toHaveLength(5);
    expect(p3.nextCursor).toBeUndefined();
  });

  it('never lets a wallet bucket go negative', () => {
    const db = makeDb();
    expect(() => applyWalletDelta(db, 'elec', { onHold: -1 }, T0)).toThrow();
  });
});
