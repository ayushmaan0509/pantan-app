/**
 * Milestone gifts (ADR-0022): Pantan's gifts per role, redeemed from the same available points as
 * cash; the admin delivers or rejects each request (rejected returns the points). Guests can look
 * but not redeem; distributors have no gifts. Every admin change is audited.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check } from './shape.ts';

const NOW = '2026-12-23T06:00:00.000Z';
const tok = (s: string) => `fcm-token-${s}-${'x'.repeat(40)}`;

const Gift = { id: 'string', name: 'string', points: 'int', 'imageUrl?': 'string', 'description?': 'string' };
const Overview = { gifts: [Gift], available: 'int', redeemed: 'int', lifetimeEarned: 'int' };
const Request = {
  id: 'string', 'giftId?': 'string', name: 'string', points: 'int', 'imageUrl?': 'string',
  status: 'PENDING|DELIVERED|REJECTED', createdAt: 'iso', 'decidedAt?': 'iso', 'note?': 'string',
};
const Wallet = { available: 'int', onHold: 'int', frozen: 'int', inClaims: 'int', todayEarned: 'int', lifetimeEarned: 'int' };
const AdminGift = {
  id: 'string', role: 'ELECTRICIAN|DEALER', name: 'string', points: 'int', order: 'int',
  imagePath: 'string|null', imageUrl: 'string|null', active: 'boolean', pending: 'int', delivered: 'int', updatedAt: 'iso',
  description: 'string', // ADR-0024
};
const Party = { uid: 'string', role: 'string', publicId: 'string', name: 'string', 'businessName?': 'string', mobile: 'string', city: 'string' };
const AdminRequest = {
  id: 'string', status: 'PENDING|DELIVERED|REJECTED', giftId: 'string|null', name: 'string', points: 'int',
  imageUrl: 'string|null', role: 'ELECTRICIAN|DEALER', user: Party, createdAt: 'iso', decidedAt: 'string|null',
  decidedBy: 'string|null', note: 'string|null',
};

const APP_OPS = ['list_gifts', 'list_my_gift_requests', 'redeem_gift'];
const ADMIN_OPS = [
  'admin_delete_gift', 'admin_deliver_gift_request', 'admin_list_gift_requests', 'admin_list_gifts',
  'admin_reject_gift_request', 'admin_reorder_gifts', 'admin_save_gift',
];

describe('milestone gifts (ADR-0022)', () => {
  let db: TestDb;
  let admin: Caller;
  let dist: string;
  let n = 0;

  const k5 = () => String(++n).padStart(4, '0');
  const electrician = async (points = 0, status?: string) => {
    const k = k5();
    const uid = await db.user('ELECTRICIAN', { publicId: `EL-1${k}`, username: `el${k}`, name: 'Nabil', status });
    if (points) await db.grant(uid, points);
    return uid;
  };
  const dealer = async (points = 0) => {
    const k = k5();
    const uid = await db.user('DEALER', { publicId: `DL-${k}`, username: `dl${k}`, business: 'ABC Electricals', linkedTo: dist });
    if (points) await db.grant(uid, points);
    return uid;
  };
  const save = (args: Record<string, unknown>) => db.ok(admin, 'admin_save_gift', args);
  /** A fresh pair of electrician gifts: Bicycle 500 and Motorcycle 1,000. */
  const bikes = async () => {
    await db.exec(`delete from app.gift_requests; delete from app.gifts`);
    const bicycle = await save({ role: 'ELECTRICIAN', name: 'Bicycle', points: 500 });
    const motorcycle = await save({ role: 'ELECTRICIAN', name: 'Motorcycle', points: 1000, imagePath: 'gifts/motorcycle-1.webp' });
    return { bicycle: bicycle.id as string, motorcycle: motorcycle.id as string };
  };

  before(async () => {
    db = await TestDb.create();
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', business: 'PQR Distributors' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('limits, access and the switch', async () => {
    const rows = await db.sql(
      `select op, access, roles, per_min, per_day, audit, flags from app.api_ops where op = any ($1) order by op`,
      [[...APP_OPS, ...ADMIN_OPS]],
    );
    const ED = ['ELECTRICIAN', 'DEALER'];
    assert.deepEqual(rows, [
      { op: 'admin_delete_gift', access: 'admin', roles: null, per_min: 30, per_day: 500, audit: true, flags: null },
      { op: 'admin_deliver_gift_request', access: 'admin', roles: null, per_min: 60, per_day: 2000, audit: true, flags: null },
      { op: 'admin_list_gift_requests', access: 'admin', roles: null, per_min: 60, per_day: 3000, audit: false, flags: null },
      { op: 'admin_list_gifts', access: 'admin', roles: null, per_min: 60, per_day: 3000, audit: false, flags: null },
      { op: 'admin_reject_gift_request', access: 'admin', roles: null, per_min: 60, per_day: 2000, audit: true, flags: null },
      { op: 'admin_reorder_gifts', access: 'admin', roles: null, per_min: 30, per_day: 500, audit: true, flags: null },
      { op: 'admin_save_gift', access: 'admin', roles: null, per_min: 30, per_day: 500, audit: true, flags: null },
      { op: 'list_gifts', access: 'guest', roles: ED, per_min: 30, per_day: 1000, audit: false, flags: null },
      { op: 'list_my_gift_requests', access: 'guest', roles: ED, per_min: 30, per_day: 1000, audit: false, flags: null },
      { op: 'redeem_gift', access: 'user', roles: ED, per_min: 5, per_day: 20, audit: false, flags: { '*': 'gifts' } },
    ]);
    const flag = (await db.ok(admin, 'admin_list_flags')).find((f: any) => f.key === 'gifts');
    assert.deepEqual([flag.enabled, flag.label], [true, 'Milestone gifts']);
    assert.equal((await db.ok({}, 'get_app_config')).flags.gifts, true);

    const el = await electrician();
    const noProfile = { uid: await db.authUser('verified-only@example.com') };
    for (const caller of [{ ip: '198.51.100.3' }, { uid: el }, { uid: dist }, noProfile] as Caller[]) {
      for (const op of ADMIN_OPS) assert.equal((await db.api(caller, op, {})).error?.code, 'UNAUTHENTICATED', op);
    }
    for (const op of APP_OPS) {
      assert.equal((await db.api({}, op, { giftId: 'GF-00001' })).error?.code, 'UNAUTHENTICATED', op);
      assert.equal((await db.api({ uid: dist }, op, { giftId: 'GF-00001' })).error?.code, 'WRONG_ROLE', op);
    }
  });

  test('ADR-0015 §2: the panel can\'t edit the old levels any more; get_app_config still serves them', async () => {
    assert.equal((await db.one(`select count(*)::int as n from app.api_ops where op like '%milestones'`)).n, 0);
    assert.equal((await db.api(admin, 'admin_get_milestones')).error?.code, 'NOT_FOUND');
    const m = (await db.ok({}, 'get_app_config')).milestones;
    assert.deepEqual(m.ELECTRICIAN.map((l: any) => l.name), ['Starter', 'Bronze', 'Silver', 'Gold', 'Platinum']);
  });

  test('the panel adds, edits, orders, switches off and deletes gifts, and every change is logged', async () => {
    await db.exec(`delete from app.gift_requests; delete from app.gifts; delete from app.admin_audit`);
    const a = await save({ role: 'electrician', name: '  Bicycle   with  bell ', points: 500 });
    check(a, AdminGift);
    assert.deepEqual([a.role, a.name, a.points, a.order, a.imagePath, a.imageUrl, a.active, a.pending, a.delivered],
      ['ELECTRICIAN', 'Bicycle with bell', 500, 1, null, null, true, 0, 0]);
    assert.match(a.id, /^GF-\d{5}$/);
    const b = await save({ role: 'ELECTRICIAN', name: 'Motorcycle', points: 1000, imagePath: 'gifts/moto-1.webp' });
    assert.equal(b.order, 2);
    assert.match(b.imageUrl, /\/storage\/v1\/object\/public\/banners\/gifts\/moto-1\.webp$/);
    const d = await save({ role: 'DEALER', name: 'Toolkit', points: 300 });
    assert.equal(d.order, 1);

    // Edits change only what's sent; the role never changes; null removes the picture.
    const e = await save({ id: b.id.toLowerCase(), name: 'Scooter', role: 'DEALER' });
    assert.deepEqual([e.name, e.points, e.role, e.imagePath], ['Scooter', 1000, 'ELECTRICIAN', 'gifts/moto-1.webp']);
    assert.equal((await save({ id: b.id, imagePath: null })).imageUrl, null);

    const listed = await db.ok(admin, 'admin_list_gifts');
    check(listed, { gifts: [AdminGift], pendingRequests: 'int' });
    assert.deepEqual(listed.gifts.map((g: any) => g.name), ['Bicycle with bell', 'Scooter', 'Toolkit']);

    const re = await db.ok(admin, 'admin_reorder_gifts', { role: 'ELECTRICIAN', ids: [b.id, a.id] });
    assert.deepEqual(re.map((g: any) => [g.id, g.order]), [[b.id, 1], [a.id, 2]]);
    for (const ids of [[a.id], [a.id, a.id], [a.id, b.id, d.id], [a.id, 'GF-99999']]) {
      assert.equal((await db.api(admin, 'admin_reorder_gifts', { role: 'ELECTRICIAN', ids })).error?.meta.field, 'ids');
    }

    // The app lists only the caller's role's gifts that are on, in order.
    const el = await electrician();
    const app = await db.ok({ uid: el }, 'list_gifts');
    check(app, Overview);
    assert.deepEqual(app.gifts, [{ id: b.id, name: 'Scooter', points: 1000 }, { id: a.id, name: 'Bicycle with bell', points: 500 }]);
    await save({ id: b.id, active: false });
    assert.deepEqual((await db.ok({ uid: el }, 'list_gifts')).gifts.map((g: any) => g.id), [a.id]);
    assert.deepEqual((await db.ok({ uid: await dealer() }, 'list_gifts')).gifts.map((g: any) => g.name), ['Toolkit']);

    assert.equal(await db.ok(admin, 'admin_delete_gift', { id: d.id }), null);
    assert.equal((await db.api(admin, 'admin_delete_gift', { id: d.id })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api(admin, 'admin_save_gift', { id: d.id, name: 'X' })).error?.code, 'NOT_FOUND');

    const log = await db.sql(`select op, outcome from app.admin_audit order by id`);
    assert.deepEqual(log.filter((r) => r.outcome === 'ok').map((r) => r.op), [
      'admin_save_gift', 'admin_save_gift', 'admin_save_gift', 'admin_save_gift', 'admin_save_gift',
      'admin_reorder_gifts', 'admin_save_gift', 'admin_delete_gift',
    ]);
    assert.ok(log.some((r) => r.op === 'admin_reorder_gifts' && r.outcome === 'VALIDATION'));
    assert.ok(!log.some((r) => r.op === 'admin_list_gifts'));
  });

  test('validation, and at most 20 gifts a list', async () => {
    await db.exec(`delete from app.gift_requests; delete from app.gifts`);
    const cases: [Record<string, unknown>, string][] = [
      [{ role: 'DISTRIBUTOR', name: 'A', points: 1 }, 'role'],
      [{ name: 'A', points: 1 }, 'role'],
      [{ role: 'DEALER', points: 1 }, 'name'],
      [{ role: 'DEALER', name: '   ', points: 1 }, 'name'],
      [{ role: 'DEALER', name: 42, points: 1 }, 'name'],
      [{ role: 'DEALER', name: 'x'.repeat(41), points: 1 }, 'name'],
      [{ role: 'DEALER', name: 'A' }, 'points'],
      [{ role: 'DEALER', name: 'A', points: 0 }, 'points'],
      [{ role: 'DEALER', name: 'A', points: 2.5 }, 'points'],
      [{ role: 'DEALER', name: 'A', points: '500' }, 'points'],
      [{ role: 'DEALER', name: 'A', points: 10000001 }, 'points'],
      [{ role: 'DEALER', name: 'A', points: 1, imagePath: 'gifts/a.gif' }, 'imagePath'],
      [{ role: 'DEALER', name: 'A', points: 1, imagePath: '../x.png' }, 'imagePath'],
      [{ role: 'DEALER', name: 'A', points: 1, active: 'yes' }, 'active'],
    ];
    for (const [args, field] of cases) {
      const r = await db.api(admin, 'admin_save_gift', args);
      assert.equal(r.error?.code, 'VALIDATION', JSON.stringify(args));
      assert.equal(r.error?.meta.field, field, JSON.stringify(args));
    }
    assert.equal((await save({ role: 'DEALER', name: 'x'.repeat(40), points: 10000000 })).points, 10000000);
    for (let i = 1; i < 20; i++) {
      await db.sql(`delete from app.rate_limits`);
      await save({ role: 'DEALER', name: `Gift ${i}`, points: i });
    }
    const full = await db.api(admin, 'admin_save_gift', { role: 'DEALER', name: 'One more', points: 1 });
    assert.deepEqual([full.error?.code, full.error?.meta], ['VALIDATION', { field: 'role', max: 20 }]);
    // The other list isn't affected.
    assert.equal((await save({ role: 'ELECTRICIAN', name: 'Bicycle', points: 500 })).order, 1);
  });

  test('redeem: points leave available at once, one ledger row, and the overview follows', async () => {
    const { bicycle, motorcycle } = await bikes();
    const el = await electrician(1000);
    const before = await db.ok({ uid: el }, 'list_gifts');
    assert.deepEqual([before.available, before.redeemed, before.lifetimeEarned], [1000, 0, 1000]);
    assert.equal(before.gifts[1].imageUrl.endsWith('/banners/gifts/motorcycle-1.webp'), true);

    const r = await db.ok({ uid: el }, 'redeem_gift', { giftId: bicycle.toLowerCase() });
    check(r, { request: Request, wallet: Wallet });
    assert.match(r.request.id, /^GR-\d{6}$/);
    assert.deepEqual([r.request.giftId, r.request.name, r.request.points, r.request.status, r.request.createdAt],
      [bicycle, 'Bicycle', 500, 'PENDING', NOW]);
    assert.deepEqual([r.wallet.available, r.wallet.lifetimeEarned], [500, 1000]);
    assert.deepEqual(await db.wallet(el), { available: 500, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });

    const after = await db.ok({ uid: el }, 'list_gifts');
    assert.deepEqual([after.available, after.redeemed, after.lifetimeEarned], [500, 500, 1000]);
    const mine = await db.ok({ uid: el }, 'list_my_gift_requests');
    check(mine, [Request]);
    assert.deepEqual(mine, [r.request]);

    const led = await db.ok({ uid: el }, 'get_ledger', { filter: 'REDEEMED' });
    assert.deepEqual(led.items[0], {
      id: `led_${r.request.id}`, type: 'GIFT_DEBIT', points: -500, title: 'Gift: Bicycle',
      subtitle: `${r.request.id} · Requested`, status: 'pending', struck: false, icon: 'redeem',
      refType: 'GIFT', refId: r.request.id, createdAt: NOW,
    });
    assert.deepEqual(await db.ledgerMismatches(), []);

    // The 500 left are exactly the Motorcycle's half: not enough yet.
    const short = await db.api({ uid: el }, 'redeem_gift', { giftId: motorcycle });
    assert.deepEqual(short.error, {
      code: 'INSUFFICIENT', message: 'You have 500 points. This gift needs 1,000.', meta: { available: 500, points: 1000 },
    });
    assert.deepEqual(await db.wallet(el), { available: 500, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    assert.equal((await db.ok({ uid: el }, 'list_my_gift_requests')).length, 1);
  });

  test('only the caller\'s role\'s gifts that are on; guests look but can\'t redeem', async () => {
    const { bicycle } = await bikes();
    const toolkit = (await save({ role: 'DEALER', name: 'Toolkit', points: 300 })).id;
    const el = await electrician(5000);
    const dl = await dealer(5000);
    assert.equal((await db.api({ uid: el }, 'redeem_gift', { giftId: toolkit })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api({ uid: dl }, 'redeem_gift', { giftId: bicycle })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api({ uid: el }, 'redeem_gift', { giftId: 'GF-00000' })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api({ uid: el }, 'redeem_gift', {})).error?.meta.field, 'giftId');
    await save({ id: bicycle, active: false });
    assert.equal((await db.api({ uid: el }, 'redeem_gift', { giftId: bicycle })).error?.code, 'NOT_FOUND');
    await save({ id: bicycle, active: true });
    assert.equal((await db.ok({ uid: dl }, 'redeem_gift', { giftId: toolkit })).wallet.available, 4700);

    const guest = await electrician(0, 'PENDING_APPROVAL');
    const seen = await db.ok({ uid: guest }, 'list_gifts');
    assert.deepEqual([seen.gifts.length, seen.available, seen.redeemed], [2, 0, 0]);
    assert.deepEqual(await db.ok({ uid: guest }, 'list_my_gift_requests'), []);
    const locked = await db.api({ uid: guest }, 'redeem_gift', { giftId: bicycle });
    assert.deepEqual([locked.error?.code, locked.error?.meta], ['NOT_ACTIVE', { reason: 'AWAITING_DEALER_APPROVAL' }]);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('no double spend: the wallet is locked first, and held cash points can\'t be spent', async () => {
    const { bicycle, motorcycle } = await bikes();
    const el = await electrician(700);
    await db.ok({ uid: el }, 'redeem_gift', { giftId: bicycle });
    assert.equal((await db.api({ uid: el }, 'redeem_gift', { giftId: bicycle })).error?.code, 'INSUFFICIENT');
    assert.equal((await db.wallet(el)).available, 200);

    // Points on hold for a cash request aren't available for a gift.
    const shop = await dealer();
    const el2 = await electrician(1000);
    await db.ok({ uid: el2 }, 'create_redemption', { partnerId: shop, points: 600 });
    assert.deepEqual((await db.api({ uid: el2 }, 'redeem_gift', { giftId: motorcycle })).error?.meta, { available: 400, points: 1000 });
    assert.equal((await db.api({ uid: el2 }, 'redeem_gift', { giftId: bicycle })).error?.code, 'INSUFFICIENT');

    // Concurrent requests serialise on the wallet row, as create_redemption's do. PGlite has one
    // connection, so check the lock is taken before the balance is read.
    const src = (await db.one(`select pg_get_functiondef('app.op_redeem_gift(app.profiles, jsonb)'::regprocedure) as s`)).s as string;
    const lock = src.indexOf('from app.wallets where uid = p_user.uid for update');
    assert.ok(lock > 0 && lock < src.indexOf('INSUFFICIENT'));
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('deliver: no points move, the row shows done, an alert and a push open Gifts', async () => {
    const { bicycle } = await bikes();
    const el = await electrician(800);
    await db.ok({ uid: el }, 'register_push_token', { token: tok('d1') });
    const req = (await db.ok({ uid: el }, 'redeem_gift', { giftId: bicycle })).request;
    await db.sql(`delete from app.admin_audit`);
    await db.advanceHours(30);

    const done = await db.ok(admin, 'admin_deliver_gift_request', { id: req.id, note: ' Handed over at ABC Electricals ' });
    check(done, AdminRequest);
    assert.deepEqual([done.status, done.note, done.decidedBy, done.user.uid, done.role, done.giftId],
      ['DELIVERED', 'Handed over at ABC Electricals', 'ops@pantan.example', el, 'ELECTRICIAN', bicycle]);
    assert.equal(done.decidedAt, '2026-12-24T12:00:00.000Z');
    assert.equal((await db.wallet(el)).available, 300);
    const mine = (await db.ok({ uid: el }, 'list_my_gift_requests'))[0];
    assert.deepEqual([mine.status, mine.decidedAt, mine.note], ['DELIVERED', '2026-12-24T12:00:00.000Z', 'Handed over at ABC Electricals']);
    const row = (await db.ok({ uid: el }, 'get_ledger', { filter: 'ALL' })).items.find((l: any) => l.refId === req.id);
    assert.deepEqual([row.status, row.subtitle, row.struck, row.points], ['done', `${req.id} · Delivered`, false, -500]);
    assert.equal((await db.ok({ uid: el }, 'list_gifts')).redeemed, 500);

    const alert = (await db.ok({ uid: el }, 'get_notifications'))[0];
    assert.deepEqual([alert.type, alert.title, alert.body, alert.tone, alert.icon, alert.deepLink],
      ['GIFT_DELIVERED', 'Gift Delivered', 'Pantan has delivered your Bicycle.', 'green', 'gift', { screen: 'Gifts' }]);
    assert.deepEqual(await db.sql(`select uid, event, title, body, data from app.push_outbox where gift_request_id = $1`, [req.id]), [{
      uid: el, event: 'GIFT_DELIVERED', title: 'Gift Delivered', body: 'Pantan has delivered your Bicycle.',
      data: { kind: 'GIFT_DELIVERED', giftRequestId: req.id, screen: 'Gifts' },
    }]);

    // Decided once only.
    assert.equal((await db.api(admin, 'admin_deliver_gift_request', { id: req.id })).error?.code, 'INVALID_STATE');
    assert.equal((await db.api(admin, 'admin_reject_gift_request', { id: req.id, reason: 'No' })).error?.code, 'INVALID_STATE');
    assert.equal((await db.api(admin, 'admin_deliver_gift_request', { id: 'GR-000000' })).error?.code, 'NOT_FOUND');
    assert.equal((await db.wallet(el)).available, 300);
    assert.equal((await db.one(`select count(*)::int as n from app.push_outbox where gift_request_id = $1`, [req.id])).n, 1);

    const log = await db.sql(`select op, outcome, args from app.admin_audit order by id`);
    assert.deepEqual(log.map((r) => [r.op, r.outcome]), [
      ['admin_deliver_gift_request', 'ok'], ['admin_deliver_gift_request', 'INVALID_STATE'],
      ['admin_reject_gift_request', 'INVALID_STATE'], ['admin_deliver_gift_request', 'NOT_FOUND'],
    ]);
    assert.deepEqual(log[0].args, { id: req.id, note: ' Handed over at ABC Electricals ' });
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('reject: needs a reason, gives the points back, strikes the row, and tells him', async () => {
    const { motorcycle } = await bikes();
    const dl = await dealer(0);
    const elGift = motorcycle;
    const el = await electrician(1000);
    await db.ok({ uid: el }, 'register_push_token', { token: tok('r1') });
    const req = (await db.ok({ uid: el }, 'redeem_gift', { giftId: elGift })).request;
    assert.equal((await db.wallet(el)).available, 0);

    const missing = await db.api(admin, 'admin_reject_gift_request', { id: req.id, reason: '  ' });
    assert.deepEqual([missing.error?.code, missing.error?.meta], ['VALIDATION', { field: 'reason' }]);
    assert.equal((await db.api(admin, 'admin_reject_gift_request', { id: req.id, reason: 'x'.repeat(301) })).error?.meta.field, 'reason');

    const no = await db.ok(admin, 'admin_reject_gift_request', { id: req.id, reason: 'Out of stock.' });
    assert.deepEqual([no.status, no.note], ['REJECTED', 'Out of stock.']);
    assert.deepEqual(await db.wallet(el), { available: 1000, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    const o = await db.ok({ uid: el }, 'list_gifts');
    assert.deepEqual([o.available, o.redeemed, o.lifetimeEarned], [1000, 0, 1000]);
    const row = (await db.ok({ uid: el }, 'get_ledger', { filter: 'ALL' })).items.find((l: any) => l.refId === req.id);
    assert.deepEqual([row.status, row.subtitle, row.struck], ['rejected', `${req.id} · Rejected`, true]);
    assert.deepEqual(await db.ledgerMismatches(), []);

    const body = 'Your Motorcycle request was rejected: Out of stock. 1,000 points are back.';
    const alert = (await db.ok({ uid: el }, 'get_notifications'))[0];
    assert.deepEqual([alert.type, alert.title, alert.body, alert.tone], ['GIFT_REJECTED', 'Gift Rejected', body, 'red']);
    assert.deepEqual((await db.one(`select title, body, data from app.push_outbox where gift_request_id = $1`, [req.id])), {
      title: 'Gift Rejected', body, data: { kind: 'GIFT_REJECTED', giftRequestId: req.id, screen: 'Gifts' },
    });

    // The points are spendable again.
    assert.equal((await db.ok({ uid: el }, 'redeem_gift', { giftId: elGift })).wallet.available, 0);
    // A dealer with no device: no push, the rest as usual.
    const toolkit = (await save({ role: 'DEALER', name: 'Toolkit', points: 300 })).id;
    await db.grant(dl, 300);
    const dreq = (await db.ok({ uid: dl }, 'redeem_gift', { giftId: toolkit })).request;
    await db.ok(admin, 'admin_reject_gift_request', { id: dreq.id, reason: 'Duplicate' });
    assert.equal((await db.one(`select count(*)::int as n from app.push_outbox where gift_request_id = $1`, [dreq.id])).n, 0);
    assert.equal((await db.wallet(dl)).available, 300);
  });

  test('the request list: pending oldest first, history newest decided first, pages of 50', async () => {
    const { bicycle } = await bikes();
    const el = await electrician(60 * 500);
    const ids: string[] = [];
    for (let i = 0; i < 55; i++) {
      await db.setClock(new Date(Date.parse(NOW) + i * 60_000));
      await db.sql(`delete from app.rate_limits`);
      ids.push((await db.ok({ uid: el }, 'redeem_gift', { giftId: bicycle })).request.id);
    }
    const p1 = await db.ok(admin, 'admin_list_gift_requests', {});
    check(p1, { items: [AdminRequest], nextCursor: 'string|null' });
    assert.deepEqual(p1.items.map((r: any) => r.id), ids.slice(0, 50));
    const p2 = await db.ok(admin, 'admin_list_gift_requests', { status: 'PENDING', cursor: p1.nextCursor });
    assert.deepEqual([p2.items.map((r: any) => r.id), p2.nextCursor], [ids.slice(50), null]);
    assert.equal((await db.ok(admin, 'admin_list_gifts')).pendingRequests, 55);
    assert.equal((await db.ok(admin, 'admin_list_gifts')).gifts.find((g: any) => g.id === bicycle).pending, 55);

    await db.ok(admin, 'admin_deliver_gift_request', { id: ids[3] });
    await db.advanceHours(1);
    await db.ok(admin, 'admin_deliver_gift_request', { id: ids[1] });
    await db.ok(admin, 'admin_reject_gift_request', { id: ids[2], reason: 'No' });
    assert.deepEqual((await db.ok(admin, 'admin_list_gift_requests', { status: 'delivered' })).items.map((r: any) => r.id), [ids[1], ids[3]]);
    assert.deepEqual((await db.ok(admin, 'admin_list_gift_requests', { status: 'REJECTED' })).items.map((r: any) => r.id), [ids[2]]);
    assert.equal((await db.api(admin, 'admin_list_gift_requests', { status: 'OPEN' })).error?.meta.field, 'status');
    assert.equal((await db.api(admin, 'admin_list_gift_requests', { cursor: 'nope' })).error?.meta.field, 'cursor');
    // His own list: the newest 50.
    const mine = await db.ok({ uid: el }, 'list_my_gift_requests');
    assert.deepEqual([mine.length, mine[0].id], [50, ids[54]]);
  });

  test('deleting a gift keeps its requests; the switch stops new redeems but not decisions', async () => {
    const { bicycle, motorcycle: moto } = await bikes();
    const el = await electrician(2000);
    const a = (await db.ok({ uid: el }, 'redeem_gift', { giftId: bicycle })).request;
    await db.ok(admin, 'admin_delete_gift', { id: bicycle });
    const kept = (await db.ok({ uid: el }, 'list_my_gift_requests'))[0];
    assert.deepEqual([kept.id, kept.name, kept.points, kept.giftId], [a.id, 'Bicycle', 500, undefined]);
    assert.equal((await db.ok(admin, 'admin_deliver_gift_request', { id: a.id })).giftId, null);

    const b = (await db.ok({ uid: el }, 'redeem_gift', { giftId: moto })).request;
    await db.ok(admin, 'admin_set_flag', { key: 'gifts', enabled: false });
    try {
      const off = await db.api({ uid: el }, 'redeem_gift', { giftId: moto });
      assert.deepEqual([off.error?.code, off.error?.meta], ['FEATURE_OFF', { flag: 'gifts' }]);
      assert.equal((await db.ok({ uid: el }, 'list_gifts')).gifts.length, 1);
      assert.equal((await db.ok(admin, 'admin_reject_gift_request', { id: b.id, reason: 'Paused' })).status, 'REJECTED');
    } finally {
      await db.ok(admin, 'admin_set_flag', { key: 'gifts', enabled: true });
    }
    assert.equal((await db.wallet(el)).available, 1500);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('redeem_gift is limited to 5 a minute', async () => {
    const { bicycle } = await bikes();
    const el = await electrician(100);
    for (let i = 0; i < 5; i++) assert.equal((await db.api({ uid: el }, 'redeem_gift', { giftId: bicycle })).error?.code, 'INSUFFICIENT');
    assert.equal((await db.api({ uid: el }, 'redeem_gift', { giftId: bicycle })).error?.code, 'RATE_LIMITED');
  });

  test('nothing new is reachable except through public.api', async () => {
    for (const t of ['app.gifts', 'app.gift_requests']) {
      await assert.rejects(db.asRole('authenticated', `select * from ${t}`), /permission denied/);
      await assert.rejects(db.asRole('anon', `select * from ${t}`), /permission denied/);
    }
    await assert.rejects(db.asRole('authenticated', `select app.op_list_gifts(null, '{}')`), /permission denied/);
  });
});
