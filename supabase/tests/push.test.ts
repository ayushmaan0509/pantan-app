/**
 * Push notifications for redemption requests (ADR-0016): device tokens, the outbox rows the three
 * handshake events write, the service-role functions the Edge Function calls, and the pg_net
 * dispatch, which must stay silent and harmless without Vault (as here, on PGlite).
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';

const NOW = '2026-12-21T06:00:00.000Z';
const tok = (s: string) => `fcm-token-${s}-${'x'.repeat(40)}`;

describe('push notifications (ADR-0016)', () => {
  let db: TestDb;
  let admin: Caller;
  let dist: string;
  let n = 0;

  const k4 = () => String(++n).padStart(4, '0');
  async function cast() {
    const k = k4();
    const el = await db.user('ELECTRICIAN', { publicId: `EL-2${k}`, username: `pe${k}`, name: 'Nabil' });
    const dealer = await db.user('DEALER', { publicId: `DL-5${k.slice(1)}`, username: `pd${k}`, name: 'Amit Shaw', business: 'ABC Electricals', linkedTo: dist });
    await db.grant(el, 1000);
    await db.grant(dealer, 1000);
    await db.ok({ uid: el }, 'register_push_token', { token: tok(`el${k}`) });
    await db.ok({ uid: dealer }, 'register_push_token', { token: tok(`dl${k}`) });
    return { el, dealer, k };
  }
  const tokens = async (uid: string) =>
    (await db.sql<{ token: string }>(`select token from app.push_tokens where uid = $1 order by token`, [uid])).map((r) => r.token);
  const outbox = async (redemptionId: string) =>
    db.sql<{ uid: string; event: string; title: string; body: string; data: any }>(
      `select uid, event, title, body, data from app.push_outbox where redemption_id = $1 order by id`, [redemptionId]);

  before(async () => {
    db = await TestDb.create();
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', name: 'Sanjay Bose', business: 'PQR Distributors' });
    await db.ok({ uid: dist }, 'register_push_token', { token: tok('dist') });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('the two operations have limits and are open to guests of any role', async () => {
    const rows = await db.sql(`select op, access, roles, per_min, per_day, fail_codes, audit from app.api_ops
                               where op like '%push_token' order by op`);
    assert.deepEqual(rows, [
      { op: 'register_push_token', access: 'guest', roles: null, per_min: 10, per_day: 30, fail_codes: null, audit: false },
      { op: 'unregister_push_token', access: 'guest', roles: null, per_min: 10, per_day: 30, fail_codes: null, audit: false },
    ]);
    const guest = await db.user('ELECTRICIAN', { publicId: 'EL-29999', username: 'pguest', status: 'PENDING_APPROVAL' });
    assert.equal((await db.api({ uid: guest }, 'register_push_token', { token: tok('guest') })).data, null);
    assert.equal((await db.api({}, 'register_push_token', { token: tok('anon') })).error?.code, 'UNAUTHENTICATED');
    // 10 a minute.
    const u = await db.user('DEALER', { publicId: 'DL-5900', username: 'plimit' });
    for (let i = 0; i < 10; i++) await db.ok({ uid: u }, 'register_push_token', { token: tok('limit') });
    assert.equal((await db.api({ uid: u }, 'register_push_token', { token: tok('limit') })).error?.code, 'RATE_LIMITED');
  });

  test('register: validates, refreshes, moves between users, keeps 5; unregister: only his own', async () => {
    const a = await db.user('ELECTRICIAN', { publicId: 'EL-28001', username: 'ptoka' });
    const b = await db.user('ELECTRICIAN', { publicId: 'EL-28002', username: 'ptokb' });
    for (const bad of [{}, { token: '' }, { token: 'short' }, { token: `has space ${'x'.repeat(30)}` }, { token: 'x'.repeat(1025) }]) {
      const r = await db.api({ uid: a }, 'register_push_token', bad);
      assert.equal(r.error?.code, 'VALIDATION', JSON.stringify(bad));
      assert.equal(r.error?.meta?.field, 'token');
    }

    await db.ok({ uid: a }, 'register_push_token', { token: tok('phone') });
    await db.advanceHours(1);
    await db.ok({ uid: a }, 'register_push_token', { token: tok('phone') });
    const row = await db.one(`select uid, created_at, last_seen_at from app.push_tokens where token = $1`, [tok('phone')]);
    assert.equal(row.uid, a);
    assert.equal(row.created_at.toISOString(), NOW);
    assert.equal(row.last_seen_at.toISOString(), '2026-12-21T07:00:00.000Z');

    // Another account signs in on the same phone: the token moves.
    await db.ok({ uid: b }, 'register_push_token', { token: tok('phone') });
    assert.deepEqual(await tokens(a), []);
    assert.deepEqual(await tokens(b), [tok('phone')]);

    // At most 5: the least recently seen goes.
    for (let i = 1; i <= 5; i++) {
      await db.advanceHours(0.1);
      await db.ok({ uid: a }, 'register_push_token', { token: tok(`dev${i}`) });
    }
    await db.advanceHours(0.1);
    await db.ok({ uid: a }, 'register_push_token', { token: tok('dev1') });     // seen again
    await db.advanceHours(0.1);
    await db.ok({ uid: a }, 'register_push_token', { token: tok('dev6') });
    assert.deepEqual(await tokens(a), [tok('dev1'), tok('dev3'), tok('dev4'), tok('dev5'), tok('dev6')]);

    // Unregister: someone else's token is left alone; an unknown one is ignored.
    await db.ok({ uid: a }, 'unregister_push_token', { token: tok('phone') });
    assert.deepEqual(await tokens(b), [tok('phone')]);
    await db.ok({ uid: a }, 'unregister_push_token', { token: tok('nope') });
    await db.ok({ uid: a }, 'unregister_push_token', { token: tok('dev3') });
    assert.deepEqual(await tokens(a), [tok('dev1'), tok('dev4'), tok('dev5'), tok('dev6')]);
    assert.equal((await db.api({ uid: a }, 'unregister_push_token', {})).error?.code, 'VALIDATION');
  });

  test('E2D: a request pushes to the dealer, Give cash to the electrician', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 300 });
    assert.deepEqual(await outbox(r.id), [{
      uid: dealer, event: 'REDEMPTION_REQUEST', title: 'Cash Request',
      body: 'Nabil wants to redeem 300 points (₹300). Open to give cash or decline.',
      data: { kind: 'REDEMPTION_REQUEST', redemptionId: r.id, screen: 'DealerRequestDetail' },
    }]);
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });   // repeat: no second push
    await db.ok({ uid: el }, 'confirm_cash_received', { id: r.id });
    const rows = await outbox(r.id);
    // The slide's own pushes are ADR-0018's (push_all_cash.test.ts).
    assert.deepEqual(rows.map((x) => x.event), ['REDEMPTION_REQUEST', 'CASH_GIVEN', 'REDEMPTION_COMPLETED', 'REDEMPTION_COMPLETED']);
    assert.deepEqual(rows[1], {
      uid: el, event: 'CASH_GIVEN', title: 'Cash Given',
      body: 'ABC Electricals is giving you ₹300. Slide to confirm once you have the cash.',
      data: { kind: 'CASH_GIVEN', redemptionId: r.id, screen: 'RedeemWaiting' },
    });
  });

  test('Decline pushes to the redeemer and links Home (cancel, expiry and disputes: push_all_cash.test.ts)', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 900 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'DECLINE' });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'DECLINE' });   // repeat: no second push
    const rows = await outbox(r.id);
    assert.deepEqual(rows.map((x) => [x.uid, x.event]), [[dealer, 'REDEMPTION_REQUEST'], [el, 'REDEMPTION_DECLINED']]);
    assert.equal(rows[1].title, 'Request Declined');
    assert.equal(rows[1].body, 'ABC Electricals declined your request. Your 900 points are back.');
    assert.deepEqual(rows[1].data, { kind: 'REDEMPTION_DECLINED', redemptionId: r.id, screen: 'Home' });
  });

  test('D2S: the distributor gets the request, the dealer the answer, with the D2S screens', async () => {
    const { dealer } = await cast();
    const r = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: dist, points: 50 });
    await db.ok({ uid: dist }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    const rows = await outbox(r.id);
    assert.deepEqual(rows.map((x) => [x.uid, x.event, x.data.screen]), [
      [dist, 'REDEMPTION_REQUEST', 'DistRequestDetail'],
      [dealer, 'CASH_GIVEN', 'DealerSettleWaiting'],
    ]);
    assert.equal(rows[0].body, 'ABC Electricals wants to redeem 50 points (₹50). Open to give cash or decline.');
    assert.equal(rows[1].body, 'PQR Distributors is giving you ₹50. Slide to confirm once you have the cash.');
  });

  test('no push to someone with no device, or paused; closing an account deletes its devices', async () => {
    const { el, dealer, k } = await cast();
    await db.ok({ uid: el }, 'unregister_push_token', { token: tok(`el${k}`) });
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'DECLINE' });
    assert.deepEqual((await outbox(r.id)).map((x) => x.event), ['REDEMPTION_REQUEST']);   // the electrician has none

    await db.ok({ uid: el }, 'register_push_token', { token: tok(`el${k}`) });
    const p = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.ok(admin, 'admin_set_user_status', { uid: el, action: 'PAUSE', reason: 'Checking' });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: p.id, answer: 'GIVE_CASH' });
    assert.deepEqual((await outbox(p.id)).map((x) => x.event), ['REDEMPTION_REQUEST']);
    assert.deepEqual(await tokens(el), [tok(`el${k}`)]);                        // pausing keeps them

    const pubId = (await db.one(`select public_id from app.profiles where uid = $1`, [el])).public_id;
    await db.ok(admin, 'admin_set_user_status', { uid: el, action: 'TERMINATE', reason: 'Fraud', confirm: pubId });
    assert.deepEqual(await tokens(el), []);
  });

  test('the Edge Function\'s functions: service role only, claim once, record results, drop dead tokens', async () => {
    const { el, dealer, k } = await cast();
    await db.ok({ uid: dealer }, 'register_push_token', { token: tok(`dl${k}-2`) });
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    const id = Number((await db.one(`select id from app.push_outbox where redemption_id = $1`, [r.id])).id);

    for (const role of ['anon', 'authenticated'] as const) {
      await assert.rejects(db.asRole(role, `select public.svc_push_claim(array[${id}]::bigint[])`), /permission denied/);
      await assert.rejects(db.asRole(role, `select public.svc_push_result(${id}, 1, null, null)`), /permission denied/);
    }
    const claim = async (ids: number[]) =>
      (await db.asService(`select public.svc_push_claim($1::bigint[]) as r`, [ids]))[0].r;
    const got = await claim([id]);
    assert.equal(got.length, 1);
    assert.deepEqual({ ...got[0], tokens: [...got[0].tokens].sort() }, {
      id, title: 'Cash Request', body: 'Nabil wants to redeem 100 points (₹100). Open to give cash or decline.',
      data: { kind: 'REDEMPTION_REQUEST', redemptionId: r.id, screen: 'DealerRequestDetail' },
      tokens: [tok(`dl${k}`), tok(`dl${k}-2`)].sort(),
    });
    assert.deepEqual(await claim([id]), []);                                    // never twice
    assert.deepEqual(await claim([]), []);

    await db.asService(`select public.svc_push_result($1, 1, $2, $3::text[])`, [id, 'UNREGISTERED', [tok(`dl${k}-2`), tok(`el${k}`)]]);
    const row = await db.one(`select sent_at, error from app.push_outbox where id = $1`, [id]);
    assert.equal(row.sent_at.toISOString(), NOW);
    assert.equal(row.error, 'UNREGISTERED');
    assert.deepEqual(await tokens(dealer), [tok(`dl${k}`)]);                     // his dead one only
    assert.deepEqual(await tokens(el), [tok(`el${k}`)]);

    // Over an hour old: not sent. A recipient paused since: closed with an error.
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    const late = Number((await db.one(`select id from app.push_outbox where redemption_id = $1 and event = 'CASH_GIVEN'`, [r.id])).id);
    await db.advanceHours(2);
    assert.deepEqual(await claim([late]), []);
    await db.setClock(NOW);
    const q = await cast();
    const r2 = await db.ok({ uid: q.el }, 'create_redemption', { partnerId: q.dealer, points: 100 });
    const id2 = Number((await db.one(`select id from app.push_outbox where redemption_id = $1`, [r2.id])).id);
    await db.ok(admin, 'admin_set_user_status', { uid: q.dealer, action: 'PAUSE', reason: 'Checking' });
    assert.deepEqual(await claim([id2]), []);
    assert.equal((await db.one(`select error from app.push_outbox where id = $1`, [id2])).error, 'RECIPIENT_NOT_ACTIVE');
  });

  test('the daily job keeps a week of the outbox', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.advanceHours(24 * 6);
    await db.sql(`select app.job_daily()`);
    assert.equal((await outbox(r.id)).length, 1);
    await db.advanceHours(24 * 1.5);
    await db.sql(`select app.job_daily()`);
    assert.equal((await outbox(r.id)).length, 0);
  });
});

describe('push dispatch through pg_net (ADR-0016)', () => {
  let db: TestDb;
  let el: string;
  let dealer: string;

  before(async () => {
    db = await TestDb.create();
    await db.setClock(NOW);
    const d = await db.user('DISTRIBUTOR', { publicId: 'DS-0418', username: 'pqr2' });
    el = await db.user('ELECTRICIAN', { publicId: 'EL-27001', username: 'pnet.el', name: 'Nabil' });
    dealer = await db.user('DEALER', { publicId: 'DL-5801', username: 'pnet.dl', business: 'ABC Electricals', linkedTo: d });
    await db.grant(el, 1000);
    await db.ok({ uid: dealer }, 'register_push_token', { token: tok('net-dealer') });
  });
  after(() => db.close());

  const redeem = async () => {
    const r = await db.api({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    assert.equal(r.error, undefined, JSON.stringify(r.error));
    // Declined, so the next one can start: the electrician has no device, so that's no second row.
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.data.id, answer: 'DECLINE' });
    return r.data.id as string;
  };

  test('without Vault or pg_net (PGlite) the outbox row is written and nothing fails', async () => {
    const id = await redeem();
    assert.equal((await db.sql(`select 1 from app.push_outbox where redemption_id = $1`, [id])).length, 1);
  });

  test('with Vault and pg_net: no secrets, nothing sent; with them, one POST with the secret; a broken pg_net never fails the request', async () => {
    // Minimal stand-ins for Supabase Vault and pg_net.
    await db.exec(`
      create schema vault;
      create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
      create schema net;
      create table net.calls (url text, body jsonb, headers jsonb, timeout_milliseconds integer);
      create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                                    headers jsonb default '{}', timeout_milliseconds integer default 5000)
      returns bigint language plpgsql as $$
      begin
        if url like '%broken%' then raise exception 'pg_net is down'; end if;
        insert into net.calls values (url, body, headers, timeout_milliseconds);
        return 1;
      end $$;
    `);
    await redeem();
    assert.equal((await db.sql(`select * from net.calls`)).length, 0);

    await db.exec(`insert into vault.decrypted_secrets values
      ('push_function_url', 'https://example.supabase.co/functions/v1/push'),
      ('push_hook_secret', 'test-secret')`);
    const id = await redeem();
    const outboxId = Number((await db.one(`select id from app.push_outbox where redemption_id = $1`, [id])).id);
    assert.deepEqual(await db.sql(`select * from net.calls`), [{
      url: 'https://example.supabase.co/functions/v1/push',
      body: { ids: [outboxId] },
      headers: { 'Content-Type': 'application/json', 'x-push-secret': 'test-secret' },
      timeout_milliseconds: 5000,
    }]);

    await db.exec(`update vault.decrypted_secrets set decrypted_secret = 'https://broken.example/push' where name = 'push_function_url'`);
    const id3 = await redeem();
    assert.equal((await db.sql(`select 1 from app.push_outbox where redemption_id = $1`, [id3])).length, 1);
  });
});
