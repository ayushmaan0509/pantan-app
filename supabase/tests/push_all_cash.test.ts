/**
 * Push notifications for every cash event (ADR-0018): the outbox rows each step of the cash
 * handshake and each claim payment or rejection writes, to whom, with which text and screen,
 * including changes made by the timers and by the admin. As ADR-0016: one row per person per
 * event, none for paused or closed recipients or those without a device, and a failing push never
 * fails the operation.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';

const NOW = '2026-12-21T06:00:00.000Z';
const tok = (s: string) => `fcm-token-${s}-${'x'.repeat(40)}`;

type Row = { uid: string; event: string; title: string; body: string; data: Record<string, string> };

describe('push for every cash event (ADR-0018)', () => {
  let db: TestDb;
  let admin: Caller;
  let n = 0;

  const k4 = () => String(++n).padStart(4, '0');
  /** An electrician, his dealer and the dealer's distributor, each with a device and points. */
  async function cast() {
    const k = k4();
    const dist = await db.user('DISTRIBUTOR', { publicId: `DS-1${k.slice(1)}`, username: `ad${k}`, name: 'Sanjay Bose', business: 'PQR Distributors' });
    const el = await db.user('ELECTRICIAN', { publicId: `EL-3${k}`, username: `ae${k}`, name: 'Nabil' });
    const dealer = await db.user('DEALER', { publicId: `DL-6${k.slice(1)}`, username: `al${k}`, name: 'Amit Shaw', business: 'ABC Electricals', linkedTo: dist });
    await db.grant(el, 5000);
    await db.grant(dealer, 5000);
    await db.grant(dist, 5000);
    await db.ok({ uid: el }, 'register_push_token', { token: tok(`el${k}`) });
    await db.ok({ uid: dealer }, 'register_push_token', { token: tok(`dl${k}`) });
    await db.ok({ uid: dist }, 'register_push_token', { token: tok(`ds${k}`) });
    return { el, dealer, dist, k };
  }
  const outbox = async (redemptionId: string) =>
    db.sql<Row>(`select uid, event, title, body, data from app.push_outbox where redemption_id = $1 order by id`, [redemptionId]);
  const claimOutbox = async (claimId: string) =>
    db.sql<Row>(`select uid, event, title, body, data from app.push_outbox where claim_id = $1 order by id`, [claimId]);
  /** The rows for one event, receiver's first if both. */
  const of = (rows: Row[], event: string) => rows.filter((r) => r.event === event);
  const push = (uid: string, event: string, title: string, body: string, redemptionId: string, screen: string): Row => ({
    uid, event, title, body, data: { kind: event, redemptionId, screen },
  });

  before(async () => {
    db = await TestDb.create();
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('E2D slide: the request, Give cash, then "Cash Confirmed" to the dealer and "Redemption Complete" to the electrician', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 1200 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: el }, 'confirm_cash_received', { id: r.id });
    await db.ok({ uid: el }, 'confirm_cash_received', { id: r.id });            // again: nothing more
    assert.deepEqual(await outbox(r.id), [
      push(dealer, 'REDEMPTION_REQUEST', 'Cash Request',
        'Nabil wants to redeem 1,200 points (₹1,200). Open to give cash or decline.', r.id, 'DealerRequestDetail'),
      push(el, 'CASH_GIVEN', 'Cash Given',
        'ABC Electricals is giving you ₹1,200. Slide to confirm once you have the cash.', r.id, 'RedeemWaiting'),
      push(dealer, 'REDEMPTION_COMPLETED', 'Cash Confirmed',
        'Nabil confirmed receiving ₹1,200. 1,200 points added to your account.', r.id, 'DealerRequestDetail'),
      push(el, 'REDEMPTION_COMPLETED', 'Redemption Complete',
        '₹1,200 received from ABC Electricals. 1,200 points redeemed.', r.id, 'RedeemDone'),
    ]);
  });

  test('cancel pushes to the receiver only, once', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 300 });
    await db.ok({ uid: el }, 'cancel_redemption', { id: r.id });
    await db.ok({ uid: el }, 'cancel_redemption', { id: r.id });
    assert.deepEqual(of(await outbox(r.id), 'REDEMPTION_CANCELLED'), [
      push(dealer, 'REDEMPTION_CANCELLED', 'Request Cancelled', 'Nabil cancelled the ₹300 cash request.', r.id, 'DealerRequestDetail'),
    ]);
  });

  test('expiry by the five-minute job (no one\'s request) pushes to both', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 250 });
    await db.advanceHours(0.5);
    await db.sql(`select app.job_timers()`);
    assert.equal((await db.one(`select return_reason from app.redemptions where id = $1`, [r.id])).return_reason, 'EXPIRED');
    assert.deepEqual(of(await outbox(r.id), 'REDEMPTION_EXPIRED'), [
      push(dealer, 'REDEMPTION_EXPIRED', 'Request Expired', 'The ₹250 request from Nabil expired.', r.id, 'DealerRequestDetail'),
      push(el, 'REDEMPTION_EXPIRED', 'Request Expired',
        'ABC Electricals didn\'t answer in time. Your 250 points are back.', r.id, 'RedeemCancelled'),
    ]);
    await db.sql(`select app.job_timers()`);
    assert.equal((await outbox(r.id)).length, 3);
  });

  test('auto-complete, run lazily by the receiver\'s own request, pushes to both', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    await db.advanceHours(3);
    await db.ok({ uid: dealer }, 'get_wallet');                                 // runs his due timers
    assert.equal((await db.one(`select completed_by from app.redemptions where id = $1`, [r.id])).completed_by, 'AUTO');
    const rows = await outbox(r.id);
    assert.deepEqual(rows.map((x) => x.event), ['REDEMPTION_REQUEST', 'CASH_GIVEN', 'REDEMPTION_AUTO_COMPLETED', 'REDEMPTION_AUTO_COMPLETED']);
    assert.deepEqual(of(rows, 'REDEMPTION_AUTO_COMPLETED'), [
      push(dealer, 'REDEMPTION_AUTO_COMPLETED', 'Redemption Complete',
        '₹100 to Nabil completed automatically. 100 points added.', r.id, 'DealerRequestDetail'),
      push(el, 'REDEMPTION_AUTO_COMPLETED', 'Redemption Complete',
        'Your ₹100 redemption with ABC Electricals completed automatically.', r.id, 'RedeemDone'),
    ]);
  });

  test('a dispute pushes to both; the admin\'s decision pushes the outcome to both', async () => {
    const { el, dealer } = await cast();
    const a = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 400 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: a.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: el }, 'report_cash_not_received', { id: a.id });
    await db.ok({ uid: el }, 'report_cash_not_received', { id: a.id });         // again: nothing more
    assert.deepEqual(of(await outbox(a.id), 'REDEMPTION_DISPUTED'), [
      push(dealer, 'REDEMPTION_DISPUTED', 'Cash Disputed',
        'Nabil says the ₹400 cash wasn\'t received. Pantan will review it.', a.id, 'DealerReported'),
      push(el, 'REDEMPTION_DISPUTED', 'Dispute Raised',
        'Your report on ₹400 with ABC Electricals is with Pantan. Your points are held until it\'s resolved.', a.id, 'RedeemDisputed'),
    ]);
    await db.ok(admin, 'admin_resolve_dispute', { id: a.id, to: 'REDEEMER' });
    assert.deepEqual(of(await outbox(a.id), 'DISPUTE_RESOLVED'), [
      push(dealer, 'DISPUTE_RESOLVED', 'Dispute Resolved', 'Resolved: the 400 points went back to Nabil.', a.id, 'DealerReported'),
      push(el, 'DISPUTE_RESOLVED', 'Dispute Resolved', 'Resolved: the 400 points went back to you.', a.id, 'RedeemDisputed'),
    ]);

    const b = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 150 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: b.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: el }, 'report_cash_not_received', { id: b.id });
    await db.ok(admin, 'admin_resolve_dispute', { id: b.id, to: 'RECEIVER' });
    assert.deepEqual(of(await outbox(b.id), 'DISPUTE_RESOLVED'), [
      push(dealer, 'DISPUTE_RESOLVED', 'Dispute Resolved', 'Resolved: 150 points went to you.', b.id, 'DealerReported'),
      push(el, 'DISPUTE_RESOLVED', 'Dispute Resolved', 'Resolved: 150 points went to ABC Electricals.', b.id, 'RedeemDisputed'),
    ]);
  });

  test('D2S: the dealer redeems with his distributor; the D2S screens and names', async () => {
    const { dealer, dist } = await cast();
    const done = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: dist, points: 2500 });
    await db.ok({ uid: dist }, 'answer_redemption', { id: done.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: dealer }, 'confirm_cash_received', { id: done.id });
    assert.deepEqual((await outbox(done.id)).map((x) => [x.uid, x.event, x.title, x.data.screen]), [
      [dist, 'REDEMPTION_REQUEST', 'Cash Request', 'DistRequestDetail'],
      [dealer, 'CASH_GIVEN', 'Cash Given', 'DealerSettleWaiting'],
      [dist, 'REDEMPTION_COMPLETED', 'Cash Confirmed', 'DistRequestDetail'],
      [dealer, 'REDEMPTION_COMPLETED', 'Redemption Complete', 'DealerSettleDone'],
    ]);
    assert.equal(of(await outbox(done.id), 'REDEMPTION_COMPLETED')[0].body,
      'ABC Electricals confirmed receiving ₹2,500. 2,500 points added to your account.');
    assert.equal(of(await outbox(done.id), 'REDEMPTION_COMPLETED')[1].body, '₹2,500 received from PQR Distributors. 2,500 points redeemed.');

    const late = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: dist, points: 10 });
    await db.advanceHours(0.5);
    await db.sql(`select app.job_timers()`);
    assert.deepEqual(of(await outbox(late.id), 'REDEMPTION_EXPIRED').map((x) => [x.uid, x.body, x.data.screen]), [
      [dist, 'The ₹10 request from ABC Electricals expired.', 'DistRequestDetail'],
      [dealer, 'PQR Distributors didn\'t answer in time. Your 10 points are back.', 'DealerSettleCancelled'],
    ]);

    const d = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: dist, points: 20 });
    await db.ok({ uid: dist }, 'answer_redemption', { id: d.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: dealer }, 'report_cash_not_received', { id: d.id });
    await db.ok(admin, 'admin_resolve_dispute', { id: d.id, to: 'RECEIVER' });
    assert.deepEqual((await outbox(d.id)).slice(2).map((x) => [x.uid, x.event, x.data.screen]), [
      [dist, 'REDEMPTION_DISPUTED', 'DistReported'],
      [dealer, 'REDEMPTION_DISPUTED', 'RedeemDisputed'],
      [dist, 'DISPUTE_RESOLVED', 'DistReported'],
      [dealer, 'DISPUTE_RESOLVED', 'RedeemDisputed'],
    ]);
    assert.equal(of(await outbox(d.id), 'DISPUTE_RESOLVED')[1].body, 'Resolved: 20 points went to PQR Distributors.');
  });

  test('claims: paid and rejected push to the distributor and open the claim; reviews don\'t push', async () => {
    const { dist } = await cast();
    const paid = (await db.ok({ uid: dist }, 'create_claim', { points: 1500 })).id as string;
    await db.ok(admin, 'admin_review_claim', { id: paid });
    await db.ok(admin, 'admin_approve_claim', { id: paid });
    assert.deepEqual(await claimOutbox(paid), []);
    await db.ok(admin, 'admin_pay_claim', { id: paid, paymentRef: 'UTR0001' });
    assert.deepEqual(await claimOutbox(paid), [{
      uid: dist, event: 'CLAIM_PAID', title: 'Claim Paid', body: `Pantan paid claim ${paid}: ₹1,500.`,
      data: { kind: 'CLAIM_PAID', claimId: paid, screen: 'DistClaimDone' },
    }]);
    assert.equal((await db.one(`select redemption_id from app.push_outbox where claim_id = $1`, [paid])).redemption_id, null);

    const rejected = (await db.ok({ uid: dist }, 'create_claim', { points: 500 })).id as string;
    await db.ok(admin, 'admin_reject_claim', { id: rejected, reason: 'Invoice unreadable.' });
    assert.deepEqual(await claimOutbox(rejected), [{
      uid: dist, event: 'CLAIM_REJECTED', title: 'Claim Rejected',
      body: `Claim ${rejected} was rejected: Invoice unreadable. Your 500 points are back.`,
      data: { kind: 'CLAIM_REJECTED', claimId: rejected, screen: 'DistClaimDone' },
    }]);
  });

  test('paused or deviceless recipients get none; the other side still does', async () => {
    const { el, dealer, dist, k } = await cast();
    // The dealer is paused: the electrician still hears his request expired.
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.ok(admin, 'admin_set_user_status', { uid: dealer, action: 'PAUSE', reason: 'Checking' });
    await db.advanceHours(0.5);
    await db.sql(`select app.job_timers()`);
    assert.deepEqual((await outbox(r.id)).map((x) => [x.uid, x.event]), [[dealer, 'REDEMPTION_REQUEST'], [el, 'REDEMPTION_EXPIRED']]);
    await db.ok(admin, 'admin_set_user_status', { uid: dealer, action: 'RESUME' });

    // The electrician logged out: the dealer still hears it completed.
    await db.ok({ uid: el }, 'unregister_push_token', { token: tok(`el${k}`) });
    const c = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: c.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: el }, 'confirm_cash_received', { id: c.id });
    assert.deepEqual((await outbox(c.id)).map((x) => [x.uid, x.event]), [[dealer, 'REDEMPTION_REQUEST'], [dealer, 'REDEMPTION_COMPLETED']]);

    // A paused distributor's claim is still paid, without a push; one without a device neither.
    const claim = (await db.ok({ uid: dist }, 'create_claim', { points: 100 })).id as string;
    await db.ok(admin, 'admin_set_user_status', { uid: dist, action: 'PAUSE', reason: 'Checking' });
    await db.ok(admin, 'admin_pay_claim', { id: claim });
    assert.deepEqual(await claimOutbox(claim), []);
    await db.ok(admin, 'admin_set_user_status', { uid: dist, action: 'RESUME' });
    await db.ok({ uid: dist }, 'unregister_push_token', { token: tok(`ds${k}`) });
    const claim2 = (await db.ok({ uid: dist }, 'create_claim', { points: 100 })).id as string;
    await db.ok(admin, 'admin_reject_claim', { id: claim2, reason: 'Duplicate' });
    assert.deepEqual(await claimOutbox(claim2), []);
  });
});

describe('a failing push never fails the operation (ADR-0018)', () => {
  let db: TestDb;
  let admin: Caller;

  before(async () => {
    db = await TestDb.create();
    await db.setClock(NOW);
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
  });
  after(() => db.close());

  test('the handshake, the timers and the admin\'s operations carry on without their pushes', async () => {
    const dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0501', username: 'fdist', business: 'PQR Distributors' });
    const el = await db.user('ELECTRICIAN', { publicId: 'EL-26001', username: 'fel', name: 'Nabil' });
    const dealer = await db.user('DEALER', { publicId: 'DL-5501', username: 'fdl', business: 'ABC Electricals', linkedTo: dist });
    await db.grant(el, 1000);
    await db.grant(dist, 1000);
    for (const [uid, t] of [[el, 'fel'], [dealer, 'fdl'], [dist, 'fds']]) await db.ok({ uid }, 'register_push_token', { token: tok(t) });
    // Break the outbox: every enqueue now raises.
    await db.exec(`create or replace function app.push_insert(p_to app.profiles, p_event text, p_redemption_id text,
                     p_claim_id text, p_title text, p_body text, p_data jsonb) returns void
                   language plpgsql set search_path = '' as $$ begin raise exception 'outbox is down'; end $$;`);

    const a = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: a.id, answer: 'GIVE_CASH' });
    assert.equal((await db.ok({ uid: el }, 'report_cash_not_received', { id: a.id })).state, 'DISPUTED');
    assert.equal((await db.ok(admin, 'admin_resolve_dispute', { id: a.id, to: 'REDEEMER' })).state, 'RESOLVED_REDEEMER');

    const b = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.advanceHours(0.5);
    assert.equal(Number((await db.one(`select app.job_timers() as n`)).n), 1);
    assert.equal((await db.ok({ uid: el }, 'get_redemption', { id: b.id })).returnReason, 'EXPIRED');

    const c = (await db.ok({ uid: dist }, 'create_claim', { points: 100 })).id;
    assert.equal((await db.ok(admin, 'admin_pay_claim', { id: c })).status, 'PAID');
    const d = (await db.ok({ uid: dist }, 'create_claim', { points: 100 })).id;
    assert.equal((await db.ok(admin, 'admin_reject_claim', { id: d, reason: 'No' })).status, 'REJECTED');
    assert.equal((await db.sql(`select 1 from app.push_outbox`)).length, 0);
  });
});
