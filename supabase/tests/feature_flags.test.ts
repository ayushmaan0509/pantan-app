/**
 * Feature flags (ADR-0012 §4, ADR-0013 §4): switches the admin flips, enforced by public.api with
 * FEATURE_OFF. Flags only stop new starts; anything already in progress always finishes.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check } from './shape.ts';

const FLAGS = [
  'signup_electrician', 'signup_dealer', 'signup_distributor', 'scanning', 'redeem_electrician', 'redeem_dealer',
  'distributor_claims', 'offers', 'catalogue', 'dealer_box_scanning', 'electrician_dealer_approval',
  'dealer_distributor_approval', // ADR-0014
  'gifts', // ADR-0022
];
const FlagRow = { key: 'string', enabled: 'boolean', label: 'string', description: 'string', updatedAt: 'iso', updatedBy: 'string|null' };
const FEATURE_OFF = (flag: string) => ({ code: 'FEATURE_OFF', message: 'This is paused for now. Please try again later.', meta: { flag } });

describe('feature flags (ADR-0012)', () => {
  let db: TestDb;
  let admin: Caller;
  let dist: string;
  let dealer: string;
  let el: string;
  let n = 0;

  const setFlag = (key: string, enabled: boolean) => db.ok(admin, 'admin_set_flag', { key, enabled });
  const verified = async () => ({ uid: await db.authUser(`signup${++n}@example.com`) });
  const form = () => ({ name: 'New Person', mobile: `96000000${String(++n).padStart(2, '0')}`, username: `new.${n}`, city: 'Kolkata', state: 'West Bengal', pincode: '700001' });

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    await db.setClock('2026-12-01T06:00:00Z');
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', business: 'PQR Distributors' });
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', business: 'ABC Electricals', linkedTo: dist });
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil' });
    await db.grant(el, 1000);
    await db.grant(dealer, 1000);
    await db.grant(dist, 1000);
    await db.ok(admin, 'admin_set_group_points', { categoryId: 'switches', dealerPoints: 5 });
    await db.exec(`insert into app.offers (id, type, title, detail) values ('o1', 'ANNOUNCEMENT', 'News', '{"eyebrow":"E","title":"T","subtitle":"S","coinBig":"1","coinSmall":"x","rows":[],"steps":[]}')`);
    await db.exec(`insert into app.content (kind, id, data) values ('document', 'catalogue', '{"id":"catalogue","title":"Product Catalogue"}')`);
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
  });
  after(() => db.close());

  test('every flag starts on, except dealer approval; get_app_config reads them before sign-in, within limits', async () => {
    const c = await db.ok({}, 'get_app_config');
    assert.deepEqual(Object.keys(c), ['flags', 'milestones']); // milestones: ADR-0015
    assert.deepEqual(Object.keys(c.flags).sort(), [...FLAGS].sort());
    // Dealer approval starts off, so the app already on people's phones (no dealer step) can still
    // sign electricians up after these migrations reach the live database.
    for (const f of FLAGS) assert.equal(c.flags[f], f !== 'electrician_dealer_approval', f);
    assert.deepEqual(await db.ok({ uid: el }, 'get_app_config'), c);
    const row = await db.one(`select access, per_min, per_day from app.api_ops where op = 'get_app_config'`);
    assert.deepEqual(row, { access: 'anon', per_min: 30, per_day: 500 });
    for (let i = 0; i < 30; i++) await db.ok({ ip: '198.51.100.40' }, 'get_app_config');
    assert.equal((await db.api({ ip: '198.51.100.40' }, 'get_app_config')).error?.code, 'RATE_LIMITED');
  });

  test('as first deployed, the released app’s sign-up (no dealer) still makes an active electrician', async () => {
    const who = await verified();
    const s = await db.ok(who, 'register_electrician', form());
    assert.equal(s.status, 'ACTIVE');
    await db.ok(who, 'get_wallet');
    assert.equal(await db.ok(who, 'get_my_dealer_request'), null);
  });

  test('every flag an operation names exists', async () => {
    const named = await db.sql(`select distinct f.value as flag from app.api_ops o, jsonb_each_text(o.flags) f order by 1`);
    for (const { flag } of named) assert.ok(FLAGS.includes(flag), flag);
    assert.deepEqual((await db.sql(`select key from app.feature_flags`)).map((r) => r.key).sort(), [...FLAGS].sort());
  });

  test('the admin lists and flips them; every flip is logged; others are refused', async () => {
    const list = await db.ok(admin, 'admin_list_flags');
    for (const f of list) check(f, FlagRow);
    assert.deepEqual(list.map((f: any) => f.key), FLAGS);
    assert.equal(list[0].updatedBy, null);
    const off = await setFlag('offers', false);
    check(off, FlagRow);
    assert.deepEqual([off.enabled, off.updatedBy], [false, 'ops@pantan.example']);
    assert.equal((await db.ok({}, 'get_app_config')).flags.offers, false);
    await setFlag('offers', true);
    assert.equal((await db.api(admin, 'admin_set_flag', { key: 'nope', enabled: false })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api(admin, 'admin_set_flag', { key: 'offers', enabled: 'no' })).error?.meta.field, 'enabled');
    const log = await db.sql(`select args, outcome from app.admin_audit where op = 'admin_set_flag' order by id`);
    assert.deepEqual(log.map((r) => r.outcome), ['ok', 'ok', 'NOT_FOUND', 'VALIDATION']);
    for (const caller of [{}, { uid: el }, { uid: dist }] as Caller[]) {
      for (const op of ['admin_list_flags', 'admin_set_flag']) {
        assert.equal((await db.api(caller, op, { key: 'offers', enabled: false })).error?.code, 'UNAUTHENTICATED');
      }
    }
    assert.equal((await db.ok({}, 'get_app_config')).flags.offers, true);
  });

  test('a flag that is off refuses its operations with FEATURE_OFF', async () => {
    const [code] = await db.codes('P-101', 1);
    const box = (await db.batch('P-101', 1)).boxCodes[0];
    const cases: [string, Caller | (() => Promise<Caller>), string, object][] = [
      ['signup_electrician', verified, 'register_electrician', { ...form(), dealerId: 'DL-2231' }],
      ['signup_dealer', verified, 'register_dealer', { ...form(), shopName: 'S', address: 'A', distributorId: 'DS-0417' }],
      ['signup_distributor', verified, 'register_distributor', { ...form(), companyName: 'C', gstin: '19AAFCD0417K1Z3', address: 'A', serviceAreas: ['X'] }],
      ['scanning', { uid: el }, 'verify_product_code', { code }],
      ['scanning', { uid: el }, 'claim_product_points', { qrId: code }],
      ['dealer_box_scanning', { uid: dealer }, 'verify_box_code', { code: box }],
      ['dealer_box_scanning', { uid: dealer }, 'claim_box_points', { qrId: box }],
      // With the flag on these fail later (INSUFFICIENT), so nothing is left on hold.
      ['redeem_electrician', { uid: el }, 'create_redemption', { partnerId: 'DL-2231', points: 999999 }],
      ['redeem_electrician', { uid: el }, 'resolve_partner_qr', { payload: 'PANTAN:D:DL-2231', expect: 'DEALER' }],
      ['redeem_dealer', { uid: dealer }, 'create_redemption', { partnerId: 'DS-0417', points: 999999 }],
      ['redeem_dealer', { uid: dealer }, 'resolve_partner_qr', { payload: 'PANTAN:S:DS-0417', expect: 'DISTRIBUTOR' }],
      ['distributor_claims', { uid: dist }, 'create_claim', { points: 10 }],
      ['offers', {}, 'get_home_banners', {}],
      ['offers', { uid: el }, 'get_offers', {}],
      ['offers', {}, 'get_offer', { id: 'o1' }],
      ['catalogue', {}, 'get_categories', {}],
      ['catalogue', {}, 'get_products', { category: 'switches' }],
      ['catalogue', {}, 'get_product', { id: 'P-101' }],
      ['catalogue', {}, 'get_document', { id: 'catalogue' }],
      ['catalogue', {}, 'get_brochures', {}],
      ['catalogue', {}, 'get_downloads', {}],
    ];
    for (const [flag, who, op, args] of cases) {
      const caller = typeof who === 'function' ? await who() : who;
      await setFlag(flag, false);
      assert.deepEqual((await db.api(caller, op, args)).error, FEATURE_OFF(flag), `${flag}: ${op}`);
      await setFlag(flag, true);
      assert.notEqual((await db.api(caller, op, args)).error?.code, 'FEATURE_OFF', `${flag} on: ${op}`);
      await db.sql(`delete from app.rate_limits`);
    }
  });

  test('redemption flags are per role: one leg can pause while the other runs', async () => {
    await setFlag('redeem_electrician', false);
    try {
      const st = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: 'DS-0417', points: 10 });
      await db.ok({ uid: dist }, 'answer_redemption', { id: st.id, answer: 'GIVE_CASH' });
      await db.ok({ uid: dealer }, 'confirm_cash_received', { id: st.id });
      assert.equal((await db.api({ uid: el }, 'create_redemption', { partnerId: 'DL-2231', points: 100 })).error?.code, 'FEATURE_OFF');
    } finally {
      await setFlag('redeem_electrician', true);
    }
  });

  test('things already in progress always finish', async () => {
    // Started while everything was on.
    const toConfirm = await db.ok({ uid: el }, 'create_redemption', { partnerId: 'DL-2231', points: 100 });
    const st = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: 'DS-0417', points: 10 });
    const claim = await db.ok({ uid: dist }, 'create_claim', { points: 10, invoice: { name: 'i.pdf', mimeType: 'application/pdf', path: `invoices/${dist}/i.pdf` } });
    for (const f of ['redeem_electrician', 'redeem_dealer', 'distributor_claims', 'scanning']) await setFlag(f, false);
    try {
      // The receiver's answer and the redeemer's confirmation aren't gated (ADR-0014).
      await db.ok({ uid: dealer }, 'answer_redemption', { id: toConfirm.id, answer: 'GIVE_CASH' });
      assert.equal((await db.ok({ uid: el }, 'confirm_cash_received', { id: toConfirm.id })).state, 'COMPLETED');
      await db.ok({ uid: dist }, 'answer_redemption', { id: st.id, answer: 'GIVE_CASH' });
      assert.equal((await db.ok({ uid: dealer }, 'report_cash_not_received', { id: st.id })).state, 'DISPUTED');
      assert.equal((await db.ok(admin, 'admin_resolve_dispute', { id: st.id, to: 'REDEEMER', note: 'ok' })).state, 'RESOLVED_REDEEMER');
      assert.equal((await db.ok(admin, 'admin_pay_claim', { id: claim.id, notes: 'Paid by NEFT' })).status, 'PAID');
      // And the timers run: a given-cash one auto-completes, an unanswered one expires.
      await setFlag('redeem_electrician', true);
      const held = await db.ok({ uid: el }, 'create_redemption', { partnerId: 'DL-2231', points: 100 });
      await db.ok({ uid: dealer }, 'answer_redemption', { id: held.id, answer: 'GIVE_CASH' });
      await setFlag('redeem_dealer', true);
      const unanswered = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: 'DS-0417', points: 10 });
      await setFlag('redeem_electrician', false);
      await setFlag('redeem_dealer', false);
      await db.advanceHours(3);
      assert.equal((await db.ok({ uid: el }, 'get_redemption', { id: held.id })).state, 'COMPLETED');
      assert.deepEqual(
        ((r) => [r.state, r.returnReason])(await db.ok({ uid: dealer }, 'get_redemption', { id: unanswered.id })),
        ['RETURNED', 'EXPIRED'],
      );
      // Reading wallets, history and lists isn't gated.
      await db.ok({ uid: el }, 'get_wallet');
      await db.ok({ uid: dist }, 'list_claims');
      await db.ok({ uid: dealer }, 'list_incoming_redemptions');
    } finally {
      for (const f of ['redeem_electrician', 'redeem_dealer', 'distributor_claims', 'scanning']) await setFlag(f, true);
    }
    assert.deepEqual(await db.ledgerMismatches(), []);
  });
});
