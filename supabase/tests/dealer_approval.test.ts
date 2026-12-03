/**
 * A dealer approves each new electrician (ADR-0013 §2), who browses as a guest meanwhile, with the
 * lock enforced by the server (§3).
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check, Party, PartnerSummary, pageOf } from './shape.ts';

const MyRequest = {
  requestId: 'string', status: 'PENDING|APPROVED|REJECTED|CANCELLED', dealer: PartnerSummary, requestedAt: 'iso',
  'decidedAt?': 'iso', 'rejectReason?': 'string', requestsLeftToday: 'int',
};
const DealerRequest = {
  requestId: 'string', status: 'PENDING|APPROVED|REJECTED|CANCELLED',
  electrician: { uid: 'string', publicId: 'string', name: 'string', mobile: 'string', city: 'string', state: 'string', pincode: 'string' },
  requestedAt: 'iso', 'decidedAt?': 'iso', 'rejectReason?': 'string',
};
const AdminRequestRow = {
  requestId: 'string', status: 'PENDING|APPROVED|REJECTED|CANCELLED', requestedAt: 'iso', 'decidedAt?': 'iso',
  'decidedBy?': 'string', 'rejectReason?': 'string', electrician: Party, dealer: Party,
};

describe('dealer approval of electricians (ADR-0013)', () => {
  const NOW = '2026-12-01T06:00:00.000Z'; // 11:30 in India
  let db: TestDb;
  let admin: Caller;
  let dist: string;
  let abc: string;
  let xyz: string;
  let n = 0;

  /** An electrician signing up through the app with the given dealer ID. */
  const signup = async (dealerId?: string, extra: object = {}) => {
    const k = ++n;
    const uid = await db.authUser(`el${k}@example.com`);
    const r = await db.api({ uid }, 'register_electrician', {
      name: `Electrician ${k}`, mobile: `97000000${String(k).padStart(2, '0')}`, username: `el.${k}`,
      city: 'Kolkata', state: 'West Bengal', pincode: '700001', language: 'en',
      ...(dealerId === undefined ? {} : { dealerId }), ...extra,
    });
    return { uid, r };
  };
  const pending = async (dealerId = 'DL-2231') => {
    const { uid, r } = await signup(dealerId);
    assert.equal(r.error, undefined, JSON.stringify(r.error));
    return uid;
  };

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    await db.setClock(NOW);
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', business: 'PQR Distributors' });
    abc = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', name: 'Amit Shaw', business: 'ABC Electricals', linkedTo: dist });
    xyz = await db.user('DEALER', { publicId: 'DL-2232', username: 'xyz', name: 'Ravi Sen', business: 'XYZ Electricals', linkedTo: dist });
    await db.user('DEALER', { publicId: 'DL-2233', username: 'closed', business: 'Closed Shop', linkedTo: dist, status: 'BLOCKED' });
    // Dealer approval starts off (so the released app keeps signing people up); Pantan's admin
    // switches it on once the app with the dealer step ships.
    await db.ok(admin, 'admin_set_flag', { key: 'electrician_dealer_approval', enabled: true });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('lookup_dealer shows the shop to confirm, typed or scanned', async () => {
    const d = await db.ok({}, 'lookup_dealer', { dealerId: 'dl2231' });
    check(d, PartnerSummary);
    assert.deepEqual([d.publicId, d.name, d.ownerName], ['DL-2231', 'ABC Electricals', 'Amit Shaw']);
    assert.equal((await db.ok({}, 'lookup_dealer', { dealerId: 'PANTAN:D:DL-2232' })).name, 'XYZ Electricals');
    assert.equal((await db.api({}, 'lookup_dealer', { dealerId: 'DL-9999' })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api({}, 'lookup_dealer', { dealerId: 'DS-0417' })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api({}, 'lookup_dealer', { dealerId: 'DL-2233' })).error?.code, 'NOT_ACTIVE');
    assert.equal((await db.api({}, 'lookup_dealer', {})).error?.meta.field, 'dealerId');
  });

  test('sign-up names an active dealer, and starts pending with a request to him', async () => {
    assert.equal((await signup()).r.error?.meta.field, 'dealerId');
    assert.equal((await signup('DL-9999')).r.error?.code, 'NOT_FOUND');
    assert.equal((await signup('DL-2233')).r.error?.code, 'NOT_ACTIVE');
    const { uid, r } = await signup('PANTAN:D:DL-2231');
    assert.equal(r.data.status, 'PENDING_APPROVAL');
    assert.match(r.data.publicId, /^PAN-1\d{4}$/);
    // He has a session: the app shows him around as a guest.
    assert.deepEqual(await db.ok({ uid }, 'get_session'), r.data);
    const mine = await db.ok({ uid }, 'get_my_dealer_request');
    check(mine, MyRequest);
    assert.deepEqual([mine.status, mine.dealer.name, mine.requestedAt, mine.requestsLeftToday], ['PENDING', 'ABC Electricals', NOW, 2]);
    const note = (await db.ok({ uid: abc }, 'get_notifications'))[0];
    assert.deepEqual([note.type, note.title, note.deepLink], ['ELECTRICIAN_REQUEST', 'New Electrician', { screen: 'DealerElectricians' }]);
    assert.match(note.body, /^Electrician \d+ \(PAN-1\d{4}\) wants to join/);
    // The sign-in Edge Function sees him as pending, with his session.
    const look = (await db.asService(`select public.svc_sign_in_lookup($1, '198.51.100.5') as r`, [`el.${n}`]))[0].r;
    assert.deepEqual([look.data.status, look.data.session.status], ['PENDING_APPROVAL', 'PENDING_APPROVAL']);
  });

  test('guest mode: content and his own profile work; everything else is NOT_ACTIVE', async () => {
    const uid = await pending();
    const me = { uid };
    for (const [op, args] of [
      ['get_session', {}], ['get_me', {}], ['update_profile', { language: 'hi' }], ['get_notifications', {}],
      ['mark_all_notifications_read', {}], ['get_my_dealer_request', {}], ['get_categories', {}],
      ['get_products', { category: 'switches' }], ['get_product', { id: 'P-101' }], ['get_offers', {}],
      ['get_home_banners', {}], ['get_brochures', {}], ['get_downloads', {}], ['get_faqs', {}], ['get_app_config', {}],
    ] as [string, object][]) {
      const r = await db.api(me, op, args);
      assert.equal(r.error, undefined, `${op}: ${JSON.stringify(r.error)}`);
    }
    // Every other signed-in operation, whatever its role.
    const locked = (await db.sql<{ op: string }>(`select op from app.api_ops where access = 'user' order by op`)).map((r) => r.op);
    assert.ok(locked.includes('get_wallet') && locked.includes('verify_product_code') && locked.includes('create_redemption'));
    for (const op of locked) {
      assert.deepEqual((await db.api(me, op, {})).error, {
        code: 'NOT_ACTIVE', message: 'Your dealer hasn\'t approved your account yet.', meta: { reason: 'AWAITING_DEALER_APPROVAL' },
      }, op);
    }
    // A pending distributor is still simply signed out of them, as before.
    const ap = await db.authUser('applicant@example.com');
    await db.ok({ uid: ap }, 'register_distributor', {
      name: 'Priya', mobile: '9000000417', username: 'priya', city: 'Howrah', state: 'West Bengal', pincode: '711101',
      companyName: 'Das Traders', gstin: '19AAFCD0417K1Z3', address: 'GT Road', serviceAreas: ['Howrah'],
    });
    assert.equal((await db.api({ uid: ap }, 'get_wallet')).error?.code, 'UNAUTHENTICATED');
    assert.equal((await db.api({ uid: ap }, 'get_me')).error?.code, 'UNAUTHENTICATED');
    assert.equal(await db.ok({ uid: ap }, 'get_session'), null);
  });

  test('the dealer approves: the electrician is active and notified, and who approved him is kept', async () => {
    const uid = await pending();
    const list = await db.ok({ uid: abc }, 'list_electrician_requests');
    for (const r of list) check(r, DealerRequest);
    const req = list.find((r: any) => r.electrician.uid === uid);
    assert.deepEqual([req.status, req.electrician.city, req.electrician.pincode], ['PENDING', 'Kolkata', '700001']);
    // Another dealer can't decide it.
    assert.equal((await db.api({ uid: xyz }, 'approve_electrician', { requestId: req.requestId })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api({ uid }, 'approve_electrician', { requestId: req.requestId })).error?.code, 'NOT_ACTIVE');

    await db.advanceHours(1);
    const done = await db.ok({ uid: abc }, 'approve_electrician', { requestId: req.requestId.toLowerCase() });
    check(done, DealerRequest);
    assert.deepEqual([done.status, done.decidedAt], ['APPROVED', '2026-12-01T07:00:00.000Z']);
    assert.equal((await db.ok({ uid }, 'get_session')).status, 'ACTIVE');
    assert.equal((await db.ok({ uid }, 'get_wallet')).available, 0);
    const note = (await db.ok({ uid }, 'get_notifications'))[0];
    assert.deepEqual([note.type, note.title, note.body], ['ELECTRICIAN_APPROVED', 'You\'re approved', 'ABC Electricals approved your account. You can now scan products and earn points.']);
    assert.equal((await db.api({ uid: abc }, 'approve_electrician', { requestId: req.requestId })).error?.code, 'INVALID_STATE');
    assert.equal((await db.api({ uid }, 'change_dealer', { dealerId: 'DL-2232' })).error?.code, 'INVALID_STATE');
    const kept = await db.one(`select dealer_uid, decided_by from app.electrician_requests where id = $1`, [req.requestId]);
    assert.deepEqual(kept, { dealer_uid: abc, decided_by: 'DEALER' });
    const decided = await db.ok({ uid: abc }, 'list_electrician_requests', { status: 'DECIDED' });
    assert.equal(decided[0].requestId, req.requestId);
    assert.equal((await db.api({ uid: abc }, 'list_electrician_requests', { status: 'ALL' })).error?.code, 'VALIDATION');
  });

  test('the dealer rejects, with a reason; he picks another dealer, who approves', async () => {
    const uid = await pending();
    const { requestId } = (await db.ok({ uid }, 'get_my_dealer_request'));
    const long = await db.api({ uid: abc }, 'reject_electrician', { requestId, reason: 'x'.repeat(301) });
    assert.equal(long.error?.meta.field, 'reason');
    const r = await db.ok({ uid: abc }, 'reject_electrician', { requestId, reason: 'I don’t know him.' });
    assert.deepEqual([r.status, r.rejectReason], ['REJECTED', 'I don’t know him.']);
    // Still a guest, and he can see why.
    assert.equal((await db.ok({ uid }, 'get_session')).status, 'PENDING_APPROVAL');
    const mine = await db.ok({ uid }, 'get_my_dealer_request');
    assert.deepEqual([mine.status, mine.rejectReason], ['REJECTED', 'I don’t know him.']);
    const note = (await db.ok({ uid }, 'get_notifications'))[0];
    assert.equal(note.body, 'ABC Electricals didn\'t approve your request. Reason: I don’t know him. You can choose another dealer.');

    const next = await db.ok({ uid }, 'change_dealer', { dealerId: 'dl-2232' });
    check(next, MyRequest);
    assert.deepEqual([next.status, next.dealer.publicId], ['PENDING', 'DL-2232']);
    const theirs = (await db.ok({ uid: xyz }, 'list_electrician_requests')).find((x: any) => x.electrician.uid === uid);
    await db.ok({ uid: xyz }, 'approve_electrician', { requestId: theirs.requestId });
    assert.equal((await db.ok({ uid }, 'get_session')).status, 'ACTIVE');
    // A reject without a reason says so plainly.
    const other = await pending();
    const req2 = (await db.ok({ uid: other }, 'get_my_dealer_request')).requestId;
    assert.equal((await db.ok({ uid: abc }, 'reject_electrician', { requestId: req2 })).rejectReason, undefined);
    assert.equal((await db.ok({ uid: other }, 'get_notifications'))[0].body,
      'ABC Electricals didn\'t approve your request. You can choose another dealer.');
  });

  test('changing dealer cancels the old request; 3 requests a day, sign-up included', async () => {
    const uid = await pending('DL-2231');
    const first = (await db.ok({ uid }, 'get_my_dealer_request')).requestId;
    assert.equal((await db.api({ uid }, 'change_dealer', { dealerId: 'DL-2231' })).error?.code, 'INVALID_STATE');
    assert.equal((await db.api({ uid }, 'change_dealer', { dealerId: 'DL-0000' })).error?.code, 'NOT_FOUND');
    assert.equal((await db.ok({ uid }, 'change_dealer', { dealerId: 'DL-2232' })).requestsLeftToday, 1);
    assert.equal((await db.one(`select status from app.electrician_requests where id = $1`, [first])).status, 'CANCELLED');
    assert.ok(!(await db.ok({ uid: abc }, 'list_electrician_requests')).some((x: any) => x.requestId === first));
    assert.equal((await db.ok({ uid }, 'change_dealer', { dealerId: 'DL-2231' })).requestsLeftToday, 0);
    const over = await db.api({ uid }, 'change_dealer', { dealerId: 'DL-2232' });
    assert.deepEqual([over.error?.code, over.error?.meta], ['LIMIT_REACHED', { reason: 'REQUESTS_PER_DAY', limit: 3 }]);
    // Still waiting for the last dealer; tomorrow (IST) he can change again.
    assert.equal((await db.ok({ uid }, 'get_my_dealer_request')).dealer.publicId, 'DL-2231');
    await db.setClock('2026-12-01T18:31:00Z');
    assert.equal((await db.ok({ uid }, 'change_dealer', { dealerId: 'DL-2232' })).requestsLeftToday, 2);
    const open = await db.one(`select count(*)::int as n from app.electrician_requests where electrician_uid = $1 and status = 'PENDING'`, [uid]);
    assert.equal(open.n, 1);
  });

  test('a dealer has at most 50 requests waiting', async () => {
    await db.sql(`update app.settings set value = '2' where key = 'dealer_pending_requests_max'`);
    try {
      const busy = await db.user('DEALER', { publicId: 'DL-3000', username: 'busy', business: 'Busy Shop', linkedTo: dist });
      await pending('DL-3000');
      await pending('DL-3000');
      const { r } = await signup('DL-3000');
      assert.deepEqual([r.error?.code, r.error?.meta], ['LIMIT_REACHED', { reason: 'DEALER_PENDING', limit: 2 }]);
      // Refused sign-ups leave no profile behind.
      assert.equal((await db.one(`select count(*)::int as n from app.profiles where username = $1`, [`el.${n}`])).n, 0);
      assert.equal((await db.ok({ uid: busy }, 'list_electrician_requests')).length, 2);
    } finally {
      await db.sql(`update app.settings set value = '50' where key = 'dealer_pending_requests_max'`);
    }
  });

  test('the admin lists requests and decides for an unresponsive dealer, and it’s logged', async () => {
    const uid = await pending('DL-2232');
    const queue = await db.ok(admin, 'admin_list_electrician_requests');
    check(queue, pageOf(AdminRequestRow));
    assert.ok(queue.items.length > 0);
    const times = queue.items.map((i: any) => i.requestedAt + i.requestId);
    assert.deepEqual(times, [...times].sort()); // a queue: oldest first
    const mine = (await db.ok(admin, 'admin_list_electrician_requests', { dealerId: 'dl2232' })).items;
    assert.ok(mine.every((i: any) => i.dealer.publicId === 'DL-2232'));
    const req = mine.find((i: any) => i.electrician.uid === uid);
    assert.deepEqual((await db.ok(admin, 'admin_list_electrician_requests', { dealerId: 'DL-0000' })).items, []);
    assert.equal((await db.api(admin, 'admin_list_electrician_requests', { status: 'LOST' })).error?.code, 'VALIDATION');

    const done = await db.ok(admin, 'admin_approve_electrician', { requestId: req.requestId });
    check(done, AdminRequestRow);
    assert.deepEqual([done.status, done.decidedBy, done.dealer.publicId], ['APPROVED', 'ops@pantan.example', 'DL-2232']);
    assert.equal((await db.ok({ uid }, 'get_session')).status, 'ACTIVE');
    const other = await pending('DL-2232');
    const req2 = (await db.ok({ uid: other }, 'get_my_dealer_request')).requestId;
    assert.equal((await db.ok(admin, 'admin_reject_electrician', { requestId: req2, reason: 'Duplicate account.' })).rejectReason, 'Duplicate account.');
    const log = await db.sql(`select op, args, outcome from app.admin_audit where op like 'admin_%_electrician' order by id`);
    assert.deepEqual(log, [
      { op: 'admin_approve_electrician', args: { requestId: req.requestId }, outcome: 'ok' },
      { op: 'admin_reject_electrician', args: { requestId: req2, reason: 'Duplicate account.' }, outcome: 'ok' },
    ]);
    const approved = await db.ok(admin, 'admin_list_electrician_requests', { status: 'APPROVED' });
    assert.ok(approved.items.some((i: any) => i.requestId === req.requestId));
    for (const caller of [{ uid: abc }, { uid }, {}] as Caller[]) {
      assert.equal((await db.api(caller, 'admin_approve_electrician', { requestId: req2 })).error?.code, 'UNAUTHENTICATED');
    }
    assert.ok((await db.ok(admin, 'admin_dashboard')).electricianRequestsPending >= 1);
  });

  test('with electrician_dealer_approval off, new electricians are active at once', async () => {
    await db.sql(`update app.feature_flags set enabled = false where key = 'electrician_dealer_approval'`);
    try {
      const { uid, r } = await signup();
      assert.equal(r.data.status, 'ACTIVE');
      assert.equal(await db.ok({ uid }, 'get_my_dealer_request'), null);
      await db.ok({ uid }, 'get_wallet');
    } finally {
      await db.sql(`update app.feature_flags set enabled = true where key = 'electrician_dealer_approval'`);
    }
  });

  test('existing electricians stay active and unaffected', async () => {
    // An ID sign-up never generates (those are PAN-1xxxx, random), so it can't collide with one.
    const old = await db.user('ELECTRICIAN', { publicId: 'PAN-00999', username: 'old.timer' });
    assert.equal((await db.ok({ uid: old }, 'get_session')).status, 'ACTIVE');
    assert.equal(await db.ok({ uid: old }, 'get_my_dealer_request'), null);
    const [code] = await db.codes('P-101', 1);
    assert.equal((await db.ok({ uid: old }, 'claim_product_points', { qrId: code })).credited, 25);
    assert.equal((await db.api({ uid: old }, 'change_dealer', { dealerId: 'DL-2231' })).error?.code, 'INVALID_STATE');
  });
});
