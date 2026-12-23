jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, isPictureBanner, type Banner, type PantanApi } from '../../types';
import type { DemoControls } from '../../demo';
import { DB_KEY } from '../db';
import { createMockApi } from '../MockApi';
import { DEMO_CODES, demoCode } from '../seed/catalog';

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

describe('auth', () => {
  it('logs in by username or email with the right role', async () => {
    expect(await api.getSession()).toBeNull();
    expect((await loginNabil()).publicId).toBe('PAN-10245');
    await api.logout();
    const s = await api.login({ role: 'DEALER', identifier: 'ABC.Electricals@example.com', password: 'x' });
    expect(s.displayName).toBe('ABC Electricals');
    expect((await err(api.login({ role: 'DEALER', identifier: 'nabil', password: 'x' }))).meta).toEqual({ actualRole: 'ELECTRICIAN' });
    expect((await err(api.login({ role: 'DEALER', identifier: 'nobody', password: 'x' }))).code).toBe('INVALID_CREDENTIALS');
    expect((await err(api.login({ role: 'DEALER', identifier: 'nabil', password: '' }))).code).toBe('INVALID_CREDENTIALS');
    const pending = await err(api.login({ role: 'DISTRIBUTOR', identifier: 'new.distributor', password: 'x' }));
    expect(pending).toMatchObject({ code: 'PENDING_APPROVAL', meta: { applicationId: 'AP-30944' } });
  });

  it('signs up an electrician, and a distributor through approval', async () => {
    // As before ADR-0013: with dealer approval switched off, a new electrician is active at once
    // (the approval flow is tested under 'dealer approval and guest mode').
    await demo.setFeatureFlag('electrician_dealer_approval', false);
    expect((await err(api.verifySignupOtp({ channel: 'email', mobile: '9123456789', email: 'new@example.com' }, '000000'))).code).toBe('WRONG_CODE');
    const { verificationToken } = await api.verifySignupOtp({ channel: 'email', mobile: '9123456789', email: 'new@example.com' }, '123456');
    const s = await api.registerElectrician({
      name: 'Ravi Roy', mobile: '9123456789', username: 'ravi', password: 'secret123', verificationToken,
      pincode: '700001', city: 'Kolkata', state: 'West Bengal', language: 'en',
    });
    expect(s.publicId).toMatch(/^PAN-1\d{4}$/);
    expect((await api.getWallet()).available).toBe(0);
    await api.logout();
    expect((await err(api.login({ role: 'ELECTRICIAN', identifier: 'ravi', password: 'wrong' }))).code).toBe('INVALID_CREDENTIALS');

    expect((await err(api.lookupDistributor('DS-9999'))).code).toBe('NOT_FOUND');
    expect((await err(api.lookupDistributor('AP-30944'))).code).toBe('NOT_ACTIVE');
    expect((await api.lookupDistributor('ds0417')).name).toBe('PQR Distributors');

    const t2 = await api.verifySignupOtp({ channel: 'email', mobile: '9123456780', email: 'new2@example.com' }, '654321');
    const { applicationId } = await api.registerDistributor({
      name: 'Mina Das', mobile: '9123456780', username: 'mina.dist', password: 'secret123', verificationToken: t2.verificationToken,
      companyName: 'Mina Traders', gstin: '19AAKFS3094E1Z8', address: 'Park St', pincode: '700016', city: 'Kolkata', state: 'West Bengal', serviceAreas: ['Kolkata'],
    });
    expect(await api.getSession()).toBeNull();
    expect((await api.getApplicationStatus(applicationId)).status).toBe('PENDING');
    expect((await api.getApplicationStatus(applicationId)).ownerName).toBe('Mina Das');
    await demo.approveDistributorApplication();
    const st = await api.getApplicationStatus(applicationId);
    expect(st).toMatchObject({ status: 'APPROVED', companyName: 'Mina Traders' });
    expect(st.distributorId).toMatch(/^DS-\d{4}$/);
    const sess = await api.activateApprovedDistributor(applicationId);
    expect(sess).toMatchObject({ role: 'DISTRIBUTOR', publicId: st.distributorId });
    expect((await api.getNotifications())[0].title).toBe("You're approved");
  });
});

describe('§15 acceptance flows', () => {
  it('#2 scan the first demo code → points added (Double Points Week 2× is live)', async () => {
    await loginNabil();
    expect((await api.getWallet()).available).toBe(420);
    const preview = await api.verifyProductCode(DEMO_CODES.firstScan);
    expect(preview).toMatchObject({ code: DEMO_CODES.firstScan, basePoints: 100, points: 200 });
    expect(preview.multiplier).toMatchObject({ factor: 2, label: 'Double Points Week' });
    const res = await api.claimProductPoints(preview.qrId);
    expect(res.credited).toBe(200);
    expect(res.wallet).toMatchObject({ available: 620, todayEarned: 200 });
    expect(res.ledgerItem).toMatchObject({ title: 'Product Reward', subtitle: '16A 1-Way Switch · 2× Double Points Week' });
    const [n] = await api.getNotifications();
    expect(n).toMatchObject({ title: 'Points Added', read: false, body: '200 points have been added to your account for 16A 1-Way Switch.' });
    // Festive campaign moved 4 → 5.
    const feed = await api.getOffers();
    expect(feed.offers.find((o) => o.id === 'festive')?.progress?.label).toBe('5/10 scans');
  });

  it('#3 the earlier MCB code → already used, with the date', async () => {
    await loginNabil();
    const e = await err(api.verifyProductCode(`PANTAN:P:${DEMO_CODES.alreadyUsed}`));
    expect(e.code).toBe('ALREADY_USED');
    expect(e.meta).toMatchObject({ byYou: true, productName: 'SP 32A Mini Modular' });
    expect(typeof e.meta?.usedAt).toBe('string');
    expect((await err(api.verifyProductCode(DEMO_CODES.notEligible))).code).toBe('NOT_ELIGIBLE');
  });

  it('#4 redeem 500 at ABC → shop gives cash → I received the cash', async () => {
    await loginNabil();
    await api.claimProductPoints((await api.verifyProductCode(DEMO_CODES.firstScan)).qrId); // flow #2 first
    const before = (await api.getWallet()).available;
    expect(before).toBe(620);
    const dealer = await api.resolvePartnerQr('PANTAN:D:DL-2231', 'DEALER');
    expect(dealer).toMatchObject({ name: 'ABC Electricals', location: 'Burrabazar, Kolkata', takingRedemptions: true });
    const r = await api.createRedemption({ partnerId: dealer.uid, points: 500 });
    expect(r).toMatchObject({ state: 'HELD', points: 500, kind: 'E2D' });
    expect(r.answerBy).toBeDefined();
    expect(r.id).toMatch(/^RD-\d{5}$/);
    expect(await api.getWallet()).toMatchObject({ available: before - 500, onHold: 500 });
    expect((await api.getActiveRedemption())?.id).toBe(r.id);
    // The slide only works once the shop has given the cash.
    expect((await err(api.confirmCashReceived(r.id))).meta).toMatchObject({ reason: 'WAITING_FOR_RECEIVER' });
    await demo.simulateReceiverAnswers('GIVE_CASH');
    const given = await api.getRedemption(r.id);
    expect(given.state).toBe('CASH_GIVEN');
    expect(given.autoCompleteAt).toBeDefined();
    expect((await api.getNotifications())[0]).toMatchObject({ title: 'Cash Given' });
    // Cancel is closed once the cash is given.
    expect((await err(api.cancelRedemption(r.id))).meta).toMatchObject({ reason: 'CASH_GIVEN' });
    const done = await api.confirmCashReceived(r.id);
    expect(done).toMatchObject({ state: 'COMPLETED', completedBy: 'REDEEMER' });
    expect((await api.confirmCashReceived(r.id)).state).toBe('COMPLETED'); // repeat is harmless
    expect(await api.getWallet()).toMatchObject({ available: before - 500, onHold: 0 });
    expect((await api.getNotifications())[0]).toMatchObject({ title: 'Reward Redeemed', deepLink: { screen: 'RedeemDone', params: { id: r.id } } });
    // Validation (#8) and paused dealer (#7)
    expect((await err(api.createRedemption({ partnerId: dealer.uid, points: 50 }))).meta).toEqual({ min: 100 });
    expect((await err(api.createRedemption({ partnerId: dealer.uid, points: 99999 }))).code).toBe('INSUFFICIENT');
    const paused = await err(api.resolvePartnerQr('PANTAN:D:DL-2187', 'DEALER'));
    expect(paused.code).toBe('PAUSED');
    expect(paused.meta?.partner).toMatchObject({ name: 'Sen Lighting' });
    expect((await err(api.resolvePartnerQr('PANTAN:S:DS-0417', 'DEALER'))).code).toBe('INVALID');
  });

  it('#5 cash given → "I didn’t get the cash" → under review → Pantan decides', async () => {
    await loginNabil();
    const r = await api.createRedemption({ partnerId: 'DL-2231', points: 200 });
    await demo.simulateReceiverAnswers('GIVE_CASH');
    const d = await api.reportCashNotReceived(r.id);
    expect(d).toMatchObject({ state: 'DISPUTED', disputedBy: 'REDEEMER' });
    expect((await api.reportCashNotReceived(r.id)).state).toBe('DISPUTED'); // repeat is harmless
    expect(await api.getWallet()).toMatchObject({ available: 220, onHold: 0, frozen: 200 });
    expect((await api.getActiveRedemption())?.state).toBe('DISPUTED');
    await demo.switchPersona('DEALER');
    expect((await api.getNotifications())[0]).toMatchObject({ title: 'Cash Not Received' });
    await demo.switchPersona('ELECTRICIAN');
    await demo.resolveDispute('REDEEMER');
    expect(await api.getWallet()).toMatchObject({ available: 420, frozen: 0 });
  });

  it('#6 cancel while waiting → points back at once; decline and expiry too', async () => {
    await loginNabil();
    const a = await api.createRedemption({ partnerId: 'DL-2231', points: 300 });
    const c = await api.cancelRedemption(a.id);
    expect(c).toMatchObject({ state: 'RETURNED', returnReason: 'CANCELLED' });
    expect((await api.cancelRedemption(a.id)).state).toBe('RETURNED'); // repeat is harmless
    expect(await api.getWallet()).toMatchObject({ available: 420, onHold: 0 });
    expect((await api.getLedger({ filter: 'REDEEMED' })).items[0]).toMatchObject({ struck: true, status: 'cancelled' });

    const b = await api.createRedemption({ partnerId: 'DL-2231', points: 100 });
    await demo.simulateReceiverAnswers('DECLINE');
    expect(await api.getRedemption(b.id)).toMatchObject({ state: 'RETURNED', returnReason: 'DECLINED' });
    expect((await api.getNotifications())[0].title).toBe('Request Declined');

    const e = await api.createRedemption({ partnerId: 'DL-2231', points: 100 });
    await demo.advanceClock(1);
    expect(await api.getRedemption(e.id)).toMatchObject({ state: 'RETURNED', returnReason: 'EXPIRED' });
    expect((await api.getWallet()).available).toBe(420);
  });

  it('auto-completes CASH_GIVEN 2 hours after the shop gives the cash', async () => {
    await loginNabil();
    const r = await api.createRedemption({ partnerId: 'DL-2231', points: 100 });
    await demo.simulateReceiverAnswers('GIVE_CASH');
    await demo.advanceClock(1);
    expect((await api.getRedemption(r.id)).state).toBe('CASH_GIVEN');
    await demo.advanceClock(2);
    expect(await api.getRedemption(r.id)).toMatchObject({ state: 'COMPLETED', completedBy: 'AUTO' });
  });

  it('#13/#14 dealer sees the electrician request immediately; confirm credits the dealer', async () => {
    await api.login({ role: 'DEALER', identifier: 'abc.electricals', password: 'x' });
    expect(await api.getWallet()).toMatchObject({ available: 2000, todayEarned: 1500 });
    let incoming = await api.listIncomingRedemptions();
    expect(incoming.inProgress.map((r) => r.redeemer.name)).toEqual(['Mithun Kar']);
    expect(incoming.today.map((r) => r.redeemer.name)).toEqual(['Sourav Paul', 'Arup Sen', 'Imran Ali']);
    expect(incoming.earlier.some((r) => r.redeemer.name === 'Rahul Das')).toBe(true);
    const qr0 = await api.getMyQr();
    expect(qr0).toMatchObject({ payload: 'PANTAN:D:DL-2231', todayCount: 3, todayAmount: 2000 });

    await demo.switchPersona('ELECTRICIAN');
    await api.claimProductPoints((await api.verifyProductCode(DEMO_CODES.firstScan)).qrId); // 420 → 620
    const r = await api.createRedemption({ partnerId: 'DL-2231', points: 500 });
    await demo.switchPersona('DEALER');
    incoming = await api.listIncomingRedemptions();
    expect(incoming.inProgress[0]).toMatchObject({ id: r.id, redeemer: { name: 'Nabil', publicId: 'PAN-10245', mobile: '9876543210' } });
    expect((await api.getMyQr()).inProgress?.id).toBe(r.id);
    expect((await api.getNotifications())[0]).toMatchObject({
      title: 'Cash Request',
      body: 'Nabil wants ₹500 cash for 500 points. Give the cash or decline within 15 minutes.',
      deepLink: { screen: 'DealerRequestDetail', params: { id: r.id } },
    });
    // The receiver can't confirm, only answer.
    expect((await err(api.confirmCashReceived(r.id))).code).toBe('INVALID_STATE');
    expect((await api.answerRedemption(r.id, 'GIVE_CASH')).state).toBe('CASH_GIVEN');
    expect((await api.answerRedemption(r.id, 'GIVE_CASH')).state).toBe('CASH_GIVEN'); // same answer again
    expect((await err(api.answerRedemption(r.id, 'DECLINE'))).code).toBe('INVALID_STATE');

    await demo.switchPersona('ELECTRICIAN');
    await api.confirmCashReceived(r.id);
    await demo.switchPersona('DEALER');
    expect((await api.getWallet()).available).toBe(2500);
    expect((await api.getNotifications())[0].title).toBe('Points Received');
    expect((await api.getLedger({ filter: 'EARNED' })).items[0]).toMatchObject({ title: 'From Nabil', subtitle: 'Gave ₹500 cash' });
  });

  it('#16 a cancelled request can no longer be reported; an expired one can’t be answered', async () => {
    await demo.switchPersona('DEALER');
    expect((await err(api.reportCashGiven('RD-20918'))).code).toBe('WINDOW_CLOSED');
    expect((await err(api.answerRedemption('RD-20918', 'GIVE_CASH'))).meta).toMatchObject({ reason: 'CANCELLED' });
    await demo.advanceClock(1); // Mithun's RD-20930 runs out of time
    expect((await err(api.answerRedemption('RD-20930', 'GIVE_CASH'))).meta).toMatchObject({ reason: 'EXPIRED' });
  });

  it('#15 paused dealer turns the electrician away', async () => {
    await demo.switchPersona('DEALER');
    await api.setTakingRedemptions(false);
    expect((await api.getMyQr()).takingRedemptions).toBe(false);
    await demo.switchPersona('ELECTRICIAN');
    expect((await err(api.resolvePartnerQr('PANTAN:D:DL-2231', 'DEALER'))).code).toBe('PAUSED');
    expect((await err(api.createRedemption({ partnerId: 'DL-2231', points: 100 }))).code).toBe('PAUSED');
    expect((await api.getWallet()).available).toBe(420);
  });

  it('#17 dealer redeems all 2,000 with PQR; DS-0999 is not linked', async () => {
    await demo.switchPersona('DEALER');
    const pqr = await api.resolvePartnerQr('PANTAN:S:DS-0417', 'DISTRIBUTOR');
    expect(pqr).toMatchObject({ name: 'PQR Distributors', publicId: 'DS-0417', location: 'Kolkata' });
    const r = await api.createRedemption({ partnerId: pqr.uid, points: 2000 });
    expect(r.id).toMatch(/^ST-\d{4}$/);
    await demo.simulateReceiverAnswers('GIVE_CASH');
    await api.confirmCashReceived(r.id);
    expect((await api.getWallet()).available).toBe(0);
    expect((await api.getLedger({ filter: 'REDEEMED' })).items[0]).toMatchObject({
      title: 'Redeemed with PQR Distributors',
      subtitle: `Got ₹2,000 cash · ${r.id}`,
    });
    const nl = await err(api.resolvePartnerQr('PANTAN:S:DS-0999', 'DISTRIBUTOR'));
    expect(nl.code).toBe('NOT_LINKED');
    expect(nl.meta?.linked).toMatchObject({ name: 'PQR Distributors', publicId: 'DS-0417' });
    await demo.switchPersona('DISTRIBUTOR');
    expect((await api.getWallet()).available).toBe(10500);
  });

  it('#18/#20 distributor home, claim → admin pays', async () => {
    await api.login({ role: 'DISTRIBUTOR', identifier: 'pqr.distributors', password: 'x' });
    expect(await api.getWallet()).toMatchObject({ available: 8500, todayEarned: 2000 });
    expect((await api.getDistributorCard())).toMatchObject({ distributorId: 'DS-0417', ownerName: 'Sanjay Bose', qrPayload: 'PANTAN:S:DS-0417' });
    expect((await api.listIncomingRedemptions()).inProgress).toHaveLength(1);
    const c = await api.createClaim({ points: 8500, invoice: { uri: 'file://inv.pdf', name: 'inv.pdf', mimeType: 'application/pdf' } });
    expect(c).toMatchObject({ status: 'SUBMITTED', points: 8500, amount: 8500 });
    expect(c.id).toMatch(/^CL-\d{4}$/);
    expect(await api.getWallet()).toMatchObject({ available: 0, inClaims: 8500 });
    expect((await api.getLedger({ filter: 'ALL' })).items[0]).toMatchObject({ title: 'Claim to Pantan', status: 'pending' });
    expect((await api.getNotifications())[0].title).toBe('Claim Under Review');
    await demo.payLatestClaim();
    expect((await api.getClaim(c.id)).status).toBe('PAID');
    expect(await api.getWallet()).toMatchObject({ available: 0, inClaims: 0 });
    expect((await api.getNotifications())[0].title).toBe('Claim Paid');
  });
});

describe('content, demo helpers and persistence', () => {
  it('serves banners, offers, documents and content', async () => {
    const all = await api.getHomeBanners();
    expect(all.some(isPictureBanner)).toBe(false); // the seed has no picture banners
    const banners = all as Banner[];
    expect(banners.map((b) => b.title)).toEqual(['Double Points Week', '+50 Bonus Points', 'Modular Switches 2026']);
    const hours = (new Date(banners[0].endsAt!).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(6 * 24 + 14);
    expect(hours).toBeLessThan(6 * 24 + 15);
    expect(banners[1].rightPillText).toBe('Till 31 Oct');
    expect(banners[2].cta.link).toEqual({ screen: 'PdfViewer', params: { id: 'switches' } });
    expect((await api.getOffer('double-points')).validText).toMatch(/^Valid /);
    expect((await api.getDocument('catalogue')).rows).toHaveLength(10);
    // Pantan's 10 product groups, in catalogue order (ADR-0010).
    expect((await api.getCategories()).map((c) => c.id)).toEqual([
      'switches', 'sockets', 'support-modules', 'dimmers-regulators', 'plates',
      'non-modular', 'silver-series', 'boxes', 'mcbs', 'accessories',
    ]);
    expect(await api.getFaqs()).toHaveLength(9);
    const terms = await api.getContent('terms');
    expect(terms.isSample).toBe(true);
    expect(terms.sections.map((s) => s.heading)).toContain('Cancelling a redemption');
    expect((await api.getProducts('switches')).map((p) => p.fullName)[0]).toBe('Pantan Regular Series 1-Module Switch (White)');
    expect((await api.getBrochures())).toHaveLength(3); // wires and fans aren't in Pantan's range (ADR-0010)
    expect((await api.getDownloads()).map((d) => d.assetKey)).toEqual(['scheme-guide', 'double-points-leaflet', 'catalogue', 'switches', 'safe-wiring-checklist']);
  });

  it('honours scanner overrides and fails one request on demand', async () => {
    expect(await demo.nextSimulatedScan('PRODUCT')).toBe(`PANTAN:P:${DEMO_CODES.firstScan}`);
    demo.setNextScan('alreadyUsed');
    expect(await demo.nextSimulatedScan('PRODUCT')).toBe(`PANTAN:P:${DEMO_CODES.alreadyUsed}`);
    expect(demo.getNextScan()).toBeNull();
    demo.setNextScan('pausedDealer');
    expect(await demo.nextSimulatedScan('DEALER')).toBe('PANTAN:D:DL-2187');
    demo.setNextScan('wrongDistributor');
    expect(await demo.nextSimulatedScan('DISTRIBUTOR')).toBe('PANTAN:S:DS-0999');
    expect((await demo.demoQrCodes()).map((q) => q.payload)).toEqual([
      `PANTAN:P:${DEMO_CODES.firstScan}`, `PANTAN:P:${DEMO_CODES.alreadyUsed}`, 'PANTAN:D:DL-2231', 'PANTAN:D:DL-2187', 'PANTAN:S:DS-0417',
      `PANTAN:P:${DEMO_CODES.firstBox}`, // ADR-0013: the dealer's box code
    ]);
    demo.failNextRequest();
    expect((await err(api.getHomeBanners())).code).toBe('NETWORK');
    expect(await api.getHomeBanners()).toHaveLength(3);
  });

  it('persists to AsyncStorage and survives a restart', async () => {
    await loginNabil();
    const p = await api.verifyProductCode(demoCode('P-941', 1103));
    await api.claimProductPoints(p.qrId);
    expect(await AsyncStorage.getItem(DB_KEY)).toContain(demoCode('P-941', 1103));
    const again = createMockApi();
    expect((await again.api.getSession())?.publicId).toBe('PAN-10245');
    expect((await again.api.getWallet()).available).toBe(460);
    await again.demo.resetAll();
    expect((await again.api.getWallet()).available).toBe(420);
  });
});
