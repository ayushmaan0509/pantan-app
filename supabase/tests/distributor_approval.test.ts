/**
 * A new dealer waits for approval (ADR-0014 §2), browsing as a guest meanwhile, and the server
 * enforces it. Since ADR-0025 Pantan's admin approves him, not his distributor:
 * dealer_approval_admin.test.ts covers that change; this file keeps the rest of ADR-0014 §2.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check, Party, PartnerSummary, pageOf } from './shape.ts';

const STATUS = 'PENDING|APPROVED|REJECTED|CANCELLED';
const MyRequest = {
  requestId: 'string', status: STATUS, distributor: PartnerSummary, requestedAt: 'iso',
  'decidedAt?': 'iso', 'rejectReason?': 'string', requestsLeftToday: 'int',
};
const AdminDealerRequestRow = {
  requestId: 'string', status: STATUS, requestedAt: 'iso', 'decidedAt?': 'iso', 'decidedBy?': 'string', 'rejectReason?': 'string',
  dealer: { ...Party, 'email?': 'string', 'address?': 'string', 'state?': 'string', 'pincode?': 'string', 'gstin?': 'string' },
  distributor: Party,
};
const GUEST_LOCK = {
  code: 'NOT_ACTIVE', message: "Pantan hasn't approved your account yet.", meta: { reason: 'AWAITING_DISTRIBUTOR_APPROVAL' },
};

describe('distributor approval of dealers (ADR-0014 §2)', () => {
  const NOW = '2026-12-17T06:00:00.000Z'; // 11:30 in India
  let db: TestDb;
  let admin: Caller;
  let pqr: string;
  let xyz: string;
  let n = 0;

  /** A dealer signing up through the app with the given distributor ID. */
  const signup = async (distributorId?: string) => {
    const k = ++n;
    const uid = await db.authUser(`dl${k}@example.com`);
    const r = await db.api({ uid }, 'register_dealer', {
      name: `Owner ${k}`, mobile: `96100000${String(k).padStart(2, '0')}`, username: `dl.${k}`, shopName: `Shop ${k}`,
      address: 'MG Road', city: 'Howrah', state: 'West Bengal', pincode: '711101',
      ...(distributorId === undefined ? {} : { distributorId }),
    });
    return { uid, r };
  };
  const pending = async (distributorId = 'DS-0417') => {
    const { uid, r } = await signup(distributorId);
    assert.equal(r.error, undefined, JSON.stringify(r.error));
    return { uid, publicId: r.data.publicId as string };
  };
  /** The dealer's waiting request in Pantan's queue (ADR-0025), optionally only for one distributor. */
  const requestOf = async (dealer: string, distributorId?: string) =>
    (await db.ok(admin, 'admin_list_dealer_requests', distributorId ? { distributorId } : {})).items.find((r: any) => r.dealer.uid === dealer);

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    await db.setClock(NOW);
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    pqr = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', name: 'Sanjay Bose', business: 'PQR Distributors' });
    xyz = await db.user('DISTRIBUTOR', { publicId: 'DS-0999', username: 'xyz', business: 'XYZ Distributors' });
    await db.user('DISTRIBUTOR', { publicId: 'DS-0500', username: 'paused.dist', business: 'Paused Traders', status: 'BLOCKED' });
    await db.user('DISTRIBUTOR', { publicId: 'DS-0501', username: 'closed.dist', business: 'Closed Traders', status: 'TERMINATED' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('the flag starts on, sits in the feature switches, and the limits are settings', async () => {
    const flag = (await db.ok(admin, 'admin_list_flags')).find((f: any) => f.key === 'dealer_distributor_approval');
    assert.deepEqual([flag.enabled, flag.label], [true, 'Pantan approves new dealers']);
    const s = await db.sql(`select key, value from app.settings where key in ('dealer_requests_per_day', 'distributor_pending_requests_max') order by key`);
    assert.deepEqual(s, [{ key: 'dealer_requests_per_day', value: 3 }, { key: 'distributor_pending_requests_max', value: 100 }]);
  });

  test('lookup_distributor and sign-up refuse a distributor who is pending, paused or closed', async () => {
    check(await db.ok({}, 'lookup_distributor', { distributorId: 'PANTAN:S:DS-0417' }), PartnerSummary);
    for (const [id, reason] of [['DS-0500', 'PAUSED'], ['DS-0501', 'TERMINATED']]) {
      const e = (await db.api({}, 'lookup_distributor', { distributorId: id })).error;
      assert.deepEqual([e?.code, e?.meta.reason], ['NOT_ACTIVE', reason], id);
      assert.equal((await signup(id)).r.error?.code, 'NOT_ACTIVE', id);
    }
    assert.equal((await db.api({}, 'lookup_distributor', { distributorId: 'DS-9999' })).error?.code, 'NOT_FOUND');
    assert.equal((await signup('DL-2231')).r.error?.code, 'NOT_FOUND');
    assert.equal((await signup()).r.error?.meta.field, 'distributorId');
  });

  test('sign-up starts pending, linked to the distributor, with a request waiting for Pantan', async () => {
    const { uid, r } = await signup('ds0417');
    assert.equal(r.data.status, 'PENDING_APPROVAL');
    assert.match(r.data.publicId, /^DL-\d{4}$/);
    // He has a session: the app shows him around as a guest.
    assert.deepEqual(await db.ok({ uid }, 'get_session'), r.data);
    assert.equal((await db.ok({ uid }, 'get_me')).linkedDistributor.publicId, 'DS-0417');
    const mine = await db.ok({ uid }, 'get_my_distributor_request');
    check(mine, MyRequest);
    assert.deepEqual([mine.status, mine.distributor.name, mine.requestedAt, mine.requestsLeftToday], ['PENDING', 'PQR Distributors', NOW, 2]);
    const queued = await requestOf(uid);
    assert.deepEqual([queued?.requestId, queued?.distributor.publicId], [mine.requestId, 'DS-0417']);
    // ADR-0025: the distributor isn't asked.
    assert.deepEqual(await db.ok({ uid: pqr }, 'get_notifications'), []);
    // The sign-in Edge Function sees him as pending, with his session.
    const look = (await db.asService(`select public.svc_sign_in_lookup($1, '198.51.100.5') as r`, [`dl.${n}`]))[0].r;
    assert.deepEqual([look.data.role, look.data.status, look.data.session.status], ['DEALER', 'PENDING_APPROVAL', 'PENDING_APPROVAL']);
  });

  test('guest mode: content and his own profile work; boxes, cash, redeeming and approvals are locked', async () => {
    const { uid, publicId } = await pending();
    const me = { uid };
    for (const [op, args] of [
      ['get_session', {}], ['get_me', {}], ['update_profile', { language: 'hi' }], ['get_notifications', {}],
      ['mark_all_notifications_read', {}], ['get_my_distributor_request', {}], ['get_alerts_since', {}],
      ['get_categories', {}], ['get_products', { category: 'switches' }], ['get_offers', {}], ['get_brochures', {}],
    ] as [string, object][]) {
      const r = await db.api(me, op, args);
      assert.equal(r.error, undefined, `${op}: ${JSON.stringify(r.error)}`);
    }
    const locked = (await db.sql<{ op: string }>(`select op from app.api_ops where access = 'user' order by op`)).map((r) => r.op);
    for (const op of ['verify_box_code', 'claim_box_points', 'list_electrician_requests', 'approve_electrician', 'create_redemption',
      'list_incoming_redemptions', 'answer_redemption', 'get_wallet']) {
      assert.ok(locked.includes(op), op);
    }
    for (const op of locked) assert.deepEqual((await db.api(me, op, {})).error, GUEST_LOCK, op);
    // The electrician's guest operations are an electrician's.
    assert.equal((await db.api(me, 'get_my_dealer_request')).error?.code, 'WRONG_ROLE');
    // Electricians can't name him at sign-up, nor change to him.
    const e = (await db.api({}, 'lookup_dealer', { dealerId: publicId })).error;
    assert.deepEqual([e?.code, e?.meta.reason], ['NOT_ACTIVE', 'PENDING_APPROVAL']);
  });

  test('Pantan approves: the dealer is active and told; who approved is kept', async () => {
    const { uid } = await pending();
    const req = await requestOf(uid);
    assert.deepEqual([req.status, req.dealer.businessName, req.dealer.city, req.dealer.pincode], ['PENDING', `Shop ${n}`, 'Howrah', '711101']);
    // The distributor can't decide it (ADR-0025); the dealer can't either.
    assert.equal((await db.api({ uid: pqr }, 'approve_dealer', { requestId: req.requestId })).error?.meta.reason, 'PANTAN_APPROVES');
    assert.equal((await db.api({ uid }, 'admin_approve_dealer', { requestId: req.requestId })).error?.code, 'UNAUTHENTICATED');

    await db.advanceHours(1);
    const done = await db.ok(admin, 'admin_approve_dealer', { requestId: req.requestId.toLowerCase() });
    check(done, AdminDealerRequestRow);
    assert.deepEqual([done.status, done.decidedAt], ['APPROVED', '2026-12-17T07:00:00.000Z']);
    assert.equal((await db.ok({ uid }, 'get_session')).status, 'ACTIVE');
    await db.ok({ uid }, 'get_wallet');
    await db.ok({ uid }, 'list_electrician_requests');
    const note = (await db.ok({ uid }, 'get_notifications'))[0];
    assert.deepEqual([note.type, note.title, note.deepLink], ['DEALER_APPROVED', "You're approved", { screen: 'Main' }]);
    assert.equal((await db.one(`select decided_by from app.dealer_requests where id = $1`, [req.requestId])).decided_by, 'ops@pantan.example');
    // Deciding twice is refused; the Approved tab lists it.
    assert.equal((await db.api(admin, 'admin_reject_dealer', { requestId: req.requestId })).error?.code, 'INVALID_STATE');
    const approved = await db.ok(admin, 'admin_list_dealer_requests', { status: 'APPROVED' });
    assert.equal(approved.items[0].requestId, req.requestId);
    assert.equal((await db.api(admin, 'admin_list_dealer_requests', { status: 'ALL' })).error?.code, 'VALIDATION');
  });

  test('rejected, he picks another distributor; three requests a day', async () => {
    const { uid } = await pending();
    const req = await requestOf(uid);
    const reason = 'We only supply Kolkata shops.';
    assert.equal((await db.api(admin, 'admin_reject_dealer', { requestId: req.requestId, reason: 'x'.repeat(301) })).error?.meta.field, 'reason');
    const r = await db.ok(admin, 'admin_reject_dealer', { requestId: req.requestId, reason });
    assert.deepEqual([r.status, r.rejectReason], ['REJECTED', reason]);
    const note = (await db.ok({ uid }, 'get_notifications'))[0];
    assert.deepEqual([note.type, note.body],
      ['DEALER_REJECTED', `Pantan didn't approve your dealer account. Reason: ${reason} You can choose a distributor and send a new request.`]);
    const mine = await db.ok({ uid }, 'get_my_distributor_request');
    assert.deepEqual([mine.status, mine.rejectReason], ['REJECTED', reason]);
    assert.equal((await db.ok({ uid }, 'get_session')).status, 'PENDING_APPROVAL');

    const moved = await db.ok({ uid }, 'change_distributor', { distributorId: 'PANTAN:S:DS-0999' });
    check(moved, MyRequest);
    assert.deepEqual([moved.status, moved.distributor.publicId, moved.requestsLeftToday], ['PENDING', 'DS-0999', 1]);
    assert.equal((await db.ok({ uid }, 'get_me')).linkedDistributor.publicId, 'DS-0999');
    assert.equal((await db.api({ uid }, 'change_distributor', { distributorId: 'DS-0999' })).error?.code, 'INVALID_STATE');
    assert.equal((await db.api({ uid }, 'change_distributor', { distributorId: 'DS-0500' })).error?.code, 'NOT_ACTIVE');
    // His request naming XYZ is gone from the queue; the latest one replaced the old.
    await db.ok({ uid }, 'change_distributor', { distributorId: 'DS-0417' });
    assert.equal((await requestOf(uid, 'DS-0999')), undefined);
    assert.equal((await requestOf(uid, 'DS-0417'))?.status, 'PENDING');
    assert.equal((await db.one(`select status from app.dealer_requests where dealer_uid = $1 and distributor_uid = $2`, [uid, xyz])).status, 'CANCELLED');
    const limit = (await db.api({ uid }, 'change_distributor', { distributorId: 'DS-0999' })).error;
    assert.deepEqual([limit?.code, limit?.meta.reason, limit?.meta.limit], ['LIMIT_REACHED', 'REQUESTS_PER_DAY', 3]);
    // Tomorrow (in India) he can send again.
    await db.setClock('2026-12-17T19:00:00Z');
    assert.equal((await db.ok({ uid }, 'change_distributor', { distributorId: 'DS-0999' })).requestsLeftToday, 2);
  });

  test('a distributor can have only so many dealers waiting', async () => {
    await db.sql(`update app.settings set value = '1' where key = 'distributor_pending_requests_max'`);
    try {
      const busy = await db.user('DISTRIBUTOR', { publicId: 'DS-0601', username: 'busy', business: 'Busy Traders' });
      await pending('DS-0601');
      const full = (await signup('DS-0601')).r.error;
      assert.deepEqual([full?.code, full?.meta.reason], ['LIMIT_REACHED', 'DISTRIBUTOR_PENDING']);
      void busy;
    } finally {
      await db.sql(`update app.settings set value = '100' where key = 'distributor_pending_requests_max'`);
    }
  });

  test('the admin lists every request, and approves or rejects, logged', async () => {
    const a = await pending();
    const b = await pending('DS-0999');
    const page = await db.ok(admin, 'admin_list_dealer_requests');
    check(page, pageOf(AdminDealerRequestRow));
    const ids = page.items.map((r: any) => r.dealer.uid);
    assert.ok(ids.includes(a.uid) && ids.includes(b.uid));
    // Oldest first; filtered to one distributor.
    const times = page.items.map((r: any) => r.requestedAt);
    assert.deepEqual(times, [...times].sort());
    const onlyXyz = await db.ok(admin, 'admin_list_dealer_requests', { distributorId: 'ds0999' });
    assert.ok(onlyXyz.items.every((r: any) => r.distributor.publicId === 'DS-0999'));
    assert.deepEqual(await db.ok(admin, 'admin_list_dealer_requests', { distributorId: 'DS-9999' }), { items: [], nextCursor: null });

    const ra = page.items.find((r: any) => r.dealer.uid === a.uid);
    const rb = page.items.find((r: any) => r.dealer.uid === b.uid);
    const ok = await db.ok(admin, 'admin_approve_dealer', { requestId: ra.requestId });
    check(ok, AdminDealerRequestRow);
    assert.deepEqual([ok.status, ok.decidedBy], ['APPROVED', 'ops@pantan.example']);
    assert.equal((await db.ok({ uid: a.uid }, 'get_session')).status, 'ACTIVE');
    const no = await db.ok(admin, 'admin_reject_dealer', { requestId: rb.requestId, reason: 'Duplicate shop.' });
    assert.deepEqual([no.status, no.rejectReason], ['REJECTED', 'Duplicate shop.']);
    assert.ok((await db.ok(admin, 'admin_list_dealer_requests', { status: 'APPROVED' })).items.some((r: any) => r.requestId === ra.requestId));
    const log = await db.sql(`select op, outcome from app.admin_audit
                              where op in ('admin_approve_dealer', 'admin_reject_dealer') and args ->> 'requestId' in ($1, $2) order by id`,
                             [ra.requestId, rb.requestId]);
    assert.deepEqual(log, [{ op: 'admin_approve_dealer', outcome: 'ok' }, { op: 'admin_reject_dealer', outcome: 'ok' }]);
    assert.equal((await db.ok(admin, 'admin_dashboard')).dealerRequestsPending,
      (await db.one(`select count(*)::int as n from app.dealer_requests where status = 'PENDING'`)).n);
  });

  test('with the flag off, a new dealer is active at once, with no request', async () => {
    await db.ok(admin, 'admin_set_flag', { key: 'dealer_distributor_approval', enabled: false });
    try {
      const { uid, r } = await signup('DS-0417');
      assert.equal(r.data.status, 'ACTIVE');
      await db.ok({ uid }, 'get_wallet');
      assert.equal(await db.ok({ uid }, 'get_my_distributor_request'), null);
      assert.equal((await db.ok({ uid }, 'get_me')).linkedDistributor.publicId, 'DS-0417');
    } finally {
      await db.ok(admin, 'admin_set_flag', { key: 'dealer_distributor_approval', enabled: true });
    }
  });

  test('the new operations have their limits', async () => {
    const rows = await db.sql(`select op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit from app.api_ops
                               where op in ('get_my_distributor_request', 'change_distributor', 'list_dealer_requests', 'approve_dealer',
                                            'reject_dealer', 'admin_list_dealer_requests', 'admin_approve_dealer', 'admin_reject_dealer',
                                            'register_dealer') order by op`);
    assert.deepEqual(rows.map((r) => [r.op, r.access, r.roles, r.per_min, r.per_day, r.fail_codes, r.fail_per_hour, r.audit]), [
      ['admin_approve_dealer', 'admin', null, 60, 2000, null, null, true],
      ['admin_list_dealer_requests', 'admin', null, 60, 3000, null, null, false],
      ['admin_reject_dealer', 'admin', null, 60, 2000, null, null, true],
      ['approve_dealer', 'user', ['DISTRIBUTOR'], 30, 300, null, null, false],
      ['change_distributor', 'guest', ['DEALER'], 5, 20, ['NOT_FOUND', 'NOT_ACTIVE'], 20, false],
      ['get_my_distributor_request', 'guest', ['DEALER'], 30, 1000, null, null, false],
      ['list_dealer_requests', 'user', ['DISTRIBUTOR'], 30, 1000, null, null, false],
      ['register_dealer', 'signup', null, 5, 20, ['NOT_FOUND', 'NOT_ACTIVE'], 20, false],
      ['reject_dealer', 'user', ['DISTRIBUTOR'], 30, 300, null, null, false],
    ]);
  });
});
