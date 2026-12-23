/**
 * ADR-0014 §4–§7: the app's alerts poll, the sign-up details check, and the admin panel's changes
 * (claim notes, the alarm feed, transactions, dealers under a distributor, the QR batch switch).
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check, Party, pageOf } from './shape.ts';

const Notification = {
  id: 'string', type: 'string', title: 'string', body: 'string', createdAt: 'iso', read: 'boolean', tone: 'string',
  icon: 'string', 'deepLink?': { screen: 'string', 'params?': 'record' },
};
const Alerts = { items: [Notification], serverTime: 'iso', unreadCount: 'int' };
const AlertItem = {
  id: 'string', type: 'CLAIM|APPLICATION|DEALER_REQUEST|ELECTRICIAN_REQUEST|DISPUTE', title: 'string', who: 'string',
  uid: 'string', 'detail?': 'string', 'points?': 'int', createdAt: 'iso',
};
const AdminAlerts = {
  items: [AlertItem],
  counts: { claims: 'int', applications: 'int', dealerRequests: 'int', electricianRequests: 'int', disputes: 'int' },
  serverTime: 'iso',
};
const Transaction = {
  id: 'string', kind: 'PRODUCT_SCAN|BOX_SCAN|CASH_REDEMPTION|DISPUTE_RESOLUTION|CLAIM|BONUS', type: 'string', points: 'int',
  title: 'string', subtitle: 'string', status: 'string', struck: 'boolean', createdAt: 'iso', 'refType?': 'string', 'refId?': 'string',
  user: Party,
};

describe('alerts and the admin panel (ADR-0014 §4–§7)', () => {
  const NOW = '2026-12-17T06:00:00.000Z';
  let db: TestDb;
  let admin: Caller;
  let dist: string;
  let dealer: string;
  let el: string;
  let n = 0;

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    await db.setClock('2026-12-16T06:00:00Z');
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', name: 'Sanjay Bose', business: 'PQR Distributors', mobile: '9831044556' });
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', name: 'Amit Shaw', business: 'ABC Electricals', linkedTo: dist, mobile: '9830011223' });
    await db.user('DEALER', { publicId: 'DL-2232', username: 'paused.shop', business: 'Paused Shop', linkedTo: dist, status: 'BLOCKED' });
    await db.user('DEALER', { publicId: 'DL-2233', username: 'waiting.shop', business: 'Waiting Shop', linkedTo: dist, status: 'PENDING_APPROVAL' });
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil', name: 'Nabil Ahmed', mobile: '9876543210' });
    await db.ok(admin, 'admin_set_group_points', { categoryId: 'switches', dealerPoints: 10 });
    await db.grant(dist, 5000);
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('get_alerts_since: the first call gives the time; then new notifications, newest first', async () => {
    const first = await db.ok({ uid: dealer }, 'get_alerts_since');
    check(first, Alerts);
    assert.deepEqual([first.items, first.serverTime], [[], NOW]);
    await db.grant(el, 500);
    await db.advanceHours(0.5);
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 200 });
    await db.advanceHours(0.01);
    const next = await db.ok({ uid: dealer }, 'get_alerts_since', { since: first.serverTime });
    check(next, Alerts);
    assert.deepEqual(next.items.map((x: any) => [x.type, x.deepLink]), [['REDEMPTION_STARTED', { screen: 'DealerRequestDetail', params: { id: r.id } }]]);
    assert.equal(next.unreadCount, 1);
    // Polling again from the new server time: nothing new, but the last 10 seconds come again.
    const again = await db.ok({ uid: dealer }, 'get_alerts_since', { since: next.serverTime });
    assert.deepEqual(again.items, []);
    const overlap = await db.ok({ uid: dealer }, 'get_alerts_since', { since: '2026-12-17T06:30:05.000Z' });
    assert.equal(overlap.items.length, 1);
    // The redeemer's own poll runs his timers: the dealer's answer reaches him at once.
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    assert.deepEqual((await db.ok({ uid: el }, 'get_alerts_since', { since: next.serverTime })).items.map((x: any) => x.type), ['CASH_GIVEN']);
    assert.equal((await db.api({ uid: el }, 'get_alerts_since', { since: 'not a date' })).error?.meta.field, 'since');
    assert.equal((await db.api({}, 'get_alerts_since')).error?.code, 'UNAUTHENTICATED');
    // At most 20, and never older than a day.
    await db.sql(`insert into app.notifications (uid, type, title, body, tone, icon, created_at)
                  select $1, 'TEST', 'T', 'B', 'ink', 'bell', app.clock() - make_interval(secs => g) from generate_series(1, 30) g`, [dealer]);
    assert.equal((await db.ok({ uid: dealer }, 'get_alerts_since', { since: '2026-01-01T00:00:00Z' })).items.length, 20);
    // Polled every 15 seconds: 8 a minute, 4,000 a day; the per-user ceiling makes room for it.
    assert.deepEqual(await db.one(`select access, per_min, per_day from app.api_ops where op = 'get_alerts_since'`), { access: 'guest', per_min: 8, per_day: 4000 });
    assert.equal((await db.one(`select value from app.settings where key = 'user_per_day'`)).value, 8000);
    await db.ok({ uid: el }, 'confirm_cash_received', { id: r.id });
  });

  test('check_signup_details: every field with the register rules, before any code is sent', async () => {
    const r = await db.ok({}, 'check_signup_details', {
      role: 'DISTRIBUTOR', mobile: '+91 98310 44556', username: 'PQR', email: 'new.one@example.com', gstin: '',
    });
    assert.deepEqual(r, {
      ok: false,
      fields: {
        mobile: { ok: false, reason: 'TAKEN', message: 'This mobile number is already registered.' },
        username: { ok: false, reason: 'TAKEN', message: 'This username is taken.' },
        email: { ok: true, value: 'new.one@example.com' },
        gstin: { ok: false, reason: 'INVALID', message: 'Enter your GSTIN.' },
      },
    });
    const good = await db.ok({}, 'check_signup_details', { role: 'DEALER', mobile: '09000000123', username: 'New.Shop', email: 'Shop@Example.com', gstin: '19aafcd0417k1z3' });
    assert.deepEqual(good, {
      ok: true,
      fields: {
        mobile: { ok: true, value: '9000000123' }, username: { ok: true, value: 'new.shop' },
        email: { ok: true, value: 'shop@example.com' }, gstin: { ok: true, value: '19AAFCD0417K1Z3' },
      },
    });
    const bad = await db.ok({}, 'check_signup_details', { mobile: '12345', username: 'no spaces', email: 'nope', gstin: 'X' });
    assert.deepEqual(Object.values(bad.fields).map((f: any) => f.reason), ['INVALID', 'INVALID', 'INVALID', 'INVALID']);
    assert.deepEqual(await db.ok({}, 'check_signup_details', { gstin: '' }), { ok: true, fields: { gstin: { ok: true } } });
    assert.equal((await db.ok({}, 'check_signup_details', { email: 'PQR@example.com' })).fields.email.reason, 'TAKEN');
    assert.equal((await db.api({}, 'check_signup_details', { role: 'ADMIN' })).error?.meta.field, 'role');
    // Tight per-IP limits: it tells whether a number is registered.
    assert.deepEqual(await db.one(`select access, per_min, per_day from app.api_ops where op = 'check_signup_details'`), { access: 'anon', per_min: 10, per_day: 60 });
    for (let i = 0; i < 10; i++) await db.ok({ ip: '198.51.100.77' }, 'check_signup_details', { username: `x${i}xx` });
    assert.equal((await db.api({ ip: '198.51.100.77' }, 'check_signup_details', { username: 'yyy' })).error?.code, 'RATE_LIMITED');
  });

  test('paying a claim: notes are optional, up to 200 characters', async () => {
    const inv = { name: 'i.pdf', mimeType: 'application/pdf', path: `invoices/${dist}/i.pdf` };
    const a = (await db.ok({ uid: dist }, 'create_claim', { points: 100, invoice: inv })).id;
    const b = (await db.ok({ uid: dist }, 'create_claim', { points: 100, invoice: inv })).id;
    const c = (await db.ok({ uid: dist }, 'create_claim', { points: 100, invoice: inv })).id;
    assert.equal((await db.api(admin, 'admin_pay_claim', { id: a, notes: 'x'.repeat(201) })).error?.meta.field, 'notes');
    const paid = await db.ok(admin, 'admin_pay_claim', { id: a, notes: 'NEFT, ref 4471' });
    assert.deepEqual([paid.status, paid.notes, paid.paymentRef], ['PAID', 'NEFT, ref 4471', undefined]);
    assert.deepEqual(((x) => [x.status, x.notes])(await db.ok(admin, 'admin_pay_claim', { id: b })), ['PAID', undefined]);
    // The panel already deployed still sends a UTR.
    assert.equal((await db.ok(admin, 'admin_pay_claim', { id: c, paymentRef: 'UTR9' })).paymentRef, 'UTR9');
    assert.equal((await db.ok({ uid: dist }, 'get_claim', { id: a })).notes, 'NEFT, ref 4471');
    const row = (await db.ok(admin, 'admin_list_claims', { status: 'PAID' })).items.find((x: any) => x.id === a);
    assert.equal(row.notes, 'NEFT, ref 4471');
    assert.equal((await db.ok(admin, 'admin_get_user', { uid: dist })).claims.find((x: any) => x.id === a).notes, 'NEFT, ref 4471');
  });

  test('admin_alerts_since: new claims, applications, approval requests and disputes, still waiting', async () => {
    const first = await db.ok(admin, 'admin_alerts_since');
    check(first, AdminAlerts);
    assert.deepEqual(first.items, []);
    const since = first.serverTime;
    await db.advanceHours(0.1);
    const claim = (await db.ok({ uid: dist }, 'create_claim', { points: 250, invoice: { name: 'i.pdf', mimeType: 'application/pdf', path: `invoices/${dist}/i.pdf` } })).id;
    const applicant = await db.authUser('applicant@example.com');
    const { applicationId } = await db.ok({ uid: applicant }, 'register_distributor', {
      name: 'Priya', mobile: '9000000417', username: 'priya', city: 'Howrah', state: 'West Bengal', pincode: '711101',
      companyName: 'Das Traders', gstin: '19AAFCD0417K1Z3', address: 'GT Road', serviceAreas: ['Howrah'],
    });
    const newDealer = await db.authUser('newdealer@example.com');
    await db.ok({ uid: newDealer }, 'register_dealer', {
      name: 'Owner', mobile: '9000000418', username: 'new.dealer', shopName: 'New Shop', address: 'A', city: 'Howrah',
      state: 'West Bengal', pincode: '711101', distributorId: 'DS-0417',
    });
    await db.ok(admin, 'admin_set_flag', { key: 'electrician_dealer_approval', enabled: true });
    const newEl = await db.authUser('newel@example.com');
    await db.ok({ uid: newEl }, 'register_electrician', {
      name: 'New Electrician', mobile: '9000000419', username: 'new.el', city: 'Kolkata', state: 'West Bengal', pincode: '700001', dealerId: 'DL-2231',
    });
    await db.grant(el, 300);
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 150 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    await db.advanceHours(0.01);
    await db.ok({ uid: el }, 'report_cash_not_received', { id: r.id });

    const feed = await db.ok(admin, 'admin_alerts_since', { since });
    check(feed, AdminAlerts);
    assert.deepEqual(feed.items.map((x: any) => x.type).sort(), ['APPLICATION', 'CLAIM', 'DEALER_REQUEST', 'DISPUTE', 'ELECTRICIAN_REQUEST']);
    assert.equal(feed.items[0].type, 'DISPUTE'); // newest first
    const byType = Object.fromEntries(feed.items.map((x: any) => [x.type, x]));
    assert.deepEqual([byType.CLAIM.id, byType.CLAIM.who, byType.CLAIM.points], [claim, 'PQR Distributors (DS-0417)', 250]);
    assert.equal(byType.APPLICATION.id, applicationId);
    assert.match(byType.DEALER_REQUEST.detail, /^Distributor: PQR Distributors \(DS-0417\)$/);
    assert.match(byType.ELECTRICIAN_REQUEST.detail, /^Dealer: ABC Electricals \(DL-2231\)$/);
    assert.deepEqual([byType.DISPUTE.id, byType.DISPUTE.who, byType.DISPUTE.detail], [r.id, 'Nabil Ahmed (EL-10245)', 'With ABC Electricals (DL-2231) · ₹150']);
    assert.ok(feed.counts.claims >= 1 && feed.counts.disputes === 1 && feed.counts.dealerRequests === 1 && feed.counts.electricianRequests === 1);
    // Once handled, it's no longer new.
    await db.ok(admin, 'admin_review_claim', { id: claim });
    await db.ok(admin, 'admin_resolve_dispute', { id: r.id, to: 'REDEEMER' });
    const later = await db.ok(admin, 'admin_alerts_since', { since });
    assert.deepEqual(later.items.map((x: any) => x.type).sort(), ['APPLICATION', 'DEALER_REQUEST', 'ELECTRICIAN_REQUEST']);
    assert.deepEqual(await db.one(`select access, per_min, per_day, audit from app.api_ops where op = 'admin_alerts_since'`), { access: 'admin', per_min: 6, per_day: 5000, audit: false });
    assert.equal((await db.api({ uid: dist }, 'admin_alerts_since')).error?.code, 'UNAUTHENTICATED');
    await db.ok(admin, 'admin_set_flag', { key: 'electrician_dealer_approval', enabled: false });
  });

  test('transactions: every points movement, by kind, role, date and search, paged', async () => {
    await db.setClock('2026-12-17T08:00:00Z');
    const { codes, boxCodes } = await db.batch('P-101', 2);
    await db.ok({ uid: el }, 'claim_product_points', { qrId: codes[0] });
    await db.ok({ uid: dealer }, 'claim_box_points', { qrId: boxCodes[0] });
    await db.grant(el, 500);
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 120 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'DECLINE' });

    const all = await db.ok(admin, 'admin_list_transactions');
    check(all, pageOf(Transaction));
    const times = all.items.map((t: any) => t.createdAt);
    assert.deepEqual(times, [...times].sort().reverse());
    assert.ok(!all.items.some((t: any) => t.type === 'REDEEM_CANCELLED')); // the dealer's struck memo moves nothing
    const kinds = async (args: object) => (await db.ok(admin, 'admin_list_transactions', args)).items;
    const scans = await kinds({ type: 'PRODUCT_SCAN', from: '2026-12-17T07:00:00Z' });
    assert.deepEqual(scans.map((t: any) => [t.user.uid, t.points, t.refId]), [[el, 25, codes[0]]]);
    const boxes = await kinds({ type: 'BOX_SCAN' });
    assert.deepEqual(boxes.map((t: any) => [t.user.publicId, t.points]), [['DL-2231', 10]]);
    const cash = await kinds({ type: 'CASH_REDEMPTION', search: r.id.toLowerCase() });
    assert.deepEqual(cash.map((t: any) => [t.user.uid, t.points, t.struck]), [[el, -120, true]]);
    const resolved = await kinds({ type: 'DISPUTE_RESOLUTION' });
    assert.ok(resolved.length >= 1 && resolved.every((t: any) => t.refType === 'REDEMPTION'));
    const claims = await kinds({ type: 'CLAIM', role: 'DISTRIBUTOR' });
    assert.ok(claims.length >= 1 && claims.every((t: any) => t.user.role === 'DISTRIBUTOR' && t.kind === 'CLAIM'));
    assert.deepEqual(await kinds({ role: 'DEALER', to: '2026-12-17T07:59:59Z', from: '2026-12-17T07:00:00Z' }), []);
    assert.ok((await kinds({ search: 'abc elec' })).every((t: any) => t.user.uid === dealer));
    for (const args of [{ type: 'GIFT' }, { role: 'ADMIN' }, { from: 'soon' }, { search: 'x'.repeat(61) }, { cursor: 'nope' }]) {
      assert.equal((await db.api(admin, 'admin_list_transactions', args)).error?.code, 'VALIDATION', JSON.stringify(args));
    }
    // Paged by time, then id.
    await db.sql(`insert into app.ledger (id, uid, type, points, title, subtitle, status, icon, ref_type, created_at)
                  select 'led_bulk_' || lpad(g::text, 3, '0'), $1, 'BONUS', 5, 'Bonus', 'Bulk', 'credited', 'earn', 'OFFER',
                         timestamptz '2026-06-01T00:00:00Z' + make_interval(mins => g / 3)
                  from generate_series(1, 60) g`, [el]);
    await db.sql(`update app.wallets set available = available + 300 where uid = $1`, [el]);
    const p1 = await db.ok(admin, 'admin_list_transactions', { type: 'BONUS' });
    const p2 = await db.ok(admin, 'admin_list_transactions', { type: 'BONUS', cursor: p1.nextCursor });
    const expected = (await db.sql(`select id from app.ledger where type = 'BONUS' order by created_at desc, id desc`)).map((x) => x.id);
    assert.deepEqual([...p1.items, ...p2.items].map((t: any) => t.id), expected);
    assert.equal(p2.nextCursor, null);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('users: a distributor’s dealer count in the list, and his dealers on his page', async () => {
    const row = (await db.ok(admin, 'admin_list_users', { role: 'DISTRIBUTOR' })).items.find((u: any) => u.uid === dist);
    assert.equal(row.dealerCount, 2); // ABC and the paused shop; not the one still waiting
    assert.equal((await db.ok(admin, 'admin_list_users', { role: 'DEALER' })).items[0].dealerCount, undefined);
    const page = await db.ok(admin, 'admin_get_user', { uid: dist });
    const shops = page.dealers.map((d: any) => [d.businessName, d.status]);
    assert.deepEqual(shops.filter(([s]: string[]) => ['ABC Electricals', 'Paused Shop', 'Waiting Shop'].includes(s)), [
      ['ABC Electricals', 'ACTIVE'], ['Paused Shop', 'BLOCKED'], ['Waiting Shop', 'PENDING_APPROVAL'],
    ]);
    const abc = page.dealers.find((d: any) => d.uid === dealer);
    assert.deepEqual(Object.keys(abc).sort(), ['available', 'businessName', 'city', 'mobile', 'name', 'publicId', 'status', 'uid']);
    assert.equal((await db.ok(admin, 'admin_get_user', { uid: dealer })).dealers, undefined);
  });

  test('QR batches: an On/Off switch, and what each label shows', async () => {
    const b = await db.ok(admin, 'admin_generate_qr_batch', { productId: 'P-101', count: 2 });
    assert.deepEqual([b.active, b.productName, b.series], [true, '6A 1-Way Switch', 'Regular']);
    assert.deepEqual(b.label, {
      productCode: 'P-101',
      product: { kind: 'PRODUCT', audience: 'ELECTRICIAN', audienceLabel: 'Electrician', points: 25, caption: 'Electrician / 25 pts' },
      box: { kind: 'BOX', audience: 'DEALER', audienceLabel: 'Dealer', points: 10, caption: 'Dealer / 10 pts' },
    });
    // A product that doesn't earn has no points on its label.
    const plate = await db.ok(admin, 'admin_generate_qr_batch', { productId: 'P-701', count: 1 });
    assert.deepEqual([plate.label.product.points, plate.label.product.caption, plate.label.box.caption], [null, 'Electrician', 'Dealer']);

    await db.ok({ uid: el }, 'claim_product_points', { qrId: b.codes[0] });
    const off = await db.ok(admin, 'admin_set_qr_batch_active', { batchId: b.batchId.toLowerCase(), active: false });
    assert.deepEqual([off.active, off.voided], [false, true]);
    const refused = (await db.api({ uid: el }, 'verify_product_code', { code: b.codes[1] })).error;
    assert.deepEqual([refused?.code, refused?.meta.reason], ['INVALID', 'VOID']);
    assert.equal((await db.api({ uid: dealer }, 'verify_box_code', { code: b.boxCodes[1] })).error?.meta.reason, 'VOID');
    const row = (await db.ok(admin, 'admin_list_qr_batches', { productId: 'P-101' })).items.find((x: any) => x.batchId === b.batchId);
    assert.deepEqual([row.active, row.voided, row.used], [false, true, 1]);

    const on = await db.ok(admin, 'admin_set_qr_batch_active', { batchId: b.batchId, active: true });
    assert.deepEqual([on.active, on.voided], [true, false]);
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: b.codes[1] })).credited, 25);
    // Codes scanned before stay scanned.
    assert.equal((await db.api({ uid: el }, 'claim_product_points', { qrId: b.codes[0] })).error?.code, 'ALREADY_USED');
    // The old Void still works, as Off.
    assert.equal((await db.ok(admin, 'admin_void_qr_batch', { batchId: b.batchId })).active, false);
    await db.ok(admin, 'admin_set_qr_batch_active', { batchId: b.batchId, active: true });

    assert.equal((await db.api(admin, 'admin_set_qr_batch_active', { batchId: b.batchId, active: 'yes' })).error?.meta.field, 'active');
    assert.equal((await db.api(admin, 'admin_set_qr_batch_active', { batchId: 'B-000000', active: true })).error?.code, 'NOT_FOUND');
    const log = await db.sql(`select args, outcome from app.admin_audit where op = 'admin_set_qr_batch_active' order by id`);
    assert.deepEqual(log.map((x) => x.outcome), ['ok', 'ok', 'ok', 'VALIDATION', 'NOT_FOUND']);
    void n;
  });
});
