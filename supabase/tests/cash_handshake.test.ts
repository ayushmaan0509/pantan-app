/**
 * The cash handshake (ADR-0014 §1), beyond redemptions.test.ts: Decline and expiry, the redemption
 * JSON while open, who is told what (with deep links) on both legs, the lock, and receivers who
 * can't take a cash request (awaiting approval, paused or closed).
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check } from './shape.ts';

const PartyRef = { uid: 'string', role: 'string', publicId: 'string', name: 'string', 'mobile?': 'string', location: 'string' };
const Redemption = {
  id: 'string', kind: 'E2D|D2S', redeemer: PartyRef, receiver: PartyRef, points: 'int',
  state: 'HELD|CASH_GIVEN|COMPLETED|CANCELLED_RETURNING|RETURNED|DISPUTED|RESOLVED_RECEIVER|RESOLVED_REDEEMER',
  createdAt: 'iso', 'answerBy?': 'iso', 'cashGivenAt?': 'iso', 'autoCompleteAt?': 'iso', 'completedAt?': 'iso',
  'completedBy?': 'REDEEMER|AUTO', 'cancelledAt?': 'iso', 'returnAt?': 'iso', 'reportDeadline?': 'iso', 'reportedAt?': 'iso',
  'returnedAt?': 'iso', 'returnReason?': 'CANCELLED|DECLINED|EXPIRED', 'disputedBy?': 'RECEIVER|REDEEMER',
  'resolvedAt?': 'iso', 'resolution?': 'RECEIVER|REDEEMER',
};

describe('cash handshake (ADR-0014 §1)', () => {
  const NOW = '2026-12-17T06:00:00.000Z';
  let db: TestDb;
  let admin: Caller;
  let dist: string;
  let n = 0;

  const k4 = () => String(++n).padStart(4, '0');
  /** A fresh electrician with points and a fresh dealer (with points too) linked to PQR. */
  async function cast() {
    const k = k4();
    const el = await db.user('ELECTRICIAN', { publicId: `EL-1${k}`, username: `e${k}`, name: 'Nabil' });
    const dealer = await db.user('DEALER', { publicId: `DL-${k}`, username: `d${k}`, name: 'Amit Shaw', business: 'ABC Electricals', linkedTo: dist });
    await db.grant(el, 1000);
    await db.grant(dealer, 1000);
    return { el, dealer, dealerId: `DL-${k}` };
  }
  const latest = async (uid: string) => (await db.ok({ uid }, 'get_notifications'))[0];

  before(async () => {
    db = await TestDb.create();
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', name: 'Sanjay Bose', business: 'PQR Distributors' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('E2D: each step tells the person who must act next, with a link to the right screen', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 300 });
    check(r, Redemption);
    let note = await latest(dealer);
    assert.deepEqual([note.type, note.title, note.tone, note.icon, note.deepLink],
      ['REDEMPTION_STARTED', 'Cash Request', 'amber', 'cash', { screen: 'DealerRequestDetail', params: { id: r.id } }]);

    await db.advanceHours(0.05);
    const given = await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    check(given, Redemption);
    // Answering twice is harmless.
    assert.equal((await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' })).state, 'CASH_GIVEN');
    note = await latest(el);
    assert.deepEqual([note.type, note.title, note.body, note.deepLink], [
      'CASH_GIVEN', 'Cash Given', 'ABC Electricals gave you ₹300 cash. Slide to confirm you received it.',
      { screen: 'RedeemWaiting', params: { id: r.id } },
    ]);
    // Both sides' lists show it in progress; the redeemer's lock screen reads it.
    assert.equal((await db.ok({ uid: dealer }, 'list_incoming_redemptions')).inProgress[0].state, 'CASH_GIVEN');
    assert.equal((await db.ok({ uid: dealer }, 'get_my_qr')).inProgress.id, r.id);
    assert.deepEqual(((a) => [a.id, a.state])(await db.ok({ uid: el }, 'get_active_redemption')), [r.id, 'CASH_GIVEN']);
    // The redeemer still sees "collecting"; the dealer has no row until the points are his.
    const out = (await db.ok({ uid: el }, 'get_ledger', { filter: 'ALL' })).items[0];
    assert.equal(out.status, 'collecting');

    await db.advanceHours(0.05);
    await db.ok({ uid: el }, 'confirm_cash_received', { id: r.id });
    assert.equal((await latest(el)).type, 'REWARD_REDEEMED');
    assert.deepEqual(((x) => [x.type, x.deepLink])(await latest(dealer)), ['POINTS_RECEIVED', { screen: 'DealerHistory' }]);
    assert.equal(await db.ok({ uid: el }, 'get_active_redemption'), null);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('D2S: the same engine, with the dealer and distributor screens', async () => {
    const { dealer } = await cast();
    const st = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: 'DS-0417', points: 40 });
    assert.equal(st.kind, 'D2S');
    assert.deepEqual((await latest(dist)).deepLink, { screen: 'DistRequestDetail', params: { id: st.id } });
    await db.advanceHours(0.05);
    await db.ok({ uid: dist }, 'answer_redemption', { id: st.id, answer: 'GIVE_CASH' });
    assert.deepEqual(((x) => [x.type, x.deepLink])(await latest(dealer)), ['CASH_GIVEN', { screen: 'DealerSettleWaiting', params: { id: st.id } }]);
    // Only the receiver answers: not the redeemer (a dealer answers his own electricians' requests,
    // not his own), and another distributor can't see it.
    assert.equal((await db.api({ uid: dealer }, 'answer_redemption', { id: st.id, answer: 'DECLINE' })).error?.meta.reason, 'NOT_RECEIVER');
    const other = await db.user('DISTRIBUTOR', { publicId: 'DS-0999', username: 'xyz', business: 'XYZ Distributors' });
    assert.equal((await db.api({ uid: other }, 'answer_redemption', { id: st.id, answer: 'DECLINE' })).error?.code, 'NOT_FOUND');
    await db.advanceHours(0.05);
    assert.equal((await db.ok({ uid: dealer }, 'confirm_cash_received', { id: st.id })).state, 'COMPLETED');
    assert.equal((await db.wallet(dist)).available, 40);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('Decline: the points come back at once and the redeemer is told', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 200 });
    assert.equal((await db.api({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'MAYBE' })).error?.meta.field, 'answer');
    await db.advanceHours(0.05);
    const d = await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'DECLINE' });
    check(d, Redemption);
    assert.deepEqual([d.state, d.returnReason, d.returnedAt], ['RETURNED', 'DECLINED', '2026-12-17T06:03:00.000Z']);
    assert.deepEqual(await db.wallet(el), { available: 1000, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    assert.equal((await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'DECLINE' })).state, 'RETURNED');
    const late = await db.api({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    assert.deepEqual([late.error?.code, late.error?.meta.state], ['INVALID_STATE', 'RETURNED']);
    const note = await latest(el);
    assert.deepEqual([note.type, note.title, note.body, note.deepLink], [
      'REDEMPTION_DECLINED', 'Request Declined', 'ABC Electricals declined your ₹200 request. 200 points are back in your account.',
      { screen: 'RedeemCancelled', params: { id: r.id } },
    ]);
    const mine = (await db.ok({ uid: el }, 'get_ledger', { filter: 'ALL' })).items[0];
    assert.deepEqual([mine.title, mine.subtitle, mine.struck], ['Redemption Declined', 'ABC Electricals · Declined · points returned', true]);
    const memo = (await db.ok({ uid: dealer }, 'get_ledger', { filter: 'ALL' })).items[0];
    assert.deepEqual([memo.title, memo.subtitle, memo.struck], ['Request Declined', 'Nabil · Declined by you', true]);
    // He can redeem again straight away.
    await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('no answer in receiver_answer_minutes: the request expires and the points come back', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 150 });
    assert.equal(r.answerBy, '2026-12-17T06:15:00.000Z');
    await db.advanceHours(0.2); // 06:12, still open
    assert.equal((await db.ok({ uid: el }, 'get_redemption', { id: r.id })).state, 'HELD');
    await db.advanceHours(0.1); // 06:18
    // The redeemer's own next call runs the timer first, stamped with the deadline.
    const x = await db.ok({ uid: el }, 'get_redemption', { id: r.id });
    assert.deepEqual([x.state, x.returnReason, x.returnedAt], ['RETURNED', 'EXPIRED', '2026-12-17T06:15:00.000Z']);
    assert.equal((await db.wallet(el)).on_hold, 0);
    const note = await latest(el);
    assert.deepEqual([note.type, note.title, note.deepLink], ['REDEMPTION_EXPIRED', 'Request Expired', { screen: 'RedeemCancelled', params: { id: r.id } }]);
    const late = await db.api({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    assert.deepEqual([late.error?.code, late.error?.meta.reason], ['INVALID_STATE', 'EXPIRED']);
    const memo = (await db.ok({ uid: dealer }, 'get_ledger', { filter: 'ALL' })).items[0];
    assert.deepEqual([memo.title, memo.subtitle], ['Request Expired', 'Nabil · Not answered in time']);

    // The setting is Pantan's; the scheduled job expires requests nobody is looking at.
    await db.sql(`update app.settings set value = '5' where key = 'receiver_answer_minutes'`);
    try {
      const r2 = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
      assert.equal(r2.answerBy, '2026-12-17T06:23:00.000Z');
      await db.advanceHours(1);
      assert.ok((await db.one(`select app.job_timers() as n`)).n >= 1);
      assert.equal((await db.one(`select state from app.redemptions where id = $1`, [r2.id])).state, 'RETURNED');
    } finally {
      await db.sql(`update app.settings set value = '15' where key = 'receiver_answer_minutes'`);
    }
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('a dealer who is awaiting approval, paused or closed can’t take a cash request', async () => {
    const { el } = await cast();
    const cases: [string, string][] = [['PENDING_APPROVAL', 'PENDING_APPROVAL'], ['BLOCKED', 'PAUSED'], ['TERMINATED', 'TERMINATED']];
    for (const [status, reason] of cases) {
      const k = k4();
      const shop = await db.user('DEALER', { publicId: `DL-${k}`, username: `s${k}`, business: `Shop ${k}`, linkedTo: dist, status });
      for (const [op, args] of [
        ['resolve_partner_qr', { payload: `PANTAN:D:DL-${k}`, expect: 'DEALER' }],
        ['create_redemption', { partnerId: shop, points: 100 }],
      ] as [string, object][]) {
        const e = (await db.api({ uid: el }, op, args)).error;
        assert.deepEqual([e?.code, e?.meta.reason, e?.meta.partner.publicId], ['NOT_ACTIVE', reason, `DL-${k}`], `${status}: ${op}`);
      }
    }
    assert.equal((await db.api({ uid: el }, 'create_redemption', { partnerId: 'DL-9999', points: 100 })).error?.code, 'INVALID');
    assert.deepEqual(await db.wallet(el), { available: 1000, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
  });

  test('a dispute raised by the redeemer reaches the admin panel with who raised it', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 250 });
    await db.ok({ uid: dealer }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    await db.advanceHours(0.5);
    await db.ok({ uid: el }, 'report_cash_not_received', { id: r.id });
    const row = (await db.ok(admin, 'admin_list_disputes')).items.find((d: any) => d.id === r.id);
    assert.deepEqual([row.cashGivenAt, row.reportedAt, row.disputedBy, row.cancelledAt], [NOW, '2026-12-17T06:30:00.000Z', 'REDEEMER', undefined]);
    // The timer doesn't touch a dispute.
    await db.advanceHours(5);
    assert.equal((await db.ok({ uid: el }, 'get_redemption', { id: r.id })).state, 'DISPUTED');
    // The redeemer's app is unlocked: nothing is open, the dispute shows on its own.
    assert.equal((await db.ok({ uid: el }, 'get_active_redemption')).state, 'DISPUTED');
    await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 100 });
    assert.equal((await db.ok({ uid: el }, 'get_active_redemption')).state, 'HELD');
  });

  test('the new operations have limits and no flag: they finish what was started', async () => {
    const rows = await db.sql(`select op, access, roles, per_min, per_day, flags, audit from app.api_ops
                               where op in ('answer_redemption', 'report_cash_not_received') order by op`);
    assert.deepEqual(rows, [
      { op: 'answer_redemption', access: 'user', roles: ['DEALER', 'DISTRIBUTOR'], per_min: 20, per_day: 300, flags: null, audit: false },
      { op: 'report_cash_not_received', access: 'user', roles: ['ELECTRICIAN', 'DEALER'], per_min: 10, per_day: 60, flags: null, audit: false },
    ]);
    assert.equal((await db.one(`select value from app.settings where key = 'receiver_answer_minutes'`)).value, 15);
  });
});
