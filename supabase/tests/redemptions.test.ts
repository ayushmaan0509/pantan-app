/**
 * Redemption (build spec §10.2): hold-and-confirm, cancel-and-return, report, dispute,
 * timers, and the partner checks. The receiver never approves or rejects.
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
    const electrician = await db.user('ELECTRICIAN', { publicId: `PAN-1${k}`, username: `e${k}`, name: 'Nabil' });
    const dealer = await db.user('DEALER', { publicId: `DL-${k}`, username: `d${k}`, name: 'Amit Shaw', business: 'ABC Electricals', linkedTo: distributor });
    await db.grant(electrician, points);
    return { electrician, dealer, dealerId: `DL-${k}` };
  }

  before(async () => {
    db = await TestDb.create();
    distributor = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', name: 'Sanjay Bose', business: 'PQR Distributors' });
    otherDistributor = await db.user('DISTRIBUTOR', { publicId: 'DS-0999', username: 'xyz', name: 'Ramesh Gupta', business: 'XYZ Distributors', city: 'Siliguri' });
  });
  beforeEach(() => db.setClock('2026-11-20T06:00:00Z'));
  after(() => db.close());

  test('hold and confirm: points move only when the redeemer confirms', async () => {
    const { electrician, dealer, dealerId } = await cast();
    const partner = await db.ok({ uid: electrician }, 'resolve_partner_qr', { payload: `PANTAN:D:${dealerId}`, expect: 'DEALER' });
    assert.equal(partner.name, 'ABC Electricals');
    const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: partner.uid, points: 500 });
    assert.equal(r.state, 'HELD');
    assert.match(r.id, /^RD-\d{5}$/);
    assert.equal(r.kind, 'E2D');
    assert.equal(r.autoCompleteAt, '2026-11-20T08:00:00.000Z');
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
    assert.equal(started.body, 'Nabil is redeeming 500 points. Give ₹500 cash at the counter.');

    // The receiver can't confirm.
    const notMine = await db.api({ uid: dealer }, 'confirm_cash_received', { id: r.id });
    assert.equal(notMine.error?.code, 'INVALID_STATE');
    assert.equal(notMine.error?.meta.reason, 'NOT_REDEEMER');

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

  test('the redeem checks: minimum, balance, one at a time, whole numbers', async () => {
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
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('cancel: points come back after 24 hours unless the receiver reports', async () => {
    const { electrician, dealer } = await cast();
    const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 400 });
    const c = await db.ok({ uid: electrician }, 'cancel_redemption', { id: r.id });
    assert.equal(c.state, 'CANCELLED_RETURNING');
    assert.equal(c.returnAt, '2026-11-21T06:00:00.000Z');
    assert.equal((await db.wallet(electrician)).on_hold, 400);
    const memo = (await db.ok({ uid: dealer }, 'get_ledger', { filter: 'ALL' })).items[0];
    assert.equal(memo.title, 'Request Cancelled');
    assert.equal(memo.struck, true);

    await db.advanceHours(25);
    // Any call by either party runs the due timer first.
    const back = await db.ok({ uid: electrician }, 'get_redemption', { id: r.id });
    assert.equal(back.state, 'RETURNED');
    assert.deepEqual(await db.wallet(electrician), { available: 1000, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    const late = await db.api({ uid: dealer }, 'report_cash_given', { id: r.id });
    assert.equal(late.error?.code, 'WINDOW_CLOSED');
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('report and dispute: points freeze, then Pantan decides', async () => {
    const admin = await db.authUser('admin@pantan.example', { admin: true });
    for (const to of ['RECEIVER', 'REDEEMER'] as const) {
      const { electrician, dealer } = await cast();
      const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 200 });
      await db.ok({ uid: electrician }, 'cancel_redemption', { id: r.id });
      const d = await db.ok({ uid: dealer }, 'report_cash_given', { id: r.id });
      assert.equal(d.state, 'DISPUTED');
      assert.deepEqual(await db.wallet(electrician), { available: 800, on_hold: 0, frozen: 200, in_claims: 0, lifetime_earned: 1000 });
      assert.equal((await db.one(`select reported_cancels from app.fraud_flags where uid = $1`, [electrician])).reported_cancels, 1);
      const out = await db.ok({ uid: admin, admin: true }, 'admin_resolve_dispute', { id: r.id, to });
      assert.equal(out.state, `RESOLVED_${to}`);
      const w = await db.wallet(electrician);
      assert.equal(w.frozen, 0);
      assert.equal(w.available, to === 'RECEIVER' ? 800 : 1000);
      assert.equal((await db.wallet(dealer)).available, to === 'RECEIVER' ? 200 : 0);
    }
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('a report window closes after 24 hours even before the timer runs', async () => {
    const { electrician, dealer } = await cast();
    const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 100 });
    await db.ok({ uid: electrician }, 'cancel_redemption', { id: r.id });
    // Move the return timer out of the way so only the deadline check is tested.
    await db.sql(`update app.redemptions set return_at = return_at + interval '2 days' where id = $1`, [r.id]);
    await db.advanceHours(24.5);
    assert.equal((await db.api({ uid: dealer }, 'report_cash_given', { id: r.id })).error?.code, 'WINDOW_CLOSED');
  });

  test('a held redemption auto-completes after AUTO_COMPLETE_HOURS', async () => {
    const { electrician, dealer } = await cast();
    const r = await db.ok({ uid: electrician }, 'create_redemption', { partnerId: dealer, points: 300 });
    await db.advanceHours(3);
    assert.equal(await db.one(`select app.job_timers() as n`).then((x) => x.n >= 1), true);
    const done = await db.ok({ uid: electrician }, 'get_redemption', { id: r.id });
    assert.equal(done.state, 'COMPLETED');
    assert.equal(done.completedBy, 'AUTO');
    assert.equal(done.completedAt, '2026-11-20T08:00:00.000Z');
    // Cancelling after the auto-complete time is too late.
    assert.equal((await db.api({ uid: electrician }, 'cancel_redemption', { id: r.id })).error?.code, 'INVALID_STATE');
    const note = (await db.ok({ uid: electrician }, 'get_notifications'))[0];
    assert.equal(note.body, 'Your ₹300 redemption at ABC Electricals was completed automatically.');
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
  });
});
