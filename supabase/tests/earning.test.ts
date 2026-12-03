/**
 * Earning (build spec §10.1, ADR-0010): instant credit on scan, admin-set points, multipliers,
 * campaign bonuses, and signed product QR codes (ADR-0006).
 */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, before, describe, test } from 'node:test';

import { TestDb } from './harness.ts';

describe('scanning a product QR', () => {
  let db: TestDb;
  let n = 0;
  let admin: string;
  const electrician = () => db.user('ELECTRICIAN', { publicId: `PAN-1${String(++n).padStart(4, '0')}`, username: `elec${n}`, name: 'Nabil' });
  const switchCode = async () => (await db.codes('P-101', 1))[0];

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    admin = await db.authUser('admin@pantan.example', { admin: true });
  });
  after(() => db.close());

  test('codes are PAN-XXXX-XXXX-XXXX, signed with HMAC-SHA256', async () => {
    const [code] = await db.codes('P-101', 1);
    assert.match(code, /^PAN-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    // Recompute the signature with Node's crypto: the database's HMAC must match.
    const { secret } = await db.one<{ secret: Buffer }>(`select secret from qr.keys`);
    const chars = code.slice(4).replaceAll('-', '');
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const num = (s: string) => [...s].reduce((v, c) => v * 32 + alphabet.indexOf(c), 0);
    const mac = createHmac('sha256', secret).update(`${num(chars.slice(0, 2))}:${num(chars.slice(2, 7))}`).digest();
    assert.equal(mac.readUInt32BE(0) >>> 7, num(chars.slice(7)));
  });

  test('verify previews the points without using the code, however the code is typed', async () => {
    const me = await electrician();
    const code = await switchCode();
    const p = await db.ok({ uid: me }, 'verify_product_code', { code: `PANTAN:P:${code}` });
    assert.equal(p.qrId, code);
    assert.equal(p.points, 25);
    assert.equal(p.basePoints, 25);
    assert.equal(p.product.name, '6A 1-Way Switch');
    assert.equal(p.product.variant, 'P-101 · Regular');
    assert.equal(p.multiplier, undefined);
    const typed = code.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l');
    assert.equal((await db.ok({ uid: me }, 'verify_product_code', { code: typed })).qrId, code);
  });

  test('a code with one character changed is invalid', async () => {
    const me = await electrician();
    const code = await switchCode();
    const last = code.at(-1) === 'Z' ? 'Y' : 'Z';
    const r = await db.api({ uid: me }, 'verify_product_code', { code: code.slice(0, -1) + last });
    assert.equal(r.error?.code, 'INVALID');
  });

  test('claim credits instantly: wallet, ledger row and notification', async () => {
    const me = await electrician();
    const code = await switchCode();
    const c = await db.ok({ uid: me }, 'claim_product_points', { qrId: code });
    assert.equal(c.credited, 25);
    assert.deepEqual(c.wallet, { available: 25, onHold: 0, frozen: 0, inClaims: 0, todayEarned: 25, lifetimeEarned: 25 });
    assert.equal(c.ledgerItem.title, 'Product Reward');
    assert.equal(c.ledgerItem.subtitle, '6A 1-Way Switch');
    const notes = await db.ok({ uid: me }, 'get_notifications');
    assert.equal(notes[0].body, '25 points have been added to your account for 6A 1-Way Switch.');
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('a used code is ALREADY_USED, with byYou from the scanner’s point of view', async () => {
    const me = await electrician();
    const other = await electrician();
    const code = await switchCode();
    await db.ok({ uid: me }, 'claim_product_points', { qrId: code });
    const mine = await db.api({ uid: me }, 'claim_product_points', { qrId: code });
    assert.equal(mine.error?.code, 'ALREADY_USED');
    assert.equal(mine.error?.meta.byYou, true);
    assert.equal(mine.error?.meta.productName, '6A 1-Way Switch');
    const theirs = await db.api({ uid: other }, 'verify_product_code', { code });
    assert.equal(theirs.error?.meta.byYou, false);
    assert.equal((await db.wallet(me)).available, 25);
  });

  test('products without points, voided batches and unknown codes', async () => {
    const me = await electrician();
    const [plate] = await db.codes('P-701', 1);
    assert.equal((await db.api({ uid: me }, 'verify_product_code', { code: plate })).error?.code, 'NOT_ELIGIBLE');
    const batch = await db.ok({ uid: admin, admin: true }, 'admin_generate_qr_batch', { productId: 'P-101', count: 3 });
    assert.equal(batch.codes.length, 3);
    await db.ok({ uid: admin, admin: true }, 'admin_void_qr_batch', { batchId: batch.batchId });
    const v = await db.api({ uid: me }, 'verify_product_code', { code: batch.codes[0] });
    assert.equal(v.error?.code, 'INVALID');
    assert.equal(v.error?.meta.reason, 'VOID');
    assert.equal((await db.api({ uid: me }, 'verify_product_code', { code: 'hello' })).error?.code, 'INVALID');
    assert.equal((await db.api({ uid: me }, 'verify_product_code', { code: 'PANTAN:D:DL-2231' })).error?.code, 'INVALID');
    // A well-formed code from a serial no batch has issued yet.
    const unissued = await db.one<{ c: string }>(`select qr.code_for(1, 30000000) as c`);
    assert.equal((await db.api({ uid: me }, 'claim_product_points', { qrId: unissued.c })).error?.code, 'INVALID');
  });

  test('Pantan sets points per group or per product, and they apply at once', async () => {
    const me = await electrician();
    const [plate1, plate2, plate3] = await db.codes('P-701', 3);
    await db.ok({ uid: admin, admin: true }, 'admin_set_group_points', { categoryId: 'plates', points: 10 });
    assert.equal((await db.ok({ uid: me }, 'claim_product_points', { qrId: plate1 })).credited, 10);
    const p = await db.ok({ uid: admin, admin: true }, 'admin_update_product', { productId: 'P-701', points: 15, mrp: 99 });
    assert.equal(p.points, 15);
    assert.equal(p.mrp, 99);
    assert.equal((await db.ok({ uid: me }, 'claim_product_points', { qrId: plate2 })).credited, 15);
    await db.ok({ uid: admin, admin: true }, 'admin_update_product', { productId: 'P-701', earnsPoints: false });
    assert.equal((await db.api({ uid: me }, 'claim_product_points', { qrId: plate3 })).error?.code, 'NOT_ELIGIBLE');
    assert.equal((await db.api({ uid: me }, 'admin_set_group_points', { categoryId: 'plates', points: 999 })).error?.code, 'UNAUTHENTICATED');
    await db.ok({ uid: admin, admin: true }, 'admin_update_product', { productId: 'P-701', earnsPoints: true, points: null });
    await db.ok({ uid: admin, admin: true }, 'admin_set_group_points', { categoryId: 'plates', points: null });
  });

  test('the best active multiplier applies, and shows in the ledger', async () => {
    await db.sql(`insert into app.offers (id, type, title, multiplier, label, eligible_categories, starts_at, ends_at)
                  values ('dpw', 'MULTIPLIER', 'Double Points Week', 2, 'Double Points Week', '{switches}',
                          app.clock() - interval '1 day', app.clock() + interval '6 days'),
                         ('old', 'MULTIPLIER', 'Old 3x', 3, 'Old', null,
                          app.clock() - interval '9 days', app.clock() - interval '2 days')`);
    const me = await electrician();
    const code = await switchCode();
    const p = await db.ok({ uid: me }, 'verify_product_code', { code });
    assert.equal(p.points, 50);
    assert.deepEqual(p.multiplier, { factor: 2, label: 'Double Points Week', offerId: 'dpw' });
    const c = await db.ok({ uid: me }, 'claim_product_points', { qrId: code });
    assert.equal(c.ledgerItem.subtitle, '6A 1-Way Switch · 2× Double Points Week');
    // Not a switch: no multiplier.
    const [mcb] = await db.codes('P-1106', 1);
    assert.equal((await db.ok({ uid: me }, 'verify_product_code', { code: mcb })).points, 60);
    await db.sql(`delete from app.offers`);
  });

  test('a campaign credits its bonus once, on reaching the goal', async () => {
    await db.sql(`insert into app.offers (id, type, title, goal, bonus, bonus_title, starts_at, ends_at)
                  values ('fest', 'CAMPAIGN', 'Festive Campaign', 3, 100, 'Festive Bonus',
                          app.clock() - interval '1 day', app.clock() + interval '6 days')`);
    const me = await electrician();
    const results = [];
    for (const code of await db.codes('P-1106', 4)) {
      results.push(await db.ok({ uid: me }, 'claim_product_points', { qrId: code }));
    }
    assert.equal(results[1].bonus, undefined);
    assert.deepEqual(results[2].bonus, { points: 100, title: 'Festive Bonus' });
    assert.equal(results[3].bonus, undefined);
    assert.equal((await db.wallet(me)).available, 4 * 60 + 100);
    assert.deepEqual(await db.ledgerMismatches(), []);
    await db.sql(`delete from app.offers`);
  });

  test('history pages are stable, 20 at a time, newest first', async () => {
    const me = await electrician();
    await db.sql(`insert into app.ledger (id, uid, type, points, title, subtitle, status, icon, created_at)
                  select 'led_t_' || lpad(n::text, 3, '0'), $1, 'SCAN_CREDIT', 10, 'Product Reward', 'x',
                         'credited', 'earn', app.clock() - make_interval(mins => n)
                  from generate_series(1, 45) n`, [me]);
    const p1 = await db.ok({ uid: me }, 'get_ledger', { filter: 'ALL' });
    assert.equal(p1.items.length, 20);
    assert.equal(p1.items[0].id, 'led_t_001');
    const p2 = await db.ok({ uid: me }, 'get_ledger', { filter: 'ALL', cursor: p1.nextCursor });
    assert.equal(p2.items[0].id, 'led_t_021');
    const p3 = await db.ok({ uid: me }, 'get_ledger', { filter: 'ALL', cursor: p2.nextCursor });
    assert.equal(p3.items.length, 5);
    assert.equal(p3.nextCursor, undefined);
    assert.equal((await db.api({ uid: me }, 'get_ledger', { filter: 'ALL', cursor: 'nope' })).error?.code, 'VALIDATION');
  });
});
