/**
 * Applying ADR-0012/0013 (migrations 20261201*) to the live database: it already has migrations
 * 01–12, the seed, and real rows (profiles, wallets, ledger, QR batches, used codes, redemptions,
 * claims, the activity log). The upgrade must apply on top of them, change nothing the app already
 * on people's phones reads, and let everything in progress finish.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';

const SEED = readFileSync(new URL('../seed.sql', import.meta.url), 'utf8');
const UPGRADE = '20261201';

describe('upgrading a live database to ADR-0012/0013', () => {
  let db: TestDb;
  let admin: Caller;
  let el: string;
  let dealer: string;
  let dist: string;
  let applicant: string;
  let batch: { batchId: string; codes: string[] };
  let held: string;
  let claim: string;
  let auditRows: number;
  /** What the released app reads, before the upgrade: [caller, op, args, result]. */
  const reads: [Caller, string, object, unknown][] = [];

  const read = async (caller: Caller, op: string, args: object = {}) => {
    await db.sql(`delete from app.rate_limits`);
    return db.ok(caller, op, args);
  };

  before(async () => {
    // As live is today: migrations 01–12 and the seed.
    db = await TestDb.create(UPGRADE);
    await db.exec(SEED);
    await db.setClock('2026-12-02T06:00:00Z');
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', business: 'PQR Distributors' });
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', business: 'ABC Electricals', linkedTo: dist });
    el = await db.user('ELECTRICIAN', { publicId: 'PAN-10245', username: 'nabil', name: 'Nabil Ahmed' });

    // Real activity through the old operations: points set, a batch printed and one code scanned,
    // a redemption on hold, a claim waiting, a distributor application waiting, and a designed banner.
    await db.ok(admin, 'admin_set_group_points', { categoryId: 'switches', points: 25 });
    batch = await db.ok(admin, 'admin_generate_qr_batch', { productId: 'P-101', count: 3 });
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: batch.codes[0] })).credited, 25);
    await db.grant(el, 500);
    held = (await db.ok({ uid: el }, 'create_redemption', { partnerId: 'DL-2231', points: 100 })).id;
    await db.grant(dist, 300);
    claim = (await db.ok({ uid: dist }, 'create_claim', {
      points: 200, invoice: { name: 'inv.pdf', mimeType: 'application/pdf', path: `invoices/${dist}/inv.pdf` },
    })).id;
    applicant = await db.authUser('applicant@example.com');
    await db.ok({ uid: applicant }, 'register_distributor', {
      name: 'Priya', mobile: '9000000417', username: 'priya', city: 'Howrah', state: 'West Bengal', pincode: '711101',
      companyName: 'Das Traders', gstin: '19AAFCD0417K1Z3', address: 'GT Road', serviceAreas: ['Howrah'],
    });
    await db.exec(`insert into app.banners (id, sort_order, data) values ('designed', 1,
      '{"pill":"LIVE","eyebrow":"E","title":"T","subtitle":"S","coinBig":"2X","coinSmall":"P","cta":{"label":"Go","link":{"screen":"Offers"}}}')`);
    auditRows = (await db.one(`select count(*)::int as n from app.admin_audit`)).n;

    for (const [caller, op, args] of [
      [{}, 'get_home_banners', {}], [{}, 'get_offers', {}], [{}, 'get_categories', {}],
      [{}, 'get_products', { category: 'switches' }], [{}, 'get_product', { id: 'P-101' }],
      [{}, 'get_product', { id: batch.codes[1] }], [{}, 'get_document', { id: 'catalogue' }],
      [{}, 'get_document', { id: 'PdfSwitches' }], [{}, 'get_brochures', {}], [{}, 'get_downloads', {}],
      [{}, 'get_faqs', {}], [{}, 'get_session', {}],
      [{ uid: el }, 'get_session', {}], [{ uid: el }, 'get_me', {}], [{ uid: el }, 'get_wallet', {}],
      [{ uid: el }, 'get_ledger', { filter: 'ALL' }], [{ uid: el }, 'get_active_redemption', {}],
      [{ uid: el }, 'get_notifications', {}], [{ uid: el }, 'get_offers', {}],
      [{ uid: el }, 'verify_product_code', { code: batch.codes[1] }],
      [{ uid: dealer }, 'get_session', {}], [{ uid: dealer }, 'get_my_qr', {}],
      [{ uid: dealer }, 'list_incoming_redemptions', {}], [{ uid: dealer }, 'get_wallet', {}],
      [{ uid: dist }, 'get_session', {}], [{ uid: dist }, 'list_claims', {}], [{ uid: dist }, 'get_distributor_card', {}],
      [{ uid: applicant }, 'get_session', {}],
    ] as [Caller, string, object][]) {
      reads.push([caller, op, args, await read(caller, op, args)]);
    }

    // The upgrade itself (ADR-0014's migrations, 20261217*, are tested in upgrade_0014.test.ts).
    await db.migrate((name) => name >= UPGRADE && name < '20261217');
  });
  after(() => db.close());

  test('the released app reads exactly what it read before, even with a picture banner it can’t draw', async () => {
    await db.ok(admin, 'admin_save_banner', { imagePath: 'home/diwali.webp', label: 'Diwali offer' });
    assert.equal((await db.ok({}, 'get_home_banners', { pictures: true })).length, 2); // the new app sees both
    for (const [caller, op, args, before] of reads) {
      assert.deepEqual(await read(caller, op, args), before, `${op} ${JSON.stringify(args)} as ${caller.uid ?? 'anon'}`);
    }
  });

  test('the released app still signs electricians up, active at once', async () => {
    const uid = await db.authUser('new.el@example.com');
    const s = await db.ok({ uid }, 'register_electrician', {
      name: 'New Electrician', mobile: '9000000555', username: 'new.el', city: 'Kolkata', state: 'West Bengal',
      pincode: '700001', language: 'en',
    });
    assert.equal(s.status, 'ACTIVE');
    await db.ok({ uid }, 'get_wallet');
  });

  test('codes printed before are product codes: unused ones still earn, used ones stay used', async () => {
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: batch.codes[1] })).credited, 25);
    assert.equal((await db.api({ uid: el }, 'claim_product_points', { qrId: batch.codes[0] })).error?.code, 'ALREADY_USED');
    // The old batch now also has its box codes, which only dealers scan (none earn until dealer points are set).
    const b = await db.ok(admin, 'admin_get_qr_batch', { batchId: batch.batchId });
    assert.deepEqual(b.codes, batch.codes);
    assert.equal(b.boxCodes.length, 3);
    assert.equal((await db.api({ uid: dealer }, 'verify_box_code', { code: b.boxCodes[0] })).error?.code, 'NOT_ELIGIBLE');
    const row = (await db.ok(admin, 'admin_list_qr_batches', { productId: 'P-101' })).items.find((x: any) => x.batchId === batch.batchId);
    assert.deepEqual([row.used, row.boxUsed], [2, 0]);
  });

  test('money in progress finishes: the held redemption, the waiting claim, the application', async () => {
    assert.equal((await db.ok({ uid: el }, 'confirm_cash_received', { id: held })).state, 'COMPLETED');
    assert.equal((await db.ok(admin, 'admin_pay_claim', { id: claim, paymentRef: 'UTR123' })).status, 'PAID');
    const apps = await db.ok(admin, 'admin_list_applications');
    assert.equal(apps.items.length, 1);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('the activity log keeps its rows; the dashboard and lists work on the old data', async () => {
    const log = await db.ok(admin, 'admin_list_audit');
    assert.ok(log.items.length >= auditRows);
    const d = await db.ok(admin, 'admin_dashboard');
    assert.equal(d.electricianRequestsPending, 0);
    assert.equal(d.points.creditedTotal, 25 + 25 + 500); // the electrician's lifetime earnings
    const groups = (await db.ok(admin, 'admin_list_products', {})).groups;
    assert.ok(groups.every((g: any) => g.visible === true && g.dealerDefaultPoints === null));
    // Every flag on, except dealer approval, until the app with the dealer step ships.
    const flags = (await db.ok({}, 'get_app_config')).flags;
    assert.deepEqual(Object.entries(flags).filter(([, on]) => !on).map(([k]) => k), ['electrician_dealer_approval']);
  });
});
