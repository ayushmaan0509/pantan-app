/**
 * Pantan approves each new dealer, not his distributor (ADR-0025). The dealer still names his one
 * distributor at sign-up; the request waits for the admin, the distributor hears only once Pantan
 * approved, and his app's old approval operations no longer decide anything. Also: the
 * distributor's read-only "My Dealers" (list_my_dealers), and requests already waiting when the
 * migration runs.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check, Party, pageOf } from './shape.ts';

const MIGRATION = '20261225000033';

const AdminDealerRequestRow = {
  requestId: 'string', status: 'PENDING|APPROVED|REJECTED|CANCELLED', requestedAt: 'iso', 'decidedAt?': 'iso',
  'decidedBy?': 'string', 'rejectReason?': 'string',
  dealer: { ...Party, 'email?': 'string', 'address?': 'string', 'state?': 'string', 'pincode?': 'string', 'gstin?': 'string' },
  distributor: Party,
};
const MyDealer = {
  uid: 'string', publicId: 'string', name: 'string', shopName: 'string', mobile: 'string', city: 'string', 'state?': 'string',
  status: 'ACTIVE|BLOCKED', linkedAt: 'iso',
};
const PANTAN_APPROVES = { code: 'INVALID_STATE', message: 'Pantan approves new dealers now.', meta: { reason: 'PANTAN_APPROVES' } };

describe('Pantan approves new dealers (ADR-0025)', () => {
  const NOW = '2026-12-25T06:00:00.000Z'; // 11:30 in India
  let db: TestDb;
  let admin: Caller;
  let pqr: string;
  let xyz: string;
  let n = 0;

  /** A dealer signing up through the app, naming a distributor. */
  const pending = async (distributorId = 'DS-0417', gstin?: string) => {
    const k = ++n;
    const uid = await db.authUser(`dl${k}@example.com`);
    const r = await db.api({ uid }, 'register_dealer', {
      name: `Owner ${k}`, mobile: `96200000${String(k).padStart(2, '0')}`, username: `dl.${k}`, shopName: `Shop ${k}`,
      address: 'MG Road', city: 'Howrah', state: 'West Bengal', pincode: '711101', distributorId,
      ...(gstin ? { gstin } : {}),
    });
    assert.equal(r.error, undefined, JSON.stringify(r.error));
    return { uid, publicId: r.data.publicId as string, shop: `Shop ${k}` };
  };
  /** The admin's row for a dealer's waiting request. */
  const queued = async (dealer: string) =>
    (await db.ok(admin, 'admin_list_dealer_requests')).items.find((r: any) => r.dealer.uid === dealer);
  const notes = (uid: string) => db.ok({ uid }, 'get_notifications');

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    await db.setClock(NOW);
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    pqr = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', name: 'Sanjay Bose', business: 'PQR Distributors' });
    xyz = await db.user('DISTRIBUTOR', { publicId: 'DS-0999', username: 'xyz', business: 'XYZ Distributors' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('the switch keeps its key, relabelled', async () => {
    const flag = (await db.ok(admin, 'admin_list_flags')).find((f: any) => f.key === 'dealer_distributor_approval');
    assert.deepEqual([flag.enabled, flag.label, flag.description],
      [true, 'Pantan approves new dealers', 'Off: new dealers are active at once, with no approval.']);
  });

  test('sign-up waits for Pantan: the distributor is not asked, and the admin sees everything to decide', async () => {
    const before = (await notes(pqr)).length;
    const { uid, publicId } = await pending('DS-0417', '19AAFCD0417K1Z3');
    assert.equal((await db.ok({ uid }, 'get_session')).status, 'PENDING_APPROVAL');
    assert.equal((await db.ok({ uid }, 'get_me')).linkedDistributor.publicId, 'DS-0417');
    assert.equal((await db.ok({ uid }, 'get_my_distributor_request')).distributor.publicId, 'DS-0417');
    assert.equal((await notes(pqr)).length, before);

    const page = await db.ok(admin, 'admin_list_dealer_requests');
    check(page, pageOf(AdminDealerRequestRow));
    const row = await queued(uid);
    assert.equal(row.status, 'PENDING');
    assert.deepEqual(row.dealer, {
      uid, role: 'DEALER', publicId, name: `Owner ${n}`, businessName: `Shop ${n}`, mobile: `96200000${String(n).padStart(2, '0')}`,
      city: 'Howrah', email: `dl${n}@example.com`, address: 'MG Road', state: 'West Bengal', pincode: '711101', gstin: '19AAFCD0417K1Z3',
    });
    assert.equal(row.distributor.publicId, 'DS-0417');
    // The alarm counts it, as the Dashboard does.
    const alarm = await db.ok(admin, 'admin_alerts_since', {});
    assert.equal(alarm.counts.dealerRequests, (await db.one(`select count(*)::int as n from app.dealer_requests where status = 'PENDING'`)).n);
  });

  test('the guest lock names Pantan; the reason code is unchanged', async () => {
    const { uid } = await pending();
    assert.deepEqual((await db.api({ uid }, 'get_wallet')).error, {
      code: 'NOT_ACTIVE', message: "Pantan hasn't approved your account yet.", meta: { reason: 'AWAITING_DISTRIBUTOR_APPROVAL' },
    });
  });

  test("the distributor's old operations decide nothing", async () => {
    const { uid } = await pending();
    const row = await queued(uid);
    assert.deepEqual(await db.ok({ uid: pqr }, 'list_dealer_requests'), []);
    assert.deepEqual(await db.ok({ uid: pqr }, 'list_dealer_requests', { status: 'PENDING' }), []);
    assert.equal((await db.api({ uid: pqr }, 'list_dealer_requests', { status: 'ALL' })).error?.code, 'VALIDATION');
    assert.deepEqual((await db.api({ uid: pqr }, 'approve_dealer', { requestId: row.requestId })).error, PANTAN_APPROVES);
    assert.deepEqual((await db.api({ uid: pqr }, 'reject_dealer', { requestId: row.requestId, reason: 'No' })).error, PANTAN_APPROVES);
    assert.equal((await db.one(`select status from app.dealer_requests where id = $1`, [row.requestId])).status, 'PENDING');
    // Still a distributor's operation: a dealer can't call it.
    assert.equal((await db.api({ uid }, 'approve_dealer', { requestId: row.requestId })).error?.code, 'NOT_ACTIVE');
  });

  test('the admin approves: the dealer is active and told; the distributor is told he has a new dealer; logged', async () => {
    const { uid, publicId, shop } = await pending();
    const row = await queued(uid);
    await db.advanceHours(2);
    const ok = await db.ok(admin, 'admin_approve_dealer', { requestId: row.requestId.toLowerCase() });
    check(ok, AdminDealerRequestRow);
    assert.deepEqual([ok.status, ok.decidedBy, ok.decidedAt], ['APPROVED', 'ops@pantan.example', '2026-12-25T08:00:00.000Z']);
    assert.equal((await db.ok({ uid }, 'get_session')).status, 'ACTIVE');
    await db.ok({ uid }, 'get_wallet');

    const mine = (await notes(uid))[0];
    assert.deepEqual([mine.type, mine.title, mine.tone, mine.deepLink, mine.body], [
      'DEALER_APPROVED', "You're approved", 'green', { screen: 'Main' },
      'Pantan approved your dealer account. Your distributor is PQR Distributors. You can now scan box codes, take cash requests and redeem points.',
    ]);
    const his = (await notes(pqr))[0];
    assert.deepEqual([his.type, his.title, his.tone, his.icon, his.deepLink, his.body], [
      'DEALER_LINKED', 'New Dealer Linked', 'blue', 'store', { screen: 'DistDealers' },
      `${shop} (${publicId}, Howrah) is now your dealer. Pantan approved his account.`,
    ]);
    const log = await db.sql(`select op, outcome, args from app.admin_audit where op = 'admin_approve_dealer' order by id desc limit 1`);
    assert.deepEqual([log[0].op, log[0].outcome, log[0].args.requestId], ['admin_approve_dealer', 'ok', row.requestId.toLowerCase()]);
    // Deciding twice is refused.
    assert.equal((await db.api(admin, 'admin_reject_dealer', { requestId: row.requestId })).error?.code, 'INVALID_STATE');
    // He's now one of PQR's dealers.
    const dealers = await db.ok({ uid: pqr }, 'list_my_dealers');
    const me = dealers.find((d: any) => d.uid === uid);
    check(me, MyDealer);
    assert.deepEqual([me.publicId, me.shopName, me.name, me.status, me.linkedAt], [publicId, shop, `Owner ${n}`, 'ACTIVE', '2026-12-25T08:00:00.000Z']);
  });

  test('the admin rejects: only the dealer is told; he picks a distributor and it goes to Pantan again', async () => {
    const { uid } = await pending();
    const row = await queued(uid);
    const before = (await notes(pqr)).length;
    const no = await db.ok(admin, 'admin_reject_dealer', { requestId: row.requestId, reason: 'Shop not found at this address.' });
    assert.deepEqual([no.status, no.rejectReason], ['REJECTED', 'Shop not found at this address.']);
    const mine = (await notes(uid))[0];
    assert.deepEqual([mine.type, mine.title, mine.body], ['DEALER_REJECTED', 'Request Not Approved',
      "Pantan didn't approve your dealer account. Reason: Shop not found at this address. You can choose a distributor and send a new request."]);
    assert.equal((await notes(pqr)).length, before);
    assert.equal((await db.ok({ uid }, 'get_session')).status, 'PENDING_APPROVAL');

    // Without a reason, there's no "Reason:" part.
    const other = await pending();
    await db.ok(admin, 'admin_reject_dealer', { requestId: (await queued(other.uid)).requestId });
    assert.equal((await notes(other.uid))[0].body, "Pantan didn't approve your dealer account. You can choose a distributor and send a new request.");

    // Changing distributor is the same path as sign-up: the new request waits for Pantan too.
    const xyzBefore = (await notes(xyz)).length;
    const moved = await db.ok({ uid }, 'change_distributor', { distributorId: 'DS-0999' });
    assert.deepEqual([moved.status, moved.distributor.publicId], ['PENDING', 'DS-0999']);
    assert.equal((await notes(xyz)).length, xyzBefore);
    const again = await queued(uid);
    assert.deepEqual([again.status, again.distributor.publicId], ['PENDING', 'DS-0999']);
    assert.notEqual(again.requestId, row.requestId);
    // Switching again while waiting cancels the old one; the queue shows the latest choice only.
    await db.ok({ uid }, 'change_distributor', { distributorId: 'DS-0417' });
    const waiting = (await db.ok(admin, 'admin_list_dealer_requests')).items.filter((r: any) => r.dealer.uid === uid);
    assert.deepEqual(waiting.map((r: any) => r.distributor.publicId), ['DS-0417']);
    assert.equal((await db.one(`select status from app.dealer_requests where id = $1`, [again.requestId])).status, 'CANCELLED');
  });

  test('closing a distributor rejects the dealers waiting on him, in Pantan’s words', async () => {
    const closing = await db.user('DISTRIBUTOR', { publicId: 'DS-0700', username: 'closing', business: 'Closing Traders' });
    const { uid } = await pending('DS-0700');
    await db.ok(admin, 'admin_set_user_status', { uid: closing, action: 'TERMINATE', reason: 'Left the business.', confirm: 'DS-0700' });
    assert.equal((await db.ok({ uid }, 'get_my_distributor_request')).status, 'REJECTED');
    assert.equal((await notes(uid))[0].body,
      "Pantan didn't approve your dealer account. Reason: This distributor's account was closed. You can choose a distributor and send a new request.");
  });

  test("My Dealers: his active and paused dealers by shop name, nobody else's, nobody still waiting", async () => {
    const dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0800', username: 'mine', business: 'Mine Traders' });
    const old = await db.user('DEALER', { publicId: 'DL-8001', username: 'zeta', business: 'Zeta Electricals', linkedTo: dist, city: 'Siliguri' });
    await db.user('DEALER', { publicId: 'DL-8002', username: 'alpha', business: 'alpha Lights', linkedTo: dist, status: 'BLOCKED' });
    await db.user('DEALER', { publicId: 'DL-8003', username: 'gone', business: 'Gone Stores', linkedTo: dist, status: 'TERMINATED' });
    await db.user('DEALER', { publicId: 'DL-8004', username: 'elsewhere', business: 'Elsewhere', linkedTo: pqr });
    const waiting = await pending('DS-0800');
    // Paused while still waiting: not his dealer yet.
    const pausedWaiting = await pending('DS-0800');
    await db.ok(admin, 'admin_set_user_status', { uid: pausedWaiting.uid, action: 'PAUSE', reason: 'Checking.' });

    const list = await db.ok({ uid: dist }, 'list_my_dealers');
    for (const d of list) check(d, MyDealer);
    assert.deepEqual(list.map((d: any) => [d.publicId, d.status]), [['DL-8002', 'BLOCKED'], ['DL-8001', 'ACTIVE']]);
    const zeta = list.find((d: any) => d.uid === old);
    assert.deepEqual([zeta.shopName, zeta.city, zeta.state], ['Zeta Electricals', 'Siliguri', undefined]);
    // Signed up before approvals existed: linked since he signed up.
    assert.equal(zeta.linkedAt, (await db.one(`select app.iso(created_at) as t from app.profiles where uid = $1`, [old])).t);

    // Approved now: he joins the list.
    await db.ok(admin, 'admin_approve_dealer', { requestId: (await queued(waiting.uid)).requestId });
    assert.ok((await db.ok({ uid: dist }, 'list_my_dealers')).some((d: any) => d.uid === waiting.uid));
    // Another distributor's list doesn't have them; dealers and electricians can't call it.
    assert.ok(!(await db.ok({ uid: xyz }, 'list_my_dealers')).some((d: any) => d.uid === old));
    const el = await db.user('ELECTRICIAN', { publicId: 'EL-18001', username: 'el.mine' });
    assert.equal((await db.api({ uid: el }, 'list_my_dealers')).error?.code, 'WRONG_ROLE');
    assert.equal((await db.api({ uid: old }, 'list_my_dealers')).error?.code, 'WRONG_ROLE');
  });

  test('list_my_dealers has its limits', async () => {
    const row = await db.one(`select access, roles, per_min, per_day, fail_codes, fail_per_hour, audit, flags from app.api_ops where op = 'list_my_dealers'`);
    assert.deepEqual(row, { access: 'user', roles: ['DISTRIBUTOR'], per_min: 30, per_day: 1000, fail_codes: null, fail_per_hour: null, audit: false, flags: null });
  });
});

describe('requests already waiting when ADR-0025 ships', () => {
  const BEFORE = '2026-12-24T06:00:00.000Z';
  const DEPLOY = '2026-12-25T06:00:00.000Z';
  let db: TestDb;
  let admin: Caller;
  let pqr: string;
  let waiting: string;
  let decided: string;
  let k = 0;

  const signup = async () => {
    const uid = await db.authUser(`old${++k}@example.com`);
    const r = await db.api({ uid }, 'register_dealer', {
      name: `Old ${k}`, mobile: `96300000${String(k).padStart(2, '0')}`, username: `old.${k}`, shopName: `Old Shop ${k}`,
      address: 'GT Road', city: 'Asansol', state: 'West Bengal', pincode: '713301', distributorId: 'DS-0417',
    });
    assert.equal(r.error, undefined, JSON.stringify(r.error));
    return uid;
  };

  before(async () => {
    // As live is before this migration: the distributor decides, and is notified of each request.
    db = await TestDb.create(MIGRATION);
    await db.catalogue();
    await db.setClock(BEFORE);
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    pqr = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', business: 'PQR Distributors' });
    waiting = await signup();
    decided = await signup();
    const theirs = await db.ok({ uid: pqr }, 'list_dealer_requests');
    await db.ok({ uid: pqr }, 'approve_dealer', { requestId: theirs.find((r: any) => r.dealer.uid === decided).requestId });

    await db.setClock(DEPLOY);
    await db.migrate((name) => name >= MIGRATION);
  });
  after(() => db.close());

  test("the waiting one is in Pantan's queue, unchanged; the decided one keeps its decider", async () => {
    const queue = (await db.ok(admin, 'admin_list_dealer_requests')).items;
    const row = queue.find((r: any) => r.dealer.uid === waiting);
    assert.deepEqual([row.status, row.requestedAt, row.distributor.publicId], ['PENDING', BEFORE, 'DS-0417']);
    assert.equal((await db.ok({ uid: waiting }, 'get_session')).status, 'PENDING_APPROVAL');
    const done = (await db.ok(admin, 'admin_list_dealer_requests', { status: 'APPROVED' })).items.find((r: any) => r.dealer.uid === decided);
    assert.equal(done.decidedBy, 'DISTRIBUTOR');
    // The distributor's old app: nothing waits for him; his own past decision is still listed.
    assert.deepEqual(await db.ok({ uid: pqr }, 'list_dealer_requests'), []);
    assert.deepEqual((await db.ok({ uid: pqr }, 'list_dealer_requests', { status: 'DECIDED' })).map((r: any) => r.dealer.uid), [decided]);
  });

  test('his notification for the waiting request now says Pantan decides; the decided one keeps its words', async () => {
    const pid = async (uid: string) => (await db.one(`select public_id from app.profiles where uid = $1`, [uid])).public_id as string;
    const [w, d] = [await pid(waiting), await pid(decided)];
    const bodies: string[] = (await db.ok({ uid: pqr }, 'get_notifications'))
      .filter((x: any) => x.type === 'DEALER_REQUEST')
      .map((x: any) => x.body);
    const forWaiting = bodies.find((b) => b.includes(`(${w},`));
    const forDecided = bodies.find((b) => b.includes(`(${d},`));
    assert.match(forWaiting, /^Old Shop \d+ \(DL-\d{4}, Asansol\) wants to join Pantan Rewards as your dealer\. Pantan will approve or reject the request\.$/);
    assert.match(forDecided, / Approve or reject\.$/);
  });

  test('the admin approves it; the distributor is told', async () => {
    const row = (await db.ok(admin, 'admin_list_dealer_requests')).items.find((r: any) => r.dealer.uid === waiting);
    await db.ok(admin, 'admin_approve_dealer', { requestId: row.requestId });
    assert.equal((await db.ok({ uid: waiting }, 'get_session')).status, 'ACTIVE');
    assert.equal((await db.ok({ uid: pqr }, 'get_notifications'))[0].type, 'DEALER_LINKED');
    assert.deepEqual((await db.ok({ uid: pqr }, 'list_my_dealers')).map((d: any) => d.uid).sort(), [waiting, decided].sort());
  });
});
