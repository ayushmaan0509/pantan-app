/**
 * Box codes (ADR-0013 §1): two codes per box, a box code only dealers scan and a product code only
 * electricians scan, each earning its own points at once. The QR module decides the kind (ADR-0006).
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check } from './shape.ts';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE = /^PAN-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
const BOX = 2 ** 24;

const chars = (code: string) => code.slice(4).replaceAll('-', '');
const num = (s: string) => [...s].reduce((v, c) => v * 32 + ALPHABET.indexOf(c), 0);
const enc = (v: number, len: number) => {
  let s = '';
  for (let i = 0; i < len; i++) {
    s = ALPHABET[v % 32] + s;
    v = Math.floor(v / 32);
  }
  return s;
};
const serialOf = (code: string) => num(chars(code).slice(2, 7));
/** The same code with another serial and the original signature: what a forger would try. */
const withSerial = (code: string, serial: number) => {
  const c = chars(code);
  const s = c.slice(0, 2) + enc(serial, 5) + c.slice(7);
  return `PAN-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
};

describe('box codes (ADR-0013)', () => {
  let db: TestDb;
  let admin: Caller;
  let dist: string;
  let dealer: string;
  let dealer2: string;
  let el: string;

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    await db.setClock('2026-12-01T06:00:00Z');
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', business: 'PQR Distributors' });
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', business: 'ABC Electricals', linkedTo: dist });
    dealer2 = await db.user('DEALER', { publicId: 'DL-2232', username: 'xyz', business: 'XYZ Electricals', linkedTo: dist });
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil', name: 'Nabil' });
    // Switches: electricians 25 (group), dealers 10 (group). The MCB has no dealer points.
    await db.ok(admin, 'admin_set_group_points', { categoryId: 'switches', dealerPoints: 10 });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
  });
  after(() => db.close());

  test('a batch of N gives N product codes and the matching N box codes', async () => {
    const b = await db.ok(admin, 'admin_generate_qr_batch', { productId: 'P-101', count: 3 });
    const kind = { kind: 'string', audience: 'string', audienceLabel: 'string', points: 'int|null', caption: 'string' };
    check(b, {
      batchId: 'string', productId: 'string', firstSerial: 'int', count: 'int', voided: 'boolean', codes: ['string'], boxCodes: ['string'],
      // ADR-0026: one dealer code per carton (1 per carton here, so one per box as before)
      prefix: 'string', unitsPerCarton: 'int', cartonCount: 'int',
      // ADR-0014 §7
      active: 'boolean', productName: 'string', 'series?': 'string', label: { productCode: 'string', product: kind, box: kind },
    });
    // What each printed label shows under its QR (ADR-0014 §7).
    assert.deepEqual([b.label.productCode, b.label.product.caption, b.label.box.caption], ['P-101', 'Electrician / 25 pts', 'Dealer / 10 pts']);
    assert.equal(b.codes.length, 3);
    assert.equal(b.boxCodes.length, 3);
    for (const c of [...b.codes, ...b.boxCodes]) assert.match(c, CODE);
    for (let k = 0; k < 3; k++) {
      assert.equal(serialOf(b.codes[k]), b.firstSerial + k);
      assert.equal(serialOf(b.boxCodes[k]), b.firstSerial + k + BOX);
      assert.equal(chars(b.codes[k]).slice(0, 2), chars(b.boxCodes[k]).slice(0, 2)); // same product
    }
    // Fetching it again gives the same codes; product serials stay below 2²⁴.
    assert.deepEqual(await db.ok(admin, 'admin_get_qr_batch', { batchId: b.batchId }), b);
  });

  test('the kind can’t be forged: moving a code between kinds breaks its signature', async () => {
    const { codes, boxCodes } = await db.batch('P-101', 1);
    const forgedBox = withSerial(codes[0], serialOf(codes[0]) + BOX);
    const forgedProduct = withSerial(boxCodes[0], serialOf(boxCodes[0]) - BOX);
    assert.notEqual(forgedBox, boxCodes[0]);
    assert.notEqual(forgedProduct, codes[0]);
    assert.equal((await db.api({ uid: dealer }, 'verify_box_code', { code: forgedBox })).error?.code, 'INVALID');
    assert.equal((await db.api({ uid: el }, 'verify_product_code', { code: forgedProduct })).error?.code, 'INVALID');
    const d = await db.one(`select (qr.decode($1)).valid as a, (qr.decode($2)).valid as b`, [forgedBox, forgedProduct]);
    assert.deepEqual(d, { a: false, b: false });
  });

  test('a dealer earns from a box code at once: wallet, "Box scan" row, notification', async () => {
    const { boxCodes } = await db.batch('P-101', 2);
    const p = await db.ok({ uid: dealer }, 'verify_box_code', { code: boxCodes[0].toLowerCase().replaceAll('-', '') });
    assert.deepEqual([p.qrId, p.code, p.points, p.basePoints, p.product.id, p.multiplier], [boxCodes[0], boxCodes[0], 10, 10, 'P-101', undefined]);
    const before = await db.wallet(dealer);
    const c = await db.ok({ uid: dealer }, 'claim_box_points', { qrId: boxCodes[0] });
    check(c, {
      credited: 'int',
      wallet: { available: 'int', onHold: 'int', frozen: 'int', inClaims: 'int', todayEarned: 'int', lifetimeEarned: 'int' },
      ledgerItem: { id: 'string', type: 'string', points: 'int', title: 'string', subtitle: 'string', status: 'string', struck: 'boolean', icon: 'string', 'refType?': 'string', 'refId?': 'string', createdAt: 'iso' },
      product: 'record',
    });
    assert.equal(c.credited, 10);
    assert.equal(c.wallet.available, before.available + 10);
    assert.equal(c.wallet.todayEarned, 10);
    assert.deepEqual(
      [c.ledgerItem.type, c.ledgerItem.title, c.ledgerItem.subtitle, c.ledgerItem.status, c.ledgerItem.icon, c.ledgerItem.refType, c.ledgerItem.refId],
      ['SCAN_CREDIT', 'Box scan', '6A 1-Way Switch', 'credited', 'earn', 'QR', boxCodes[0]],
    );
    const note = (await db.ok({ uid: dealer }, 'get_notifications'))[0];
    assert.deepEqual([note.title, note.body, note.deepLink], ['Points Added', '10 points have been added to your account for a box of 6A 1-Way Switch.', { screen: 'DealerHistory' }]);
    // A product's own dealer points override its group's.
    await db.ok(admin, 'admin_update_product', { productId: 'P-101', dealerPoints: 40 });
    assert.equal((await db.ok({ uid: dealer }, 'claim_box_points', { qrId: boxCodes[1] })).credited, 40);
    await db.ok(admin, 'admin_update_product', { productId: 'P-101', dealerPoints: null });
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('wrong kind: a friendly message, the code isn’t used, and it isn’t a failed attempt', async () => {
    const { codes, boxCodes } = await db.batch('P-101', 1);
    for (let i = 0; i < 22; i++) {
      // More than the failed-attempt cap (20 an hour): still answered, never RATE_LIMITED.
      const r = await db.api({ uid: el }, 'verify_product_code', { code: boxCodes[0] });
      assert.deepEqual(r.error, { code: 'WRONG_CODE_KIND', message: 'This is the dealer\'s box code. Scan the code inside the box.', meta: { kind: 'BOX' } });
      if (i === 15) await db.advanceHours(1 / 60);
    }
    const claimBox = await db.api({ uid: el }, 'claim_product_points', { qrId: boxCodes[0] });
    assert.equal(claimBox.error?.code, 'WRONG_CODE_KIND');
    const d = await db.api({ uid: dealer }, 'claim_box_points', { qrId: codes[0] });
    assert.deepEqual(d.error, { code: 'WRONG_CODE_KIND', message: 'This code is for electricians.', meta: { kind: 'PRODUCT' } });
    assert.equal((await db.api({ uid: dealer }, 'verify_box_code', { code: codes[0] })).error?.code, 'WRONG_CODE_KIND');
    const fails = await db.one(`select count(*)::int as n from app.rate_limits where key like 'fail:%'`);
    assert.equal(fails.n, 0);
    // Neither code was used up: each still earns for the right person.
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: codes[0] })).credited, 25);
    assert.equal((await db.ok({ uid: dealer }, 'claim_box_points', { qrId: boxCodes[0] })).credited, 10);
  });

  test('each code works once', async () => {
    const { boxCodes } = await db.batch('P-101', 1);
    await db.ok({ uid: dealer }, 'claim_box_points', { qrId: boxCodes[0] });
    const again = await db.api({ uid: dealer }, 'claim_box_points', { qrId: boxCodes[0] });
    assert.equal(again.error?.code, 'ALREADY_USED');
    assert.equal(again.error?.meta.byYou, true);
    const other = await db.api({ uid: dealer2 }, 'verify_box_code', { code: boxCodes[0] });
    assert.deepEqual([other.error?.code, other.error?.meta.byYou], ['ALREADY_USED', false]);
    // Failed attempts on box scans are capped like product scans.
    const hits = await db.one(`select sum(hits)::int as h from app.rate_limits where key like 'fail:%box%'`);
    assert.equal(hits.h, 2);
  });

  test('no dealer points (or out of the programme): the box code doesn’t earn, the product code still can', async () => {
    const { codes, boxCodes } = await db.batch('P-1106', 1);
    const r = await db.api({ uid: dealer }, 'verify_box_code', { code: boxCodes[0] });
    assert.deepEqual([r.error?.code, r.error?.meta.productName], ['NOT_ELIGIBLE', 'SP 32A Mini Modular']);
    assert.equal((await db.ok({ uid: el }, 'verify_product_code', { code: codes[0] })).points, 60);
    await db.ok(admin, 'admin_update_product', { productId: 'P-101', earnsPoints: false });
    const sw = await db.batch('P-101', 1);
    assert.equal((await db.api({ uid: dealer }, 'verify_box_code', { code: sw.boxCodes[0] })).error?.code, 'NOT_ELIGIBLE');
    await db.ok(admin, 'admin_update_product', { productId: 'P-101', earnsPoints: true });
  });

  test('voiding a batch voids both kinds; only dealers scan box codes', async () => {
    const b = await db.ok(admin, 'admin_generate_qr_batch', { productId: 'P-101', count: 1 });
    await db.ok(admin, 'admin_void_qr_batch', { batchId: b.batchId });
    assert.equal((await db.api({ uid: dealer }, 'verify_box_code', { code: b.boxCodes[0] })).error?.meta.reason, 'VOID');
    assert.equal((await db.api({ uid: el }, 'verify_product_code', { code: b.codes[0] })).error?.meta.reason, 'VOID');
    const live = await db.batch('P-101', 1);
    for (const caller of [{ uid: el }, { uid: dist }]) {
      assert.equal((await db.api(caller, 'verify_box_code', { code: live.boxCodes[0] })).error?.code, 'WRONG_ROLE');
    }
    assert.equal((await db.api({}, 'claim_box_points', { qrId: live.boxCodes[0] })).error?.code, 'UNAUTHENTICATED');
  });

  test('product serials stay below 2²⁴, so box serials never collide with them', async () => {
    await db.sql(`insert into qr.batches (id, sku_id, first_serial, count, created_at) values ('B-999999', 'P-701', 16777200, 10, app.clock())`);
    const r = await db.api(admin, 'admin_generate_qr_batch', { productId: 'P-701', count: 7 });
    assert.equal(r.error?.code, 'INVALID_STATE');
    await assert.rejects(db.sql(`insert into qr.batches (id, sku_id, first_serial, count, created_at) values ('B-999998', 'P-701', 16777210, 7, app.clock())`), /batches_product_serials/);
  });

  test('the panel counts box codes, and "credited" counts box credits once', async () => {
    await db.grant(el, 200);
    const before = (await db.ok(admin, 'admin_dashboard')).points;
    const b = await db.ok(admin, 'admin_generate_qr_batch', { productId: 'P-101', count: 2 });
    await db.ok({ uid: dealer }, 'claim_box_points', { qrId: b.boxCodes[0] });
    await db.ok({ uid: el }, 'claim_product_points', { qrId: b.codes[0] });
    await db.ok({ uid: el }, 'claim_product_points', { qrId: b.codes[1] });
    const row = (await db.ok(admin, 'admin_list_qr_batches', { productId: 'P-101' })).items.find((x: any) => x.batchId === b.batchId);
    assert.deepEqual([row.used, row.boxUsed], [2, 1]);
    const p101 = (await db.ok(admin, 'admin_list_products', { groupId: 'switches' })).products[0];
    const used = await db.one(`select count(*) filter (where serial < 16777216)::int as p, count(*) filter (where serial >= 16777216)::int as b
                               from qr.used where sku_id = 'P-101'`);
    assert.deepEqual([p101.codesUsed, p101.boxCodesUsed, p101.boxCodesIssued], [used.p, used.b, p101.codesIssued]);
    assert.deepEqual([p101.dealerPoints, p101.effectiveDealerPoints], [null, 10]);
    const mid = (await db.ok(admin, 'admin_dashboard')).points;
    assert.equal(mid.creditedTotal, before.creditedTotal + 10 + 25 + 25);
    assert.equal(mid.creditedToday, before.creditedToday + 10 + 25 + 25);

    // Redemptions move points that were already credited: they don't add to "credited".
    const st = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: dist, points: 10 });
    await db.ok({ uid: dist }, 'answer_redemption', { id: st.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: dealer }, 'confirm_cash_received', { id: st.id });
    const e2d = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: e2d.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: el }, 'confirm_cash_received', { id: e2d.id });
    assert.equal((await db.ok(admin, 'admin_dashboard')).points.creditedTotal, mid.creditedTotal);
    assert.equal((await db.ok(admin, 'admin_get_user', { uid: dealer })).scans >= 1, true);
  });
});
