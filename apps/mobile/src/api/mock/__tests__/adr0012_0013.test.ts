import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, FEATURE_FLAGS, isGuestSession, isPictureBanner, type PantanApi, type RegisterElectrician } from '../../types';
import type { DemoControls } from '../../demo';
import { DB_KEY, emptyDb, type AppSettings, type MockDb, type UserDoc } from '../db';
import { createMockApi } from '../MockApi';
import {
  assertCanRequestDealer,
  decideElectricianRequest,
  findDealer,
  istMidnight,
  latestRequestOf,
  openElectricianRequest,
  requestsLeftToday,
} from '../rules';
import { SEEDED_REQUEST_ID } from '../seed';
import { DEMO_CODES, DEMO_STAND_INS } from '../seed/catalog';

// babel-jest hoists this above the imports, so the modules above see the in-memory storage.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

/**
 * The demo backend's ADR-0012 / ADR-0013 rules, which must match the live backend
 * (supabase/CONTRACT-0012-0013.md): box vs product codes, dealer approval and the guest lock,
 * feature flags, picture banners and hidden groups.
 */

let api: PantanApi;
let demo: DemoControls;

beforeEach(async () => {
  await AsyncStorage.clear();
  ({ api, demo } = createMockApi());
});

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error('expected an ApiError');
}

const loginNabil = () => api.login({ role: 'ELECTRICIAN', identifier: 'nabil', password: 'demo1234' });
const GUEST_LOCK = { code: 'NOT_ACTIVE', meta: { reason: 'AWAITING_DEALER_APPROVAL' } };

/** Verifies the email, then registers Ravi (or someone else) as an electrician. */
async function signUp(extra: Partial<RegisterElectrician> = {}, who = { mobile: '9123456789', username: 'ravi' }) {
  const target = { channel: 'email' as const, mobile: who.mobile, email: `${who.username}@example.com` };
  const { verificationToken } = await api.verifySignupOtp(target, '123456');
  return api.registerElectrician({
    name: 'Ravi Roy', mobile: who.mobile, username: who.username, email: target.email, password: 'secret123',
    verificationToken, pincode: '700001', city: 'Kolkata', state: 'West Bengal', language: 'en', ...extra,
  });
}

// ================================================================ box codes (ADR-0013 §1)

describe('box codes and product codes', () => {
  it('a dealer earns his own points from a box code, at once, with no offers', async () => {
    await demo.switchPersona('DEALER');
    const p = await api.verifyBoxCode(`PANTAN:P:${DEMO_CODES.firstBox}`);
    // Switches: 10 dealer points a box (DEMO_GROUP_DEALER_POINTS); Double Points Week doesn't apply.
    expect(p).toMatchObject({ code: DEMO_CODES.firstBox, points: 10, basePoints: 10, product: { id: 'P-107', points: 100 } });
    expect(p.multiplier).toBeUndefined();
    const res = await api.claimBoxPoints(p.qrId);
    expect(res.credited).toBe(10);
    expect(res).not.toHaveProperty('bonus');
    expect(res.wallet).toMatchObject({ available: 2010, todayEarned: 1510 });
    expect(res.ledgerItem).toMatchObject({
      id: `led_box_${DEMO_CODES.firstBox}`, type: 'SCAN_CREDIT', points: 10, title: 'Box scan',
      subtitle: '16A 1-Way Switch', status: 'credited', icon: 'earn', refType: 'QR', refId: DEMO_CODES.firstBox,
    });
    expect((await api.getNotifications())[0]).toMatchObject({
      type: 'POINTS_ADDED', title: 'Points Added',
      body: '10 points have been added to your account for a box of 16A 1-Way Switch.',
      deepLink: { screen: 'DealerHistory' },
    });
    expect((await api.getLedger({ filter: 'EARNED' })).items[0].title).toBe('Box scan');
    // Each code works once.
    expect((await err(api.verifyBoxCode(DEMO_CODES.firstBox))).meta).toMatchObject({ byYou: true, productName: '16A 1-Way Switch' });
    expect((await err(api.claimBoxPoints(p.qrId))).code).toBe('ALREADY_USED');
  });

  it('the wrong kind of code is a friendly message and is never used up', async () => {
    await demo.switchPersona('DEALER');
    const asDealer = await err(api.verifyBoxCode(DEMO_CODES.firstScan));
    expect(asDealer).toMatchObject({ code: 'WRONG_CODE_KIND', message: 'This code is for electricians.', meta: { kind: 'PRODUCT' } });
    expect((await err(api.claimBoxPoints(DEMO_CODES.firstScan))).code).toBe('WRONG_CODE_KIND');

    await loginNabil();
    const asElectrician = await err(api.verifyProductCode(`PANTAN:P:${DEMO_CODES.firstBox}`));
    expect(asElectrician).toMatchObject({
      code: 'WRONG_CODE_KIND',
      message: "This is the dealer's box code. Scan the code inside the box.",
      meta: { kind: 'BOX' },
    });
    expect((await err(api.claimProductPoints(DEMO_CODES.firstBox))).code).toBe('WRONG_CODE_KIND');
    // Both codes still work for the right person.
    expect((await api.claimProductPoints(DEMO_CODES.firstScan)).credited).toBe(200);
    await demo.switchPersona('DEALER');
    expect((await api.claimBoxPoints(DEMO_CODES.firstBox)).credited).toBe(10);
  });

  it('each scanner is for one role; used, not-eligible and invalid boxes', async () => {
    await loginNabil();
    expect((await err(api.verifyBoxCode(DEMO_CODES.firstBox))).code).toBe('WRONG_ROLE');
    await demo.switchPersona('DEALER');
    expect((await err(api.verifyProductCode(DEMO_CODES.firstScan))).code).toBe('WRONG_ROLE');
    expect(await err(api.verifyBoxCode(DEMO_CODES.boxAlreadyUsed))).toMatchObject({
      code: 'ALREADY_USED', meta: { byYou: false, productName: 'SP 32A Mini Modular' },
    });
    expect((await err(api.verifyBoxCode(DEMO_CODES.boxNotEligible))).code).toBe('NOT_ELIGIBLE');
    expect((await err(api.verifyBoxCode('PANTAN:D:DL-2231'))).code).toBe('INVALID');
    await demo.switchPersona('DISTRIBUTOR');
    expect((await err(api.verifyBoxCode(DEMO_CODES.firstBox))).code).toBe('WRONG_ROLE');
    // A box code still opens its product page.
    expect((await api.getProduct(DEMO_CODES.firstBox)).id).toBe('P-107');
  });

  it('the demo hands out box codes for the dealer scanner', async () => {
    expect(await demo.nextSimulatedScan('BOX')).toBe(`PANTAN:P:${DEMO_CODES.firstBox}`);
    demo.setNextScan('alreadyUsed');
    expect(await demo.nextSimulatedScan('BOX')).toBe(`PANTAN:P:${DEMO_CODES.boxAlreadyUsed}`);
    demo.setNextScan('notEligible');
    expect(await demo.nextSimulatedScan('BOX')).toBe(`PANTAN:P:${DEMO_CODES.boxNotEligible}`);
    expect(demo.getNextScan()).toBeNull();
    await demo.switchPersona('DEALER');
    await api.claimBoxPoints(DEMO_CODES.firstBox);
    const next = await demo.nextSimulatedScan('BOX');
    expect(next).not.toBe(`PANTAN:P:${DEMO_CODES.firstBox}`);
    expect((await api.verifyBoxCode(next)).points).toBe(10);
    // The product scanner's codes are unaffected.
    expect(await demo.nextSimulatedScan('PRODUCT')).toBe(`PANTAN:P:${DEMO_CODES.firstScan}`);
    expect((await demo.demoQrCodes()).find((q) => q.label === 'Next box (dealer)')?.payload).toBe(next);
  });
});

// ================================================================ dealer approval (ADR-0013 §2–3)

describe('dealer approval and guest mode', () => {
  it('looks up a dealer by ID or QR, before sign-in', async () => {
    expect(await api.lookupDealer('dl 2231')).toMatchObject({ role: 'DEALER', publicId: 'DL-2231', name: 'ABC Electricals', ownerName: 'Amit Shaw', location: 'Burrabazar, Kolkata', takingRedemptions: true });
    expect((await api.lookupDealer('PANTAN:D:DL-2187')).name).toBe('Sen Lighting');
    expect((await err(api.lookupDealer('DS-0417'))).code).toBe('NOT_FOUND');
    expect((await err(api.lookupDealer('DL-9999'))).message).toBe('No dealer found with this ID.');
    expect((await err(api.lookupDealer('  '))).meta).toEqual({ field: 'dealerId' });
  });

  it('signs up as a guest; a refused sign-up creates nothing', async () => {
    expect((await err(signUp())).meta).toEqual({ field: 'dealerId' });
    expect((await err(signUp({ dealerId: 'DS-0417' }))).code).toBe('NOT_FOUND');
    expect(await api.isUsernameAvailable('ravi')).toBe(true);
    expect(await api.getSession()).toBeNull();

    const s = await signUp({ dealerId: 'pantan:d:dl-2231' });
    expect(s).toMatchObject({ role: 'ELECTRICIAN', status: 'PENDING_APPROVAL', displayName: 'Ravi Roy' });
    expect(s.publicId).toMatch(/^PAN-1\d{4}$/);
    expect(isGuestSession(s)).toBe(true);
    expect(await api.getSession()).toEqual(s);
    expect(await api.getMyDealerRequest()).toMatchObject({
      status: 'PENDING', dealer: { publicId: 'DL-2231', name: 'ABC Electricals' }, requestsLeftToday: 2,
    });
  });

  it('locks points, scanning and redeeming for a guest, and leaves browsing open', async () => {
    await signUp({ dealerId: 'DL-2231' });
    for (const locked of [
      () => api.getWallet(),
      () => api.getLedger({ filter: 'ALL' }),
      () => api.verifyProductCode(DEMO_CODES.firstScan),
      () => api.claimProductPoints(DEMO_CODES.firstScan),
      () => api.resolvePartnerQr('PANTAN:D:DL-2231', 'DEALER'),
      () => api.createRedemption({ partnerId: 'DL-2231', points: 100 }),
      () => api.getActiveRedemption(),
      () => api.getRedemption('RD-20930'),
    ]) {
      expect(await err(locked())).toMatchObject(GUEST_LOCK);
    }
    expect((await api.getMe()).status).toBe('PENDING_APPROVAL');
    expect((await api.updateProfile({ city: 'Howrah' })).city).toBe('Howrah');
    expect(await api.getNotifications()).toEqual([]);
    expect((await api.getCategories()).length).toBeGreaterThan(0);
    expect((await api.getProducts('switches')).length).toBeGreaterThan(0);
    expect(await api.getHomeBanners()).toHaveLength(3);
    expect((await api.getOffers()).offers.length).toBeGreaterThan(0);
    // The lock comes before any flag.
    await demo.setFeatureFlag('scanning', false);
    expect(await err(api.verifyProductCode(DEMO_CODES.firstScan))).toMatchObject(GUEST_LOCK);
    // He signs in again as a guest, with no error.
    await api.logout();
    expect((await api.login({ role: 'ELECTRICIAN', identifier: 'ravi', password: 'secret123' })).status).toBe('PENDING_APPROVAL');
  });

  it('the dealer is told, approves, and the electrician becomes a normal electrician', async () => {
    const s = await signUp({ dealerId: 'DL-2231' });
    await demo.switchPersona('DEALER');
    expect((await api.getNotifications())[0]).toMatchObject({
      type: 'ELECTRICIAN_REQUEST', title: 'New Electrician', tone: 'blue', icon: 'user', read: false,
      body: `Ravi Roy (${s.publicId}) wants to join Pantan Rewards as your electrician. Approve or reject.`,
      deepLink: { screen: 'DealerElectricians' },
    });
    // Oldest first: the seeded guest, then Ravi.
    const pending = await api.listElectricianRequests();
    expect(pending.map((r) => r.electrician.name)).toEqual(['Bikash Mondal', 'Ravi Roy']);
    expect(pending[1]).toMatchObject({
      status: 'PENDING',
      electrician: { uid: s.uid, publicId: s.publicId, mobile: '9123456789', city: 'Kolkata', state: 'West Bengal', pincode: '700001' },
    });
    expect(pending[1]).not.toHaveProperty('decidedAt');
    const id = pending[1].requestId;
    expect(id).toMatch(/^ER-\d{6}$/);

    const done = await api.approveElectrician(id.toLowerCase());
    expect(done).toMatchObject({ requestId: id, status: 'APPROVED' });
    expect(typeof done.decidedAt).toBe('string');
    expect(await err(api.approveElectrician(id))).toMatchObject({ code: 'INVALID_STATE', meta: { state: 'APPROVED' } });
    expect((await err(api.rejectElectrician(id))).code).toBe('INVALID_STATE');
    expect((await err(api.approveElectrician('ER-000000'))).code).toBe('NOT_FOUND');
    expect((await api.listElectricianRequests()).map((r) => r.requestId)).toEqual([SEEDED_REQUEST_ID]);
    expect((await api.listElectricianRequests('DECIDED')).map((r) => r.requestId)).toEqual([id]);
    expect((await err(api.listElectricianRequests('NOPE' as 'DECIDED'))).meta).toEqual({ field: 'status' });

    await api.logout();
    const active = await api.login({ role: 'ELECTRICIAN', identifier: 'ravi', password: 'secret123' });
    expect(active.status).toBe('ACTIVE');
    expect(isGuestSession(active)).toBe(false);
    expect((await api.getWallet()).available).toBe(0);
    expect((await api.getNotifications())[0]).toMatchObject({
      type: 'ELECTRICIAN_APPROVED', title: "You're approved", deepLink: { screen: 'Main' },
      body: 'ABC Electricals approved your account. You can now scan products and earn points.',
    });
    expect(await api.getMyDealerRequest()).toMatchObject({ status: 'APPROVED', requestId: id });
    expect(await err(api.changeDealer('DL-2187'))).toMatchObject({ code: 'INVALID_STATE', meta: { state: 'ACTIVE' } });
    // He can now scan and redeem at any dealer.
    expect((await api.claimProductPoints(DEMO_CODES.firstScan)).credited).toBe(200);
    expect((await api.resolvePartnerQr('PANTAN:D:DL-2154', 'DEALER')).name).toBe('Kumar Electric House');
  });

  it('rejected: he stays a guest and picks another dealer', async () => {
    const guest = await demo.switchToGuestElectrician();
    expect(guest).toMatchObject({ status: 'PENDING_APPROVAL', displayName: 'Bikash Mondal' });
    expect(await api.getMyDealerRequest()).toMatchObject({ requestId: SEEDED_REQUEST_ID, status: 'PENDING', dealer: { name: 'ABC Electricals' } });
    expect(await err(api.changeDealer('DL-2231'))).toMatchObject({
      code: 'INVALID_STATE', message: "You're already waiting for this dealer.", meta: { state: 'PENDING' },
    });

    const moved = await api.changeDealer('DL-2154');
    expect(moved).toMatchObject({ status: 'PENDING', dealer: { name: 'Kumar Electric House' } });
    expect(moved.requestId).not.toBe(SEEDED_REQUEST_ID);
    await demo.switchPersona('DEALER');
    expect(await api.listElectricianRequests()).toEqual([]); // cancelled requests never show
    expect(await api.listElectricianRequests('DECIDED')).toEqual([]);

    await demo.switchToGuestElectrician();
    expect(await demo.simulateDealerRejects()).toBe("Kumar Electric House didn't approve Bikash Mondal.");
    expect(await api.getMyDealerRequest()).toMatchObject({ status: 'REJECTED', rejectReason: 'Not a customer of this shop.' });
    expect((await api.getNotifications())[0]).toMatchObject({
      type: 'ELECTRICIAN_REJECTED', title: 'Request Not Approved', deepLink: { screen: 'Main' },
      body: "Kumar Electric House didn't approve your request. Reason: Not a customer of this shop. You can choose another dealer.",
    });
    expect((await api.getSession())?.status).toBe('PENDING_APPROVAL');
    expect(await err(api.getWallet())).toMatchObject(GUEST_LOCK);

    expect((await api.changeDealer('DL-2231')).dealer.name).toBe('ABC Electricals');
    expect(await demo.simulateDealerApproves()).toBe('ABC Electricals approved Bikash Mondal.');
    expect((await api.getSession())?.status).toBe('ACTIVE');
  });

  it('allows 3 dealer requests a day, sign-up included', async () => {
    await signUp({ dealerId: 'DL-2231' });
    expect((await api.changeDealer('DL-2187')).requestsLeftToday).toBe(1);
    expect((await api.changeDealer('DL-2154')).requestsLeftToday).toBe(0);
    expect(await err(api.changeDealer('DL-2231'))).toMatchObject({
      code: 'LIMIT_REACHED', meta: { reason: 'REQUESTS_PER_DAY', limit: 3 },
    });
    expect((await api.getMyDealerRequest())?.dealer.name).toBe('Kumar Electric House');
    await demo.advanceClock(24);
    expect((await api.changeDealer('DL-2231')).requestsLeftToday).toBe(2);
  });

  it('keeps every existing account active, and nothing expires', async () => {
    expect((await loginNabil()).status).toBe('ACTIVE');
    expect(await api.getMyDealerRequest()).toBeNull();
    expect((await demo.switchPersona('DEALER')).status).toBe('ACTIVE');
    expect((await demo.switchPersona('DISTRIBUTOR')).status).toBe('ACTIVE');
    expect(await err(api.listElectricianRequests())).toMatchObject({ code: 'WRONG_ROLE' });
    await demo.advanceClock(24 * 30);
    await demo.switchPersona('DEALER');
    expect((await api.listElectricianRequests()).map((r) => r.requestId)).toEqual([SEEDED_REQUEST_ID]);
  });

  it('with approval switched off, a new electrician is active at once and dealerId is ignored', async () => {
    await demo.setFeatureFlag('electrician_dealer_approval', false);
    const s = await signUp({ dealerId: 'DL-9999' });
    expect(s.status).toBe('ACTIVE');
    expect(await api.getMyDealerRequest()).toBeNull();
  });
});

describe('dealer approval rules', () => {
  const SETTINGS: AppSettings = {
    pointValueInr: 1, minRedeemElectrician: 100, cancelReturnHours: 24, autoCompleteHours: 2,
    reportWindowHours: 24, electricianRequestsPerDay: 3, dealerPendingRequestsMax: 50,
    receiverAnswerMinutes: 15, dealerRequestsPerDay: 3, distributorPendingRequestsMax: 100,
  };
  const T0 = new Date('2026-12-03T06:00:00.000Z');
  const dealer = (uid: string, publicId: string, status: UserDoc['status'] = 'ACTIVE'): UserDoc => ({
    uid, role: 'DEALER', status, name: uid, businessName: `${uid} Shop`, username: uid, mobile: '9830000000',
    mobileVerified: true, publicId, city: 'Kolkata', state: 'West Bengal', pincode: '700001', language: 'en',
    createdAt: T0.toISOString(), takingRedemptions: true,
  });
  const dbWith = (...users: UserDoc[]): MockDb => {
    const db = emptyDb(T0, SETTINGS);
    for (const u of users) db.users[u.uid] = u;
    return db;
  };
  const codeOf = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e instanceof ApiError ? { code: e.code, meta: e.meta } : e;
    }
    return undefined;
  };

  it('counts the day from midnight in India', () => {
    expect(istMidnight(new Date('2026-12-03T18:29:00.000Z')).toISOString()).toBe('2026-12-02T18:30:00.000Z');
    expect(istMidnight(new Date('2026-12-03T18:30:00.000Z')).toISOString()).toBe('2026-12-03T18:30:00.000Z');
    const db = dbWith(dealer('d', 'DL-0001'));
    openElectricianRequest(db, { id: 'ER-000001', electricianUid: 'e', dealerUid: 'd', at: new Date('2026-12-03T18:00:00.000Z') });
    expect(requestsLeftToday(db, 'e', new Date('2026-12-03T18:29:00.000Z'))).toBe(2);
    expect(requestsLeftToday(db, 'e', new Date('2026-12-03T18:31:00.000Z'))).toBe(3);
  });

  it('a dealer takes at most 50 waiting requests; his own earlier one does not count', () => {
    const d = dealer('d', 'DL-0001');
    const db = dbWith(d);
    for (let i = 0; i < 50; i++) {
      openElectricianRequest(db, { id: `ER-1000${String(i).padStart(2, '0')}`, electricianUid: `e${i}`, dealerUid: 'd', at: T0 });
    }
    expect(codeOf(() => assertCanRequestDealer(db, null, d, T0))).toEqual({
      code: 'LIMIT_REACHED', meta: { reason: 'DEALER_PENDING', limit: 50 },
    });
    expect(codeOf(() => assertCanRequestDealer(db, 'e0', d, T0))).toBeUndefined();
  });

  it('only an active dealer, found by ID or QR', () => {
    const db = dbWith(dealer('d', 'DL-0001'), dealer('x', 'DL-0002', 'BLOCKED'));
    expect(findDealer(db, 'PANTAN:D:dl-0001').uid).toBe('d');
    expect(codeOf(() => findDealer(db, 'DL-0002'))).toMatchObject({ code: 'NOT_ACTIVE' });
    expect(codeOf(() => findDealer(db, 'x'.repeat(201)))).toEqual({ code: 'VALIDATION', meta: { field: 'dealerId', max: 200 } });
  });

  it('a decided or cancelled request cannot be decided again; pending comes first', () => {
    const db = dbWith(dealer('d', 'DL-0001'), dealer('d2', 'DL-0002'));
    const first = openElectricianRequest(db, { id: 'ER-000001', electricianUid: 'e', dealerUid: 'd', at: T0 });
    const later = new Date(T0.getTime() + 60_000);
    const second = openElectricianRequest(db, { id: 'ER-000002', electricianUid: 'e', dealerUid: 'd2', at: later });
    expect(first).toMatchObject({ status: 'CANCELLED', decidedAt: later.toISOString() });
    expect(codeOf(() => decideElectricianRequest(db, first, true, undefined, 'DEALER', later))).toEqual({
      code: 'INVALID_STATE', meta: { state: 'CANCELLED' },
    });
    expect(latestRequestOf(db, 'e')?.id).toBe(second.id);
    decideElectricianRequest(db, second, false, 'No.', 'DEALER', later);
    expect(second).toMatchObject({ status: 'REJECTED', rejectReason: 'No.', decidedBy: 'DEALER' });
    expect(latestRequestOf(db, 'e')?.id).toBe(second.id);
  });
});

// ================================================================ feature flags (ADR-0012 §4)

describe('feature flags', () => {
  it('lists all 11 flags, all on, before sign-in', async () => {
    const { flags } = await api.getAppConfig();
    expect(Object.keys(flags).sort()).toEqual([...FEATURE_FLAGS].sort());
    expect(Object.values(flags).every(Boolean)).toBe(true);
  });

  it('a flag that is off answers FEATURE_OFF, and survives a restart', async () => {
    const off = (flag: string) => ({ code: 'FEATURE_OFF', message: 'This is paused for now. Please try again later.', meta: { flag } });
    await loginNabil();
    await demo.setFeatureFlag('scanning', false);
    expect((await api.getAppConfig()).flags.scanning).toBe(false);
    expect(await err(api.verifyProductCode(DEMO_CODES.firstScan))).toMatchObject(off('scanning'));
    expect(await err(api.claimProductPoints(DEMO_CODES.firstScan))).toMatchObject(off('scanning'));
    expect((await api.getWallet()).available).toBe(420); // wallet and history are never gated

    await demo.switchPersona('DEALER');
    expect((await api.verifyBoxCode(DEMO_CODES.firstBox)).points).toBe(10); // a separate switch
    await demo.setFeatureFlag('dealer_box_scanning', false);
    expect(await err(api.claimBoxPoints(DEMO_CODES.firstBox))).toMatchObject(off('dealer_box_scanning'));

    const again = createMockApi();
    expect((await again.api.getAppConfig()).flags).toMatchObject({ scanning: false, dealer_box_scanning: false, offers: true });
  });

  it('redemptions are switched per role, and what is in progress always finishes', async () => {
    await loginNabil();
    const r = await api.createRedemption({ partnerId: 'DL-2231', points: 100 });
    await demo.setFeatureFlag('redeem_electrician', false);
    expect((await err(api.resolvePartnerQr('PANTAN:D:DL-2231', 'DEALER'))).meta).toEqual({ flag: 'redeem_electrician' });
    expect((await err(api.createRedemption({ partnerId: 'DL-2231', points: 100 }))).code).toBe('FEATURE_OFF');
    await demo.simulateReceiverAnswers('GIVE_CASH');
    expect((await api.confirmCashReceived(r.id)).state).toBe('COMPLETED');
    await demo.switchPersona('DEALER');
    expect((await api.resolvePartnerQr('PANTAN:S:DS-0417', 'DISTRIBUTOR')).name).toBe('PQR Distributors');
    await demo.setFeatureFlag('redeem_dealer', false);
    expect((await err(api.createRedemption({ partnerId: 'DS-0417', points: 100 }))).meta).toEqual({ flag: 'redeem_dealer' });
    expect((await api.listIncomingRedemptions()).inProgress.length).toBeGreaterThan(0);

    await demo.switchPersona('DISTRIBUTOR');
    await demo.setFeatureFlag('distributor_claims', false);
    expect((await err(api.createClaim({ points: 100 }))).code).toBe('FEATURE_OFF');
    expect((await api.listClaims()).length).toBeGreaterThan(0);
  });

  it('switches content and sign-up', async () => {
    await demo.setFeatureFlag('offers', false);
    for (const read of [() => api.getHomeBanners(), () => api.getOffers(), () => api.getOffer('double-points')]) {
      expect((await err(read())).meta).toEqual({ flag: 'offers' });
    }
    await demo.setFeatureFlag('catalogue', false);
    for (const read of [
      () => api.getCategories(), () => api.getProducts('switches'), () => api.getProduct('P-107'),
      () => api.getDocument('switches'), () => api.getBrochures(), () => api.getDownloads(),
    ]) {
      expect((await err(read())).meta).toEqual({ flag: 'catalogue' });
    }
    expect((await api.getFaqs()).length).toBeGreaterThan(0);

    await demo.setFeatureFlag('signup_electrician', false);
    expect((await err(signUp({ dealerId: 'DL-2231' }))).meta).toEqual({ flag: 'signup_electrician' });
    await demo.setFeatureFlag('signup_dealer', false);
    const t = await api.verifySignupOtp({ channel: 'email', mobile: '9123456780', email: 'shop@example.com' }, '123456');
    const dealerSignup = api.registerDealer({
      name: 'Asha Das', mobile: '9123456780', username: 'asha.shop', password: 'secret123', verificationToken: t.verificationToken,
      shopName: 'Asha Electric', address: 'Park St', pincode: '700016', city: 'Kolkata', state: 'West Bengal', distributorId: 'DS-0417',
    });
    expect((await err(dealerSignup)).meta).toEqual({ flag: 'signup_dealer' });
  });
});

// ================================================================ customisation (ADR-0012)

describe('picture banners, hidden groups and uploaded PDFs', () => {
  /** Edits the stored database, then starts the app again on it. */
  async function restartWith(edit: (db: MockDb) => void) {
    const db = JSON.parse(await demo.exportDb()) as MockDb;
    edit(db);
    await AsyncStorage.setItem(DB_KEY, JSON.stringify(db));
    ({ api, demo } = createMockApi());
  }

  it('mixes picture banners that are on and in date into the carousel, by order', async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const pic = { type: 'PICTURE' as const, imageUrl: 'https://example.com/banners/home/a.webp', label: 'Diwali offer' };
    await restartWith((db) => {
      db.pictureBanners = [
        { ...pic, id: 'BN-10001', order: 2, active: true, link: { screen: 'CategoryProducts', params: { category: 'switches' } } },
        { ...pic, id: 'BN-10002', order: 0, active: false },
        { ...pic, id: 'BN-10003', order: 0, active: true, endsAt: past },
        { ...pic, id: 'BN-10004', order: 0, active: true, startsAt: future },
        { ...pic, id: 'BN-10005', order: 9, active: true, startsAt: past, endsAt: future },
      ];
    });
    const list = await api.getHomeBanners();
    expect(list.map((b) => b.id)).toEqual(['banner-double-points', 'BN-10001', 'banner-festive', 'banner-new-range', 'BN-10005']);
    expect(list[1]).toEqual({ ...pic, id: 'BN-10001', order: 2, link: { screen: 'CategoryProducts', params: { category: 'switches' } } });
    expect(list[4]).toEqual({ ...pic, id: 'BN-10005', order: 9 }); // no link: opens nothing
    expect(list.filter(isPictureBanner).map((b) => b.id)).toEqual(['BN-10001', 'BN-10005']);
    // The Offers hero only ever uses designed banners.
    expect((await api.getOffers()).hero).toMatchObject({ id: 'banner-double-points', total: 3 });
  });

  it('shows each role only the banners meant for it (ADR-0020)', async () => {
    const pic = { type: 'PICTURE' as const, imageUrl: 'https://example.com/banners/home/a.webp', label: 'L', active: true };
    await restartWith((db) => {
      db.banners = db.banners.filter((b) => b.id === 'banner-festive').map((b) => ({ ...b, roles: ['DEALER'] }));
      db.pictureBanners = [
        { ...pic, id: 'BN-10001', order: 1 }, // saved before ADR-0020: everyone
        { ...pic, id: 'BN-10002', order: 2, roles: ['ELECTRICIAN', 'DEALER', 'DISTRIBUTOR'] },
        { ...pic, id: 'BN-10003', order: 3, roles: ['ELECTRICIAN'] },
        { ...pic, id: 'BN-10004', order: 4, roles: ['DEALER', 'DISTRIBUTOR'] },
      ];
    });
    const ids = async () => (await api.getHomeBanners()).map((b) => b.id);
    // Not signed in: only the banners for everyone.
    expect(await ids()).toEqual(['BN-10001', 'BN-10002']);
    await loginNabil();
    expect(await ids()).toEqual(['BN-10001', 'BN-10002', 'BN-10003']);
    expect((await api.getHomeBanners())[2]).not.toHaveProperty('roles');
    await api.logout();
    await api.login({ role: 'DEALER', identifier: 'ABC.Electricals@example.com', password: 'x' });
    expect(await ids()).toEqual(['BN-10001', 'BN-10002', 'banner-festive', 'BN-10004']);
    // The Offers hero is the same for everyone.
    expect((await api.getOffers()).hero).toMatchObject({ id: 'banner-festive' });
  });

  it('hides a hidden group and its products, but a scan still finds the product', async () => {
    await restartWith((db) => {
      db.categories.switches.visible = false;
      db.categories.sockets.visible = true;
    });
    const groups = await api.getCategories();
    expect(groups.map((c) => c.id)).not.toContain('switches');
    expect(groups[0]).toMatchObject({ id: 'sockets' });
    expect(groups[0]).not.toHaveProperty('visible');
    expect(await api.getProducts('switches')).toEqual([]);
    expect((await api.getProducts('sockets')).length).toBeGreaterThan(0);
    expect((await api.getProduct('P-107')).id).toBe('P-107');
  });

  it('has no uploaded PDFs in the demo: fileUrl is left out', async () => {
    expect((await api.getCategories()).some((c) => 'fileUrl' in c)).toBe(false);
    expect('fileUrl' in (await api.getDocument('switches'))).toBe(false);
    expect((await api.getBrochures()).some((b) => 'fileUrl' in b || 'updatedAt' in b)).toBe(false);
  });
});

it('keeps the guest seed in step: Bikash waits for ABC, Kumar scanned one box', async () => {
  const db = JSON.parse(await demo.exportDb()) as MockDb;
  expect(db.users.u_bikash).toMatchObject({ role: 'ELECTRICIAN', status: 'PENDING_APPROVAL', username: 'bikash' });
  expect(db.electricianRequests[SEEDED_REQUEST_ID]).toMatchObject({ status: 'PENDING', electricianUid: 'u_bikash', dealerUid: 'u_abc' });
  expect(db.qrCodes[DEMO_CODES.boxAlreadyUsed]).toMatchObject({ kind: 'BOX', status: 'USED', usedBy: 'u_kumar', skuId: DEMO_STAND_INS.mcb32.id });
  expect(db.ledger[`led_box_${DEMO_CODES.boxAlreadyUsed}`]).toMatchObject({ uid: 'u_kumar', title: 'Box scan', points: 20 });
});
