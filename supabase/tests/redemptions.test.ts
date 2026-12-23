/**
 * Redemption (build spec §10.2, ADR-0014 §1): the cash handshake. The redeemer's points go on
 * hold, the receiver taps Give cash (or Decline), the redeemer slides to confirm (or says he didn't
 * get the cash), with timers for an unanswered request and an unconfirmed one. Also the partner
 * checks, and the pre-ADR-0014 cancel-return path that cancelled rows still follow.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { TestDb } from './harness.ts';

describe('redemption', () => {
  let db: TestDb;
  let n = 0;
  let distributor: string;
  let otherDistributor: string;
  const id4 = () => String(++n).padStart(4, '0');

  /** A fresh electrician with points, and a fresh dealer linked to PQR Distributors. */
  async function cast(points = 1000) {
    const k = id4();
    const electrician = await db.user('ELECTRICIAN', { publicId: `EL-1${k}`, username: `e${k}`, name: 'Nabil' });
    const dealer = await db.user('DEALER', { publicId: `DL-${k}`, username: `d${k}`, name: 'Amit Shaw', business: 'ABC Electricals', linkedTo: distributor });
    await db.grant(electrician, points);
    return { electrician, dealer, dealerId: `DL-${k}` };
  }

  /** A redemption cancelled before ADR-0014: CANCELLED_RETURNING, with the 24-hour timer. */
  async function legacyCancel(id: string) {
    await db.sql(
      `update app.redemptions set state = 'CANCELLED_RETURNING', cancelled_at = app.clock(), answer_by = null,
              return_at = app.clock() + interval '24 hours', report_deadline = app.clock() + interval '24 hours'
       where id = $1`,
      [id],
    );
    await db.sql(`select app.sync_redemption_ledger(r) from app.redemptions r where r.id = $1`, [id]);
  }

  before(async () => {
    db = await TestDb.create();
    distributor = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', name: 'Sanjay Bose', business: 'PQR Distributors' });
    otherDistributor = await db.user('DISTRIBUTOR', { publicId: 'DS-0999', username: 'xyz', name: 'Ramesh Gupta', business: 'XYZ Distributors', city: 'Siliguri' });
  });
  beforeEach(() => db.setClock('2026-11-20T06:00:00Z'));
  after(() => db.close());

  test('hold, give cash, confirm: points move only when the redeemer confirms', async () => {
    const { electrician, dealer, dealerId } = await cast();
    const partner = await db.ok({ uid: electrician }, 'resolve_partner_qr', { payload: `PANTAN:D:${dealerId}`, expect: 'DEALER' });
    assert.equal(partner.name, 'ABC Electricals');
    const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: partner.uid, points: 500 });
    assert.equal(r.state, 'HELD');
    assert.match(r.id, /^RD-\d{5}$/);
    assert.equal(r.kind, 'E2D');
    // Waiting for the dealer's answer: 15 minutes, and no auto-complete yet.
    assert.equal(r.answerBy, '2026-11-20T06:15:00.000Z');
    assert.equal(r.autoCompleteAt, undefined);
    assert.deepEqual(await db.wallet(electrician), { available: 500, on_hold: 500, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    assert.equal((await db.wallet(dealer)).available, 0);

    const incoming = await db.ok({ uid: dealer }, 'list_incoming_redemptions');
    assert.equal(incoming.inProgress[0].id, r.id);
    assert.equal(incoming.inProgress[0].redeemer.name, 'Nabil');
    const qr = await db.ok({ uid: dealer }, 'get_my_qr');
    assert.equal(qr.payload, `PANTAN:D:${dealerId}`);
    assert.equal(qr.inProgress.id, r.id);
    assert.equal(qr.todayCount, 1);
    assert.equal(qr.todayAmount, 500);
    const started = (await db.ok({ uid: dealer }, 'get_notifications'))[0];
    assert.equal(started.body, 'Nabil wants ₹500 cash for 500 points. Give the cash or decline within 15 minutes.');

    // Nobody confirms before the dealer gives the cash; the dealer never confirms.
    const early = await db.api({ uid: electrician }, 'confirm_cash_received', { id: r.id });
    assert.deepEqual([early.error?.code, early.error?.meta.reason], ['INVALID_STATE', 'WAITING_FOR_RECEIVER']);
    const notMine = await db.api({ uid: dealer }, 'confirm_cash_received', { id: r.id });
    assert.equal(notMine.error?.code, 'INVALID_STATE');
    assert.equal(notMine.error?.meta.reason, 'NOT_REDEEMER');

    await db.advanceHours(0.1);
    const given = await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    assert.equal(given.state, 'CASH_GIVEN');
    assert.equal(given.cashGivenAt, '2026-11-20T06:06:00.000Z');
    assert.equal(given.autoCompleteAt, '2026-11-20T08:06:00.000Z');
    // Give cash moves nothing.
    assert.deepEqual(await db.wallet(electrician), { available: 500, on_hold: 500, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    assert.equal((await db.wallet(dealer)).available, 0);

    const done = await db.ok({ uid: electrician }, 'confirm_cash_received', { id: r.id });
    assert.equal(done.state, 'COMPLETED');
    assert.equal(done.completedBy, 'REDEEMER');
    assert.deepEqual(await db.wallet(electrician), { available: 500, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    assert.equal((await db.wallet(dealer)).available, 500);
    // Confirming twice is harmless.
    assert.equal((await db.ok({ uid: electrician }, 'confirm_cash_received', { id: r.id })).state, 'COMPLETED');

    const mine = await db.ok({ uid: electrician }, 'get_ledger', { filter: 'REDEEMED' });
    assert.equal(mine.items[0].title, 'Reward Redeemed');
    assert.equal(mine.items[0].subtitle, '₹500 cash · ABC Electricals');
    assert.equal(mine.items[0].status, 'done');
    const theirs = await db.ok({ uid: dealer }, 'get_ledger', { filter: 'EARNED' });
    assert.equal(theirs.items[0].title, 'From Nabil');
    assert.equal(theirs.items[0].subtitle, 'Gave ₹500 cash');
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('the redeem checks: minimum, balance, one open at a time, whole numbers', async () => {
    const { electrician, dealer } = await cast(300);
    const below = await db.api({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 50 });
    assert.equal(below.error?.code, 'BELOW_MIN');
    assert.equal(below.error?.meta.min, 100);
    const over = await db.api({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 301 });
    assert.equal(over.error?.code, 'INSUFFICIENT');
    assert.equal(over.error?.meta.available, 300);
    assert.equal((await db.api({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 150.5 })).error?.code, 'VALIDATION');
    assert.equal((await db.api({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: '150' })).error?.code, 'VALIDATION');
    const first = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 100 });
    const second = await db.api({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 100 });
    assert.equal(second.error?.code, 'ACTIVE_EXISTS');
    assert.equal(second.error?.meta.redemptionId, first.id);
    // Still open once the cash is given.
    await db.ok({ uid: dealer }, 'answer_redemption', { id: first.id, answer: 'GIVE_CASH' });
    assert.equal((await db.api({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 100 })).error?.code, 'ACTIVE_EXISTS');
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('cancel while waiting: the points come back at once; not after the cash is given', async () => {
    const { electrician, dealer } = await cast();
    const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 400 });
    await db.advanceHours(0.05);
    const c = await db.ok({ uid: electrician }, 'cancel_redemption', { id: r.id });
    assert.deepEqual([c.state, c.returnReason, c.returnedAt, c.cancelledAt],
      ['RETURNED', 'CANCELLED', '2026-11-20T06:03:00.000Z', '2026-11-20T06:03:00.000Z']);
    assert.deepEqual(await db.wallet(electrician), { available: 1000, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    // Cancelling twice is harmless.
    assert.equal((await db.ok({ uid: electrician }, 'cancel_redemption', { id: r.id })).state, 'RETURNED');
    const memo = (await db.ok({ uid: dealer }, 'get_ledger', { filter: 'ALL' })).items[0];
    assert.deepEqual([memo.title, memo.subtitle, memo.struck], ['Request Cancelled', 'Nabil · Cancelled by electrician', true]);
    const mine = (await db.ok({ uid: electrician }, 'get_ledger', { filter: 'ALL' })).items[0];
    assert.deepEqual([mine.title, mine.subtitle, mine.struck], ['Redemption Cancelled', 'ABC Electricals · Cancelled by you · points returned', true]);
    const told = (await db.ok({ uid: dealer }, 'get_notifications'))[0];
    assert.deepEqual([told.type, told.body], ['REDEMPTION_CANCELLED', "Nabil cancelled the ₹400 request. Don't give the cash."]);
    // The dealer can't answer a cancelled request.
    const late = await db.api({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    assert.deepEqual([late.error?.code, late.error?.meta.reason], ['INVALID_STATE', 'CANCELLED']);

    const r2 = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 300 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r2.id, answer: 'GIVE_CASH' });
    const refused = await db.api({ uid: electrician }, 'cancel_redemption', { id: r2.id });
    assert.deepEqual([refused.error?.code, refused.error?.meta.state], ['INVALID_STATE', 'CASH_GIVEN']);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('"I didn\'t get the cash": the points freeze, then Pantan decides', async () => {
    const admin = await db.authUser('admin@pantan.example', { admin: true });
    for (const to of ['RECEIVER', 'REDEEMER'] as const) {
      const { electrician, dealer } = await cast();
      const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 200 });
      // Only after Give cash, and only the redeemer.
      assert.equal((await db.api({ uid: electrician }, 'report_cash_not_received', { id: r.id })).error?.code, 'INVALID_STATE');
      await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
      assert.equal((await db.api({ uid: dealer }, 'report_cash_not_received', { id: r.id })).error?.meta.reason, 'NOT_REDEEMER');
      await db.advanceHours(0.05);
      const d = await db.ok({ uid: electrician }, 'report_cash_not_received', { id: r.id });
      assert.deepEqual([d.state, d.disputedBy], ['DISPUTED', 'REDEEMER']);
      assert.equal((await db.ok({ uid: electrician }, 'report_cash_not_received', { id: r.id })).state, 'DISPUTED');
      assert.deepEqual(await db.wallet(electrician), { available: 800, on_hold: 0, frozen: 200, in_claims: 0, lifetime_earned: 1000 });
      // Not a reported cancellation, so no fraud flag on the electrician.
      assert.equal((await db.sql(`select 1 from app.fraud_flags where uid = $1`, [electrician])).length, 0);
      const told = (await db.ok({ uid: dealer }, 'get_notifications'))[0];
      assert.deepEqual([told.type, told.title, told.deepLink], ['REDEMPTION_DISPUTED', 'Cash Not Received', { screen: 'DealerRequestDetail', params: { id: r.id } }]);
      const memo = (await db.ok({ uid: dealer }, 'get_ledger', { filter: 'ALL' })).items[0];
      assert.deepEqual([memo.title, memo.subtitle, memo.status], ['Cash Disputed', 'Nabil · Says cash not received', 'review']);
      const out = await db.ok({ uid: admin, admin: true }, 'admin_resolve_dispute', { id: r.id, to });
      assert.equal(out.state, `RESOLVED_${to}`);
      const w = await db.wallet(electrician);
      assert.equal(w.frozen, 0);
      assert.equal(w.available, to === 'RECEIVER' ? 800 : 1000);
      assert.equal((await db.wallet(dealer)).available, to === 'RECEIVER' ? 200 : 0);
    }
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('a redemption cancelled before ADR-0014 keeps its 24-hour return and report window', async () => {
    const admin = await db.authUser('admin2@pantan.example', { admin: true });
    // Returned by the timer.
    const a = await cast();
    const r = await db.ok({ uid: a.electrician }, 'create_redemption', { partnerId: a.dealer, points: 400 });
    await legacyCancel(r.id);
    assert.equal((await db.wallet(a.electrician)).on_hold, 400);
    // Cancelling again is harmless.
    assert.equal((await db.ok({ uid: a.electrician }, 'cancel_redemption', { id: r.id })).state, 'CANCELLED_RETURNING');
    await db.advanceHours(25);
    const back = await db.ok({ uid: a.electrician }, 'get_redemption', { id: r.id });
    assert.deepEqual([back.state, back.returnReason], ['RETURNED', 'CANCELLED']);
    assert.deepEqual(await db.wallet(a.electrician), { available: 1000, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    assert.equal((await db.api({ uid: a.dealer }, 'report_cash_given', { id: r.id })).error?.code, 'WINDOW_CLOSED');

    // Reported by the dealer within the window, then resolved.
    await db.setClock('2026-11-20T06:00:00Z');
    const b = await cast();
    const r2 = await db.ok({ uid: b.electrician }, 'create_redemption', { partnerId: b.dealer, points: 200 });
    await legacyCancel(r2.id);
    const d = await db.ok({ uid: b.dealer }, 'report_cash_given', { id: r2.id });
    assert.deepEqual([d.state, d.disputedBy], ['DISPUTED', 'RECEIVER']);
    assert.deepEqual(await db.wallet(b.electrician), { available: 800, on_hold: 0, frozen: 200, in_claims: 0, lifetime_earned: 1000 });
    assert.equal((await db.one(`select reported_cancels from app.fraud_flags where uid = $1`, [b.electrician])).reported_cancels, 1);
    assert.equal((await db.ok({ uid: admin, admin: true }, 'admin_resolve_dispute', { id: r2.id, to: 'RECEIVER' })).state, 'RESOLVED_RECEIVER');
    assert.equal((await db.wallet(b.dealer)).available, 200);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('a report window closes after 24 hours even before the timer runs', async () => {
    const { electrician, dealer } = await cast();
    const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 100 });
    await legacyCancel(r.id);
    // Move the return timer out of the way so only the deadline check is tested.
    await db.sql(`update app.redemptions set return_at = return_at + interval '2 days' where id = $1`, [r.id]);
    await db.advanceHours(24.5);
    assert.equal((await db.api({ uid: dealer }, 'report_cash_given', { id: r.id })).error?.code, 'WINDOW_CLOSED');
  });

  test('once the cash is given, the redemption auto-completes after AUTO_COMPLETE_HOURS', async () => {
    const { electrician, dealer } = await cast();
    const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 300 });
    await db.advanceHours(0.1);
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    await db.advanceHours(3);
    assert.equal(await db.one(`select app.job_timers() as n`).then((x) => x.n >= 1), true);
    const done = await db.ok({ uid: electrician }, 'get_redemption', { id: r.id });
    assert.equal(done.state, 'COMPLETED');
    assert.equal(done.completedBy, 'AUTO');
    assert.equal(done.completedAt, '2026-11-20T08:06:00.000Z');
    // Cancelling after the auto-complete time is too late.
    assert.equal((await db.api({ uid: electrician }, 'cancel_redemption', { id: r.id })).error?.code, 'INVALID_STATE');
    const note = (await db.ok({ uid: electrician }, 'get_notifications'))[0];
    assert.equal(note.body, 'Your ₹300 redemption at ABC Electricals was completed automatically.');
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('a dealer redeems only with their linked distributor, and not while paused', async () => {
    const { dealer } = await cast();
    await db.grant(dealer, 5000);
    const wrong = await db.api({ uid: dealer }, 'resolve_partner_qr', { payload: 'PANTAN:S:DS-0999', expect: 'DISTRIBUTOR' });
    assert.equal(wrong.error?.code, 'NOT_LINKED');
    assert.equal(wrong.error?.meta.linked.publicId, 'DS-0417');
    assert.equal(wrong.error?.message, 'This is not your linked distributor (PQR Distributors · DS-0417).');
    assert.equal((await db.api({ uid: dealer }, 'resolve_partner_qr', { payload: 'PANTAN:D:DL-0001', expect: 'DISTRIBUTOR' })).error?.code, 'INVALID');

    await db.ok({ uid: distributor }, 'set_taking_redemptions', { on: false });
    const paused = await db.api({ uid: dealer }, 'create_redemption', { partnerId: 'ds0417', points: 1 });
    assert.equal(paused.error?.code, 'PAUSED');
    await db.ok({ uid: distributor }, 'set_taking_redemptions', { on: true });

    // No minimum for dealers.
    const r = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: 'DS-0417', points: 1 });
    assert.equal(r.kind, 'D2S');
    assert.match(r.id, /^ST-\d{4}$/);
    void otherDistributor;
  });

  test('strangers can’t see or act on someone else’s redemption', async () => {
    const { electrician, dealer } = await cast();
    const stranger = (await cast()).electrician;
    const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 100 });
    assert.equal((await db.api({ uid: stranger }, 'get_redemption', { id: r.id })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api({ uid: stranger }, 'cancel_redemption', { id: r.id })).error?.code, 'NOT_FOUND');
    const otherDealer = (await cast()).dealer;
    assert.equal((await db.api({ uid: otherDealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' })).error?.code, 'NOT_FOUND');
  });
});
