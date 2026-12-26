/**
 * Pause and terminate (ADR-0014 §3): the admin pauses (BLOCKED), resumes, or closes an account for
 * good (TERMINATED). Every operation then refuses the user with its own message; sign-in says the
 * same; nobody can name or pay him; open items carry on.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';

describe('pause and terminate (ADR-0014 §3)', () => {
  const NOW = '2026-12-17T06:00:00.000Z';
  let db: TestDb;
  let admin: Caller;
  let dist: string;
  let n = 0;

  const k4 = () => String(++n).padStart(4, '0');
  const setStatus = (uid: string, action: string, extra: object = {}) =>
    db.api(admin, 'admin_set_user_status', { uid, action, reason: 'Checking a complaint.', ...extra });
  const PAUSED = { code: 'UNAUTHENTICATED', message: 'Your account is paused. Contact Pantan.', meta: { reason: 'PAUSED' } };
  const CLOSED = { code: 'UNAUTHENTICATED', message: 'This account has been closed.', meta: { reason: 'TERMINATED' } };
  const lookup = async (username: string) =>
    (await db.asService(`select public.svc_sign_in_lookup($1, $2) as r`, [username, `198.51.100.${++n % 200}`]))[0].r.data;

  before(async () => {
    db = await TestDb.create();
    await db.setClock(NOW);
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', business: 'PQR Distributors' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('pause, then resume: refused everywhere meanwhile, then back as he was', async () => {
    const k = k4();
    const el = await db.user('ELECTRICIAN', { publicId: `EL-1${k}`, username: `el${k}` });
    // A reason is needed to pause; the action must be one of three.
    assert.equal((await db.api(admin, 'admin_set_user_status', { uid: el, action: 'PAUSE' })).error?.meta.field, 'reason');
    assert.equal((await setStatus(el, 'BAN')).error?.meta.field, 'action');
    const paused = await setStatus(el, 'PAUSE');
    assert.equal(paused.error, undefined);
    assert.deepEqual([paused.data.user.status, paused.data.user.pausedFrom, paused.data.user.statusChangedAt], ['BLOCKED', 'ACTIVE', NOW]);
    for (const op of ['get_wallet', 'get_me', 'get_notifications', 'get_alerts_since']) {
      assert.deepEqual((await db.api({ uid: el }, op)).error, PAUSED, op);
    }
    assert.equal(await db.ok({ uid: el }, 'get_session'), null);
    assert.equal((await lookup(`el${k}`)).status, 'BLOCKED');
    // Pausing twice is harmless and adds nothing to the history.
    await setStatus(el, 'PAUSE');

    await db.advanceHours(1);
    const back = await db.ok(admin, 'admin_set_user_status', { uid: el, action: 'RESUME' }); // no reason needed
    assert.deepEqual([back.user.status, back.user.pausedFrom], ['ACTIVE', undefined]);
    await db.ok({ uid: el }, 'get_wallet');
    assert.deepEqual(back.statusHistory, [
      { at: '2026-12-17T07:00:00.000Z', action: 'RESUME', fromStatus: 'BLOCKED', toStatus: 'ACTIVE', by: 'ops@pantan.example' },
      { at: NOW, action: 'PAUSE', fromStatus: 'ACTIVE', toStatus: 'BLOCKED', reason: 'Checking a complaint.', by: 'ops@pantan.example' },
    ]);
  });

  test('someone paused while awaiting approval resumes as pending; approval meanwhile keeps him paused', async () => {
    const k = k4();
    const dealer = await db.user('DEALER', { publicId: `DL-${k}`, username: `d${k}`, business: 'ABC', linkedTo: dist, status: 'PENDING_APPROVAL' });
    await db.sql(`insert into app.dealer_requests (id, dealer_uid, distributor_uid, status, created_at)
                  values ('DR-' || $2, $1, $3, 'PENDING', app.clock())`, [dealer, `00${k}`, dist]);
    await setStatus(dealer, 'PAUSE');
    assert.equal((await db.one(`select paused_from from app.profiles where uid = $1`, [dealer])).paused_from, 'PENDING_APPROVAL');
    // The guest lock gives way to the pause.
    assert.deepEqual((await db.api({ uid: dealer }, 'get_me')).error, PAUSED);
    const resumed = (await db.ok(admin, 'admin_set_user_status', { uid: dealer, action: 'RESUME' })).user;
    assert.equal(resumed.status, 'PENDING_APPROVAL');

    await setStatus(dealer, 'PAUSE');
    await db.ok(admin, 'admin_approve_dealer', { requestId: `DR-00${k}` }); // Pantan decides (ADR-0025)
    assert.deepEqual(await db.one(`select status, paused_from from app.profiles where uid = $1`, [dealer]), { status: 'BLOCKED', paused_from: 'ACTIVE' });
    assert.equal((await db.ok(admin, 'admin_set_user_status', { uid: dealer, action: 'RESUME' })).user.status, 'ACTIVE');
  });

  test('a paused or closed dealer can’t be named at sign-up nor paid; open items carry on', async () => {
    const k = k4();
    const dealer = await db.user('DEALER', { publicId: `DL-${k}`, username: `d${k}`, business: 'ABC Electricals', linkedTo: dist });
    const el = await db.user('ELECTRICIAN', { publicId: `EL-1${k}`, username: `el${k}`, name: 'Nabil' });
    await db.grant(el, 1000);
    // A request answered before the pause carries on: the timer completes it.
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 300 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    const before = await db.ok(admin, 'admin_get_user', { uid: dealer });
    assert.deepEqual(before.openItems, { redemptionsAsRedeemer: 0, redemptionsAsReceiver: 1, claims: 0, disputes: 0, requests: 0 });
    await setStatus(dealer, 'PAUSE');
    assert.equal((await db.api({}, 'lookup_dealer', { dealerId: `DL-${k}` })).error?.meta.reason, 'PAUSED');
    const e = (await db.api({ uid: el }, 'resolve_partner_qr', { payload: `PANTAN:D:DL-${k}`, expect: 'DEALER' })).error;
    assert.deepEqual([e?.code, e?.meta.reason, e?.message],
      ['NOT_ACTIVE', 'PAUSED', "ABC Electricals's account is paused. They can't take cash requests right now."]);
    // The redeemer can still confirm: points reach the paused dealer.
    assert.equal((await db.ok({ uid: el }, 'confirm_cash_received', { id: r.id })).state, 'COMPLETED');
    assert.equal((await db.wallet(dealer)).available, 300);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('terminate: confirmed with the ID, permanent, and what waited on him is released', async () => {
    const k = k4();
    const dealer = await db.user('DEALER', { publicId: `DL-${k}`, username: `d${k}`, business: 'Gone Shop', linkedTo: dist });
    const waiting = await db.user('ELECTRICIAN', { publicId: `EL-1${k}`, username: `w${k}`, status: 'PENDING_APPROVAL' });
    await db.sql(`insert into app.electrician_requests (id, electrician_uid, dealer_uid, status, created_at)
                  values ('ER-' || $3, $1, $2, 'PENDING', app.clock())`, [waiting, dealer, `00${k}`]);

    assert.equal((await setStatus(dealer, 'TERMINATE')).error?.meta.field, 'confirm');
    assert.equal((await setStatus(dealer, 'TERMINATE', { confirm: 'DL-0000' })).error?.meta.field, 'confirm');
    const closed = await setStatus(dealer, 'TERMINATE', { confirm: `dl-${k}` });
    assert.equal(closed.error, undefined);
    assert.equal(closed.data.user.status, 'TERMINATED');
    assert.deepEqual((await db.api({ uid: dealer }, 'get_me')).error, CLOSED);
    assert.equal((await lookup(`d${k}`)).status, 'TERMINATED');
    assert.equal((await db.api({}, 'lookup_dealer', { dealerId: `DL-${k}` })).error?.meta.reason, 'TERMINATED');
    // The electrician waiting for him is told, and can choose another dealer.
    assert.equal((await db.one(`select status from app.electrician_requests where id = $1`, [`ER-00${k}`])).status, 'REJECTED');
    const note = (await db.ok({ uid: waiting }, 'get_notifications'))[0];
    assert.match(note.body, /Reason: This dealer's account was closed\. You can choose another dealer\.$/);
    // It can't be undone; terminating again is harmless.
    for (const action of ['RESUME', 'PAUSE']) {
      const r = await setStatus(dealer, action);
      assert.deepEqual([r.error?.code, r.error?.meta.state], ['INVALID_STATE', 'TERMINATED'], action);
    }
    assert.equal((await setStatus(dealer, 'TERMINATE', { confirm: `DL-${k}` })).data.user.status, 'TERMINATED');
    // A closed distributor's pending application is rejected.
    const applicant = await db.authUser(`applicant${k}@example.com`);
    const { applicationId } = await db.ok({ uid: applicant }, 'register_distributor', {
      name: 'Priya', mobile: `90000${k}1`, username: `priya${k}`, city: 'Howrah', state: 'West Bengal', pincode: '711101',
      companyName: 'Das Traders', gstin: '19AAFCD0417K1Z3', address: 'GT Road', serviceAreas: ['Howrah'],
    });
    await setStatus(applicant, 'TERMINATE', { confirm: applicationId });
    assert.equal((await db.ok({}, 'get_application_status', { applicationId })).status, 'REJECTED');
    assert.equal((await db.api(admin, 'admin_approve_distributor', { applicationId })).error?.code, 'INVALID_STATE');
  });

  test('admin accounts and unknown users are refused; every call is in the activity log', async () => {
    const k = k4();
    const both = await db.user('DISTRIBUTOR', { publicId: `DS-${k}`, username: `adm${k}` });
    await db.sql(`update auth.users set raw_app_meta_data = '{"role":"admin"}' where id = $1`, [both]);
    const r = await setStatus(both, 'PAUSE');
    assert.deepEqual([r.error?.code, r.error?.meta.reason], ['INVALID_STATE', 'ADMIN']);
    assert.equal((await setStatus('00000000-0000-0000-0000-000000000000', 'PAUSE')).error?.code, 'NOT_FOUND');
    assert.equal((await db.api({ uid: dist }, 'admin_set_user_status', { uid: both, action: 'PAUSE', reason: 'x' })).error?.code, 'UNAUTHENTICATED');
    const log = await db.sql(`select outcome from app.admin_audit where op = 'admin_set_user_status' order by id desc limit 2`);
    assert.deepEqual(log.map((x) => x.outcome), ['NOT_FOUND', 'INVALID_STATE']);
    const row = await db.one(`select access, per_min, per_day, audit from app.api_ops where op = 'admin_set_user_status'`);
    assert.deepEqual(row, { access: 'admin', per_min: 30, per_day: 500, audit: true });
  });

  test('users can be listed by the new status, and the dashboard counts it', async () => {
    const list = await db.ok(admin, 'admin_list_users', { status: 'TERMINATED' });
    assert.ok(list.items.length >= 1 && list.items.every((u: any) => u.status === 'TERMINATED'));
    const users = (await db.ok(admin, 'admin_dashboard')).users;
    assert.ok(users.some((u: any) => u.status === 'TERMINATED'));
  });
});
