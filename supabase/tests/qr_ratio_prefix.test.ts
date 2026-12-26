/**
 * ADR-0026: one dealer code per carton, a changeable code prefix, and product pictures.
 *
 * - A product's units per carton (default 1: one dealer code per box, as before) decides how many
 *   dealer codes a batch issues: ceil(N / units). Carton codes are still dealer-only, product codes
 *   electrician-only, each works once.
 * - The prefix (PAN) can be changed for new batches; each batch keeps its own, and a code is valid
 *   only with its batch's prefix. Codes printed before keep working.
 * - Products get an optional picture in the `products` bucket (60 KB, JPG/PNG/WebP, admins only);
 *   the app's Product carries its imageUrl.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check } from './shape.ts';

const BOX = 2 ** 24;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const body = (code: string) => code.split('-').slice(1).join('');
const num = (s: string) => [...s].reduce((v, c) => v * 32 + ALPHABET.indexOf(c), 0);
const serialOf = (code: string) => num(body(code).slice(2, 7));
const withPrefix = (code: string, prefix: string) => `${prefix}-${code.split('-').slice(1).join('-')}`;

const QrSettings = {
  prefix: 'string',
  inUse: [{ prefix: 'string', batches: 'int' }],
  history: [{ prefix: 'string', setAt: 'iso', setBy: 'string' }],
  reserved: ['string'],
};

describe('cartons, the code prefix and product pictures (ADR-0026)', () => {
  let db: TestDb;
  let admin: Caller;
  let dealer: string;
  let el: string;

  const generate = (productId: string, count: number) => db.ok(admin, 'admin_generate_qr_batch', { productId, count });
  const setUnits = (productId: string, unitsPerCarton: unknown) => db.api(admin, 'admin_update_product', { productId, unitsPerCarton });
  const row = async (groupId: string, id: string) =>
    (await db.ok(admin, 'admin_list_products', { groupId })).products.find((p: any) => p.id === id);

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    await db.setClock('2026-12-25T06:00:00Z');
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    const dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', business: 'PQR Distributors' });
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', business: 'ABC Electricals', linkedTo: dist });
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil', name: 'Nabil' });
    // Switches: electricians 25 (group), dealers 10 per carton (group).
    await db.ok(admin, 'admin_set_group_points', { categoryId: 'switches', dealerPoints: 10 });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
  });
  after(() => db.close());

  // ------------------------------------------------------------------ cartons

  test('1 per carton (every product to start with) is the old behaviour: as many dealer codes as product codes', async () => {
    assert.equal((await row('switches', 'P-101')).unitsPerCarton, 1);
    const b = await generate('P-101', 4);
    assert.deepEqual([b.prefix, b.unitsPerCarton, b.cartonCount, b.codes.length, b.boxCodes.length], ['PAN', 1, 4, 4, 4]);
    for (let k = 0; k < 4; k++) {
      assert.equal(serialOf(b.codes[k]), b.firstSerial + k);
      assert.equal(serialOf(b.boxCodes[k]), b.firstSerial + k + BOX);
    }
  });

  test('20 per carton: 200 codes give 10 carton codes, 205 give 11; serials never overlap', async () => {
    const r = await setUnits('P-101', 20);
    assert.equal(r.error, undefined);
    assert.equal((await row('switches', 'P-101')).unitsPerCarton, 20);

    const a = await generate('P-101', 200);
    assert.deepEqual([a.unitsPerCarton, a.cartonCount, a.codes.length, a.boxCodes.length], [20, 10, 200, 10]);
    const b = await generate('P-101', 205);
    assert.deepEqual([b.unitsPerCarton, b.cartonCount, b.codes.length, b.boxCodes.length], [20, 11, 205, 11]);
    // The next batch starts after the last product serial; cartons use the start of the batch's
    // dealer serials, so no serial is issued twice.
    assert.equal(b.firstSerial, a.firstSerial + 200);
    assert.deepEqual(a.boxCodes.map(serialOf), Array.from({ length: 10 }, (_, j) => a.firstSerial + BOX + j));
    assert.deepEqual(b.boxCodes.map(serialOf), Array.from({ length: 11 }, (_, j) => b.firstSerial + BOX + j));
    const all = [...a.codes, ...a.boxCodes, ...b.codes, ...b.boxCodes];
    assert.equal(new Set(all).size, all.length);
    // A small batch is one carton.
    assert.deepEqual([(await generate('P-101', 5)).cartonCount], [1]);

    // Listed with its ratio; opened again, the same codes.
    const listed = (await db.ok(admin, 'admin_list_qr_batches', { productId: 'P-101' })).items.find((x: any) => x.batchId === b.batchId);
    assert.deepEqual([listed.count, listed.unitsPerCarton, listed.cartonCount, listed.prefix], [205, 20, 11, 'PAN']);
    assert.deepEqual(await db.ok(admin, 'admin_get_qr_batch', { batchId: b.batchId }), b);

    // Changing the product's ratio changes only batches made afterwards.
    await setUnits('P-101', 1);
    const again = await db.ok(admin, 'admin_get_qr_batch', { batchId: a.batchId });
    assert.deepEqual([again.unitsPerCarton, again.cartonCount, again.boxCodes], [20, 10, a.boxCodes]);
  });

  test('carton codes are dealer-only and earn per carton; product codes stay electrician-only', async () => {
    await setUnits('P-101', 20);
    const b = await generate('P-101', 40);
    await setUnits('P-101', 1);
    assert.equal(b.boxCodes.length, 2);

    // An electrician can't take the carton's points, nor a dealer a box's.
    assert.deepEqual((await db.api({ uid: el }, 'verify_product_code', { code: b.boxCodes[0] })).error?.meta, { kind: 'BOX' });
    assert.equal((await db.api({ uid: dealer }, 'verify_box_code', { code: b.codes[0] })).error?.code, 'WRONG_CODE_KIND');

    const before = await db.wallet(dealer);
    assert.equal((await db.ok({ uid: dealer }, 'claim_box_points', { qrId: b.boxCodes[1] })).credited, 10);
    assert.equal((await db.wallet(dealer)).available, before.available + 10);
    assert.equal((await db.api({ uid: dealer }, 'claim_box_points', { qrId: b.boxCodes[1] })).error?.code, 'ALREADY_USED');
    // Every box in the carton still earns its electrician.
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: b.codes[39] })).credited, 25);

    // Dealer serials past the batch's cartons were never issued, even though a 1:1 batch of 40
    // would have had them.
    const sku = await db.one(`select qr_no from app.skus where id = 'P-101'`);
    const unissued = (await db.one(`select qr.code_for($1, $2, 'PAN') as c`, [sku.qr_no, b.firstSerial + BOX + 2])).c;
    assert.equal((await db.api({ uid: dealer }, 'verify_box_code', { code: unissued })).error?.code, 'INVALID');
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('units per carton: a whole number from 1 to 2,000; the change is audited', async () => {
    for (const bad of [0, 2001, 1.5, '20', null, -3]) {
      const r = await setUnits('P-1106', bad);
      assert.deepEqual([r.error?.code, r.error?.meta?.field], ['VALIDATION', 'unitsPerCarton'], String(bad));
    }
    await setUnits('P-1106', 2000);
    assert.equal((await row('mcbs', 'P-1106')).unitsPerCarton, 2000);
    await setUnits('P-1106', 1);
    const made = await db.ok(admin, 'admin_create_product', { id: 'P-1199', groupId: 'mcbs', name: 'New MCB', unitsPerCarton: 12 });
    assert.equal(made.unitsPerCarton, 12);
    assert.equal((await db.ok(admin, 'admin_create_product', { id: 'P-1198', groupId: 'mcbs', name: 'Another' })).unitsPerCarton, 1);
    assert.equal((await db.api(admin, 'admin_create_product', { id: 'P-1197', groupId: 'mcbs', name: 'Bad', unitsPerCarton: 0 })).error?.code, 'VALIDATION');

    const log = await db.sql(`select op, args, outcome from app.admin_audit where op = 'admin_update_product' and args ->> 'productId' = 'P-1106' order by id`);
    assert.deepEqual(log.slice(-2), [
      { op: 'admin_update_product', args: { productId: 'P-1106', unitsPerCarton: 2000 }, outcome: 'ok' },
      { op: 'admin_update_product', args: { productId: 'P-1106', unitsPerCarton: 1 }, outcome: 'ok' },
    ]);
  });

  test('editing a product ("6A" → "7A") is audited, and the app shows the new name', async () => {
    const r = await db.ok(admin, 'admin_update_product', {
      productId: 'P-701', name: '7A Plate', specs: [{ label: 'Rating', value: '7A' }],
    });
    assert.deepEqual([r.name, r.specs], ['7A Plate', [{ label: 'Rating', value: '7A' }]]);
    assert.equal((await db.ok({}, 'get_product', { id: 'P-701' })).name, '7A Plate');
    const last = await db.one(`select op, args, outcome, admin_email from app.admin_audit order by id desc limit 1`);
    assert.deepEqual(last, {
      op: 'admin_update_product', args: { productId: 'P-701', name: '7A Plate', specs: [{ label: 'Rating', value: '7A' }] },
      outcome: 'ok', admin_email: 'ops@pantan.example',
    });
  });

  test('QR counts per product: electrician codes and dealer carton codes, generated and scanned', async () => {
    await setUnits('P-1106', 10);
    const b = await generate('P-1106', 30);
    const off = await generate('P-1106', 10);
    await setUnits('P-1106', 1);
    await db.ok(admin, 'admin_set_qr_batch_active', { batchId: off.batchId, active: false });
    await db.ok(admin, 'admin_update_product', { productId: 'P-1106', dealerPoints: 15 });
    await db.ok({ uid: el }, 'claim_product_points', { qrId: b.codes[0] });
    await db.ok({ uid: el }, 'claim_product_points', { qrId: b.codes[1] });
    await db.ok({ uid: dealer }, 'claim_box_points', { qrId: b.boxCodes[2] });
    const p = await row('mcbs', 'P-1106');
    // The switched-off batch's codes don't count as generated.
    assert.deepEqual([p.codesIssued, p.codesUsed, p.boxCodesIssued, p.boxCodesUsed], [30, 2, 3, 1]);
    const listed = (await db.ok(admin, 'admin_list_qr_batches', { productId: 'P-1106' })).items.find((x: any) => x.batchId === b.batchId);
    assert.deepEqual([listed.used, listed.boxUsed, listed.cartonCount], [2, 1, 3]);
  });

  // ------------------------------------------------------------------ prefix

  test('the prefix: PAN to start with; new batches use a new one; codes printed before keep working', async () => {
    const start = await db.ok(admin, 'admin_get_qr_settings');
    check(start, QrSettings);
    assert.equal(start.prefix, 'PAN');
    assert.deepEqual(start.reserved, ['AP', 'BN', 'CL', 'DL', 'DR', 'DS', 'EL', 'ER', 'GF', 'GR', 'RD', 'ST']);
    const old = await generate('P-101', 3);
    assert.match(old.codes[0], /^PAN-/);

    const set = await db.ok(admin, 'admin_set_qr_prefix', { prefix: ' ptn ' });
    check(set, QrSettings);
    assert.equal(set.prefix, 'PTN');
    assert.deepEqual(set.history.slice(0, 2).map((h: any) => [h.prefix, h.setBy]), [['PTN', 'ops@pantan.example'], ['PAN', 'system']]);
    const audit = await db.one(`select op, args, outcome from app.admin_audit order by id desc limit 1`);
    assert.deepEqual(audit, { op: 'admin_set_qr_prefix', args: { prefix: ' ptn ' }, outcome: 'ok' });

    const fresh = await generate('P-101', 2);
    assert.equal(fresh.prefix, 'PTN');
    for (const c of [...fresh.codes, ...fresh.boxCodes]) assert.match(c, /^PTN-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    // The old batch keeps PAN, also when opened again.
    assert.deepEqual((await db.ok(admin, 'admin_get_qr_batch', { batchId: old.batchId })).codes, old.codes);

    // Old and new codes both scan, typed any way.
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: old.codes[0] })).credited, 25);
    const typed = fresh.codes[0].toLowerCase().replaceAll('-', '');
    assert.equal((await db.ok({ uid: el }, 'verify_product_code', { code: typed })).code, fresh.codes[0]);
    assert.equal((await db.ok({ uid: el }, 'verify_product_code', { code: `PANTAN:P:${fresh.codes[0]}` })).code, fresh.codes[0]);
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: typed })).credited, 25);
    assert.equal((await db.ok({ uid: dealer }, 'claim_box_points', { qrId: fresh.boxCodes[0] })).credited, 10);

    // One spelling per code: an old code with the new prefix, or a new one with the old, is no code.
    for (const wrong of [withPrefix(old.codes[1], 'PTN'), withPrefix(fresh.codes[1], 'PAN'), withPrefix(fresh.codes[1], 'XYZ')]) {
      assert.equal((await db.api({ uid: el }, 'verify_product_code', { code: wrong })).error?.code, 'INVALID', wrong);
    }
    // So a used code can't be used again under another prefix.
    assert.equal((await db.api({ uid: el }, 'claim_product_points', { qrId: withPrefix(old.codes[0], 'PTN') })).error?.code, 'INVALID');

    // Back to PAN: PTN batches keep working.
    const back = await db.ok(admin, 'admin_set_qr_prefix', { prefix: 'PAN' });
    assert.equal(back.prefix, 'PAN');
    assert.deepEqual(back.inUse.map((x: any) => x.prefix), ['PAN', 'PTN']);
    assert.match((await generate('P-101', 1)).codes[0], /^PAN-/);
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: fresh.codes[1] })).credited, 25);
    // Setting the prefix in force again adds nothing to the history.
    const n = (await db.ok(admin, 'admin_get_qr_settings')).history.length;
    assert.equal((await db.ok(admin, 'admin_set_qr_prefix', { prefix: 'pan' })).history.length, n);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('invalid or reserved prefixes are refused, and the prefix in force stays', async () => {
    for (const prefix of ['P', 'PANTA', 'P1N', 'P-N', '', 'ÄBC']) {
      const r = await db.api(admin, 'admin_set_qr_prefix', { prefix });
      assert.deepEqual([r.error?.code, r.error?.meta?.field], ['VALIDATION', 'prefix'], prefix);
    }
    await db.sql(`delete from app.rate_limits`); // 10 a minute
    for (const prefix of ['EL', 'dl', 'DS', 'AP', 'CL']) {
      const r = await db.api(admin, 'admin_set_qr_prefix', { prefix });
      assert.deepEqual([r.error?.code, r.error?.meta?.reason], ['VALIDATION', 'reserved'], prefix);
    }
    assert.equal((await db.api(admin, 'admin_set_qr_prefix', {})).error?.code, 'VALIDATION');
    assert.equal((await db.ok(admin, 'admin_get_qr_settings')).prefix, 'PAN');
    // Admins only.
    assert.equal((await db.api({ uid: dealer }, 'admin_set_qr_prefix', { prefix: 'ABC' })).error?.code, 'UNAUTHENTICATED');
    assert.equal((await db.api({ uid: el }, 'admin_get_qr_settings')).error?.code, 'UNAUTHENTICATED');
    const limits = await db.sql(`select op, access, per_min, per_day, audit from app.api_ops where op in ('admin_get_qr_settings', 'admin_set_qr_prefix') order by op`);
    assert.deepEqual(limits, [
      { op: 'admin_get_qr_settings', access: 'admin', per_min: 60, per_day: 3000, audit: false },
      { op: 'admin_set_qr_prefix', access: 'admin', per_min: 10, per_day: 100, audit: true },
    ]);
  });

  test('reading codes: any 2–4 letter prefix is a code; IDs read as before', async () => {
    const norm = async (raw: string) => (await db.one(`select app.normalise_code($1) as c`, [raw])).c;
    const parse = async (raw: string) => {
      const r = await db.one(`select (app.parse_qr($1)).kind as kind, (app.parse_qr($1)).id as id`, [raw]);
      return [r.kind, r.id];
    };
    assert.equal(await norm('ptn7100000zzah0'), 'PTN-7100-000Z-ZAH0');
    assert.equal(await norm('pt-71oo-ooOZ-ZAHl'), 'PT-7100-000Z-ZAH1');
    assert.equal(await norm('ABCD 7100 000Z ZAH0'), 'ABCD-7100-000Z-ZAH0');
    assert.equal(await norm('pan7100000zzah0'), 'PAN-7100-000Z-ZAH0');
    // IDs are unchanged (ADR-0021): five digits, four digits.
    assert.equal(await norm('pan-10245'), 'EL-10245');
    assert.equal(await norm('el10245'), 'EL-10245');
    assert.equal(await norm('dl2231'), 'DL-2231');
    assert.equal(await norm('DS-0417'), 'DS-0417');
    assert.deepEqual(await parse('PTN-7100-000Z-ZAH0'), ['PRODUCT', 'PTN-7100-000Z-ZAH0']);
    assert.deepEqual(await parse('PANTAN:P:ptn7100000zzah0'), ['PRODUCT', 'PTN-7100-000Z-ZAH0']);
    assert.deepEqual(await parse('PANTAN:D:DL-2231'), ['DEALER', 'DL-2231']);
    assert.deepEqual(await parse('EL-10245'), ['INVALID', null]);
    assert.deepEqual(await parse('ABCDE-7100-000Z-ZAH0'), ['INVALID', null]);

    // ProductDetail from a code: any prefix ever set, not one never used.
    await db.ok(admin, 'admin_set_qr_prefix', { prefix: 'PTN' });
    const b = await generate('P-1106', 1);
    await db.ok(admin, 'admin_set_qr_prefix', { prefix: 'PAN' });
    assert.equal((await db.ok({}, 'get_product', { id: b.codes[0] })).id, 'P-1106');
    assert.equal((await db.ok({}, 'get_product', { id: withPrefix(b.codes[0], 'PAN') })).id, 'P-1106');
    assert.equal((await db.api({}, 'get_product', { id: withPrefix(b.codes[0], 'QQ') })).error?.code, 'NOT_FOUND');
  });

  // ------------------------------------------------------------------ pictures

  test('a product picture: its URL in the app and the panel, removed again, path checked', async () => {
    const base = (await db.one(`select value #>> '{}' as v from app.settings where key = 'storage_public_url'`)).v.replace(/\/$/, '');
    const url = `${base}/products/p-101-20261225-060000-abc.webp`;
    const r = await db.ok(admin, 'admin_update_product', { productId: 'P-101', imagePath: 'p-101-20261225-060000-abc.webp' });
    assert.equal(r.imageUrl, url);
    assert.equal((await db.ok({}, 'get_product', { id: 'P-101' })).imageUrl, url);
    assert.equal((await db.ok({}, 'get_products', { category: 'switches' }))[0].imageUrl, url);
    assert.deepEqual([(await row('switches', 'P-101')).imagePath, (await row('switches', 'P-101')).imageUrl],
      ['p-101-20261225-060000-abc.webp', url]);
    // A scan preview carries it too.
    const b = await generate('P-101', 1);
    assert.equal((await db.ok({ uid: el }, 'verify_product_code', { code: b.codes[0] })).product.imageUrl, url);

    for (const bad of ['../p.webp', 'p.gif', '/abs.png', 'a//b.jpg', 'x', 12]) {
      const e = await db.api(admin, 'admin_update_product', { productId: 'P-101', imagePath: bad });
      assert.deepEqual([e.error?.code, e.error?.meta?.field], ['VALIDATION', 'imagePath'], String(bad));
    }
    // Removed: the app draws the product again (no imageUrl at all).
    const cleared = await db.ok(admin, 'admin_update_product', { productId: 'P-101', imagePath: null });
    assert.equal('imageUrl' in cleared, false);
    assert.equal('imageUrl' in (await db.ok({}, 'get_product', { id: 'P-101' })), false);
    assert.deepEqual([(await row('switches', 'P-101')).imagePath, (await row('switches', 'P-101')).imageUrl], [null, null]);
  });

  test('the products bucket: public, 60 KB, JPG/PNG/WebP, admins only', async () => {
    const bucket = await db.one(`select public, file_size_limit::int as size, allowed_mime_types as types from storage.buckets where id = 'products'`);
    assert.deepEqual(bucket, { public: true, size: 61440, types: ['image/jpeg', 'image/png', 'image/webp'] });
    assert.equal(await db.storageWrite({ uid: el }, 'insert', 'products', 'p-101-x.webp'), false);
    assert.equal(await db.storageWrite({ uid: dealer }, 'insert', 'products', 'p-101-x.webp'), false);
    assert.equal(await db.storageWrite(admin, 'insert', 'products', 'p-101-x.webp', 40_000), true);
    assert.equal(await db.storageWrite({ uid: el }, 'update', 'products', 'p-101-x.webp'), false);
    assert.equal(await db.storageWrite({ uid: el }, 'delete', 'products', 'p-101-x.webp'), false);
    assert.equal(await db.storageWrite(admin, 'update', 'products', 'p-101-x.webp', 50_000), true);
    assert.equal(await db.storageWrite(admin, 'delete', 'products', 'p-101-x.webp'), true);
    // The other buckets' rules are unchanged: an admin can't write into a user's avatar folder.
    assert.equal(await db.storageWrite(admin, 'insert', 'avatars', `${el}/x.jpg`), false);
  });
});

describe('upgrading to ADR-0026', () => {
  let db: TestDb;
  let admin: Caller;
  let el: string;
  let dealer: string;
  let batch: { batchId: string; codes: string[]; boxCodes: string[] };

  before(async () => {
    // A database as it is before this migration, with a batch printed and two codes scanned.
    db = await TestDb.create('20261225000034');
    await db.catalogue();
    await db.setClock('2026-12-24T06:00:00Z');
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    const dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr' });
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', linkedTo: dist });
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil' });
    await db.ok(admin, 'admin_set_group_points', { categoryId: 'switches', dealerPoints: 10 });
    batch = await db.ok(admin, 'admin_generate_qr_batch', { productId: 'P-101', count: 4 });
    await db.ok({ uid: el }, 'claim_product_points', { qrId: batch.codes[0] });
    await db.ok({ uid: dealer }, 'claim_box_points', { qrId: batch.boxCodes[0] });
    await db.migrate((name) => name >= '20261225000034');
    await db.sql(`delete from app.rate_limits`);
  });
  after(() => db.close());

  test('batches made before keep PAN, one dealer code per box, and every code works as before', async () => {
    const b = await db.ok(admin, 'admin_get_qr_batch', { batchId: batch.batchId });
    assert.deepEqual([b.prefix, b.unitsPerCarton, b.cartonCount], ['PAN', 1, 4]);
    assert.deepEqual([b.codes, b.boxCodes], [batch.codes, batch.boxCodes]);
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: batch.codes[1] })).credited, 25);
    assert.equal((await db.ok({ uid: dealer }, 'claim_box_points', { qrId: batch.boxCodes[3] })).credited, 10);
    assert.equal((await db.api({ uid: el }, 'claim_product_points', { qrId: batch.codes[0] })).error?.code, 'ALREADY_USED');
    assert.equal((await db.api({ uid: dealer }, 'claim_box_points', { qrId: batch.boxCodes[0] })).error?.code, 'ALREADY_USED');
    const p = (await db.ok(admin, 'admin_list_products', { groupId: 'switches' })).products[0];
    assert.deepEqual([p.unitsPerCarton, p.codesIssued, p.codesUsed, p.boxCodesIssued, p.boxCodesUsed, p.imageUrl], [1, 4, 2, 4, 2, null]);
    const s = await db.ok(admin, 'admin_get_qr_settings');
    assert.deepEqual([s.prefix, s.inUse, s.history.map((h: any) => h.prefix)], ['PAN', [{ prefix: 'PAN', batches: 1 }], ['PAN']]);
    // The app's Product is unchanged without a picture.
    assert.equal('imageUrl' in (await db.ok({}, 'get_product', { id: 'P-101' })), false);
  });
});
