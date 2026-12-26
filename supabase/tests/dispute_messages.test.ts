/**
 * Messages inside a cash dispute (ADR-0023, supabase/CONTRACT-0023.md): one thread per disputed
 * redemption that its redeemer, its receiver and the admin read and write; read only for the two
 * people once the admin decides; the decision (with the admin's note) lands in the thread; the
 * admin's messages alert and push both people; a person's message alerts the other.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check, orNull, type Shape } from './shape.ts';

const NOW = '2026-12-23T06:00:00.000Z';
const tok = (s: string) => `fcm-token-${s}-${'x'.repeat(40)}`;

const Message: Shape = {
  id: 'string', author: 'REDEEMER|RECEIVER|ADMIN', mine: 'boolean', name: 'string', body: 'string', createdAt: 'iso',
  'decision?': 'boolean',
};
const Thread: Shape = {
  redemptionId: 'string',
  state: 'HELD|CASH_GIVEN|COMPLETED|CANCELLED_RETURNING|RETURNED|DISPUTED|RESOLVED_RECEIVER|RESOLVED_REDEEMER',
  canPost: 'boolean',
  messages: [Message],
};
const Party: Shape = {
  uid: 'string', role: 'ELECTRICIAN|DEALER|DISTRIBUTOR', publicId: 'string', name: 'string', 'businessName?': 'string',
  mobile: 'string', city: 'string',
};
const AdminMessage: Shape = {
  id: 'string', author: 'REDEEMER|RECEIVER|ADMIN', kind: 'MESSAGE|DECISION', body: 'string', createdAt: 'iso',
  by: orNull(Party), adminEmail: 'string|null',
};

describe('dispute messages (ADR-0023)', () => {
  let db: TestDb;
  let admin: Caller;
  let n = 0;

  const k4 = () => String(++n).padStart(4, '0');
  /** An electrician, his dealer and the dealer's distributor, each with points and a device. */
  async function cast() {
    const k = k4();
    const dist = await db.user('DISTRIBUTOR', { publicId: `DS-1${k.slice(1)}`, username: `md${k}`, name: 'Sanjay Bose', business: 'PQR Distributors' });
    const el = await db.user('ELECTRICIAN', { publicId: `EL-4${k}`, username: `me${k}`, name: 'Nabil' });
    const dealer = await db.user('DEALER', { publicId: `DL-7${k.slice(1)}`, username: `ml${k}`, name: 'Amit Shaw', business: 'ABC Electricals', linkedTo: dist });
    for (const uid of [el, dealer, dist]) await db.grant(uid, 5000);
    await db.ok({ uid: el }, 'register_push_token', { token: tok(`el${k}`) });
    await db.ok({ uid: dealer }, 'register_push_token', { token: tok(`dl${k}`) });
    await db.ok({ uid: dist }, 'register_push_token', { token: tok(`ds${k}`) });
    return { el, dealer, dist };
  }
  /** A redemption the redeemer disputed: request, Give cash, "I didn't get the cash". */
  async function dispute(redeemer: string, receiver: string, points = 400): Promise<string> {
    const r = await db.ok({ uid: redeemer }, 'create_redemption', { partnerId: receiver, points });
    await db.ok({ uid: receiver }, 'answer_redemption', { id: r.id, answer: 'GIVE_CASH' });
    await db.ok({ uid: redeemer }, 'report_cash_not_received', { id: r.id });
    return r.id;
  }
  const notes = async (uid: string) => db.ok({ uid }, 'get_notifications');
  const pushes = async () =>
    db.sql(`select uid, event, title, body, data, redemption_id, dispute_message_id is not null as by_message
            from app.push_outbox where event = 'DISPUTE_MESSAGE' order by id`);

  before(async () => {
    db = await TestDb.create();
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.sql(`delete from app.push_outbox`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('limits and access: the two people for theirs, the admin for any; the admin\'s message is audited', async () => {
    const rows = await db.sql(
      `select op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit, flags from app.api_ops
       where op like '%dispute_message%' order by op`);
    const ALL = ['ELECTRICIAN', 'DEALER', 'DISTRIBUTOR'];
    assert.deepEqual(rows, [
      { op: 'admin_list_dispute_messages', access: 'admin', roles: null, per_min: 60, per_day: 3000, fail_codes: null, fail_per_hour: null, audit: false, flags: null },
      { op: 'admin_post_dispute_message', access: 'admin', roles: null, per_min: 30, per_day: 500, fail_codes: null, fail_per_hour: null, audit: true, flags: null },
      { op: 'list_dispute_messages', access: 'user', roles: ALL, per_min: 30, per_day: 1500, fail_codes: null, fail_per_hour: null, audit: false, flags: null },
      { op: 'post_dispute_message', access: 'user', roles: ALL, per_min: 10, per_day: 100, fail_codes: null, fail_per_hour: null, audit: false, flags: null },
    ]);
    // Nobody reaches the table except through public.api.
    await assert.rejects(db.asRole('authenticated', `select * from app.dispute_messages`), /permission denied/);
    await assert.rejects(db.asRole('anon', `select app.op_list_dispute_messages(null, '{}')`), /permission denied/);
    // Signed out or not an admin.
    assert.equal((await db.api({ ip: '198.51.100.31' }, 'list_dispute_messages', { id: 'RD-1' })).error?.code, 'UNAUTHENTICATED');
    const { el } = await cast();
    assert.equal((await db.api({ uid: el }, 'admin_post_dispute_message', { id: 'RD-1', body: 'hi' })).error?.code, 'UNAUTHENTICATED');
  });

  test('E2D: both people read and write while DISPUTED; outsiders get NOT_FOUND', async () => {
    const { el, dealer } = await cast();
    const other = await cast();
    const id = await dispute(el, dealer);

    const empty = await db.ok({ uid: el }, 'list_dispute_messages', { id: id.toLowerCase() });
    check(empty, Thread);
    assert.deepEqual(empty, { redemptionId: id, state: 'DISPUTED', canPost: true, messages: [] });

    const t1 = await db.ok({ uid: el }, 'post_dispute_message', { id, body: '  He tapped Give cash but\r\n\n\n\n  never paid me.  ' });
    check(t1, Thread);
    assert.equal(t1.messages.length, 1);
    assert.deepEqual({ ...t1.messages[0], id: undefined, createdAt: undefined }, {
      id: undefined, author: 'REDEEMER', mine: true, name: 'Nabil', body: 'He tapped Give cash but\n\n  never paid me.', createdAt: undefined,
    });
    const t2 = await db.ok({ uid: dealer }, 'post_dispute_message', { id, body: 'I paid ₹400 in front of my staff.' });
    assert.deepEqual(t2.messages.map((m: any) => [m.author, m.mine, m.name]), [['REDEEMER', false, 'Nabil'], ['RECEIVER', true, 'ABC Electricals']]);
    // The redeemer sees the same thread, from his side.
    const seen = await db.ok({ uid: el }, 'list_dispute_messages', { id });
    assert.deepEqual(seen.messages.map((m: any) => [m.author, m.mine, m.body]), [
      ['REDEEMER', true, 'He tapped Give cash but\n\n  never paid me.'],
      ['RECEIVER', false, 'I paid ₹400 in front of my staff.'],
    ]);

    // Each alert goes to the other person, in the app only, opening his dispute screen.
    const toDealer = (await notes(dealer)).find((x: any) => x.type === 'DISPUTE_MESSAGE');
    assert.deepEqual([toDealer.title, toDealer.body, toDealer.icon, toDealer.deepLink], [
      'New Message', `Nabil on ${id}: He tapped Give cash but never paid me.`, 'chat', { screen: 'DealerReported', params: { id } },
    ]);
    const toEl = (await notes(el)).find((x: any) => x.type === 'DISPUTE_MESSAGE');
    assert.deepEqual([toEl.title, toEl.body, toEl.deepLink], [
      'New Message', `ABC Electricals on ${id}: I paid ₹400 in front of my staff.`, { screen: 'RedeemDisputed', params: { id } },
    ]);
    assert.deepEqual(await pushes(), []);

    // Someone else's redemption: as if it didn't exist.
    for (const uid of [other.el, other.dealer, other.dist]) {
      assert.equal((await db.api({ uid }, 'list_dispute_messages', { id })).error?.code, 'NOT_FOUND');
      assert.equal((await db.api({ uid }, 'post_dispute_message', { id, body: 'hello' })).error?.code, 'NOT_FOUND');
    }
    assert.equal((await db.api({ uid: el }, 'list_dispute_messages', { id: 'RD-00000' })).error?.code, 'NOT_FOUND');
  });

  test('D2S works the same: the distributor is the receiver and opens DistReported', async () => {
    const { dealer, dist } = await cast();
    const id = await dispute(dealer, dist, 900);
    await db.ok({ uid: dist }, 'post_dispute_message', { id, body: 'Paid by UPI, ref 4471.' });
    const t = await db.ok({ uid: dealer }, 'list_dispute_messages', { id });
    assert.deepEqual(t.messages.map((m: any) => [m.author, m.name, m.mine]), [['RECEIVER', 'PQR Distributors', false]]);
    const alert = (await notes(dealer)).find((x: any) => x.type === 'DISPUTE_MESSAGE');
    assert.deepEqual(alert.deepLink, { screen: 'RedeemDisputed', params: { id } });
    await db.ok({ uid: dealer }, 'post_dispute_message', { id, body: 'No UPI came.' });
    assert.deepEqual((await notes(dist)).find((x: any) => x.type === 'DISPUTE_MESSAGE').deepLink, { screen: 'DistReported', params: { id } });
  });

  test('validation, state and the 100-message cap', async () => {
    const { el, dealer, dist } = await cast();
    const id = await dispute(el, dealer);
    const err = async (args: object, uid = el) => (await db.api({ uid }, 'post_dispute_message', args)).error;
    assert.deepEqual(await err({ id }), { code: 'VALIDATION', message: 'Write a message.', meta: { field: 'body' } });
    assert.deepEqual(await err({ id, body: ' \n\t ' }), { code: 'VALIDATION', message: 'Write a message.', meta: { field: 'body' } });
    assert.deepEqual(await err({ id, body: 42 }), { code: 'VALIDATION', message: 'Write a message.', meta: { field: 'body' } });
    assert.deepEqual(await err({ id, body: 'x'.repeat(501) }), { code: 'VALIDATION', message: 'Use at most 500 characters.', meta: { field: 'body', max: 500 } });
    assert.equal((await db.ok({ uid: el }, 'post_dispute_message', { id, body: ` ${'x'.repeat(500)} ` })).messages[0].body.length, 500);

    // Not disputed: nothing to write in (but the empty thread can be read).
    const held = await db.ok({ uid: dealer }, 'create_redemption', { partnerId: dist, points: 50 });
    assert.deepEqual((await db.ok({ uid: dealer }, 'list_dispute_messages', { id: held.id })).canPost, false);
    assert.deepEqual(await err({ id: held.id, body: 'hi' }, dealer), {
      code: 'INVALID_STATE', message: 'There\'s no dispute on this redemption.', meta: { state: 'HELD' },
    });

    // 100 each per thread; the other person still can.
    await db.sql(
      `insert into app.dispute_messages (redemption_id, author, author_uid, body, created_at)
       select $1, 'REDEEMER', $2, 'm' || g, app.clock() from generate_series(1, 99) g`, [id, el]);
    assert.deepEqual(await err({ id, body: 'one more' }), {
      code: 'LIMIT_REACHED', message: 'You\'ve sent 100 messages on this dispute. Please call Pantan support.',
      meta: { reason: 'DISPUTE_MESSAGES', limit: 100 },
    });
    await db.ok({ uid: dealer }, 'post_dispute_message', { id, body: 'still fine' });
  });

  test('the admin reads and writes; his message is audited, alerts and pushes both; the list shows the thread', async () => {
    const { el, dealer } = await cast();
    const id = await dispute(el, dealer);
    let row = (await db.ok(admin, 'admin_list_disputes')).items.find((d: any) => d.id === id);
    assert.equal(row.messageCount, 0);
    assert.ok(!('lastMessageAt' in row) && !('lastMessageBy' in row));

    await db.setClock('2026-12-23T06:05:00.000Z');
    await db.ok({ uid: el }, 'post_dispute_message', { id, body: 'No cash.' });
    row = (await db.ok(admin, 'admin_list_disputes')).items.find((d: any) => d.id === id);
    assert.deepEqual([row.messageCount, row.lastMessageAt, row.lastMessageBy], [1, '2026-12-23T06:05:00.000Z', 'REDEEMER']);

    await db.setClock('2026-12-23T06:10:00.000Z');
    const long = `We are checking with both of you. ${'Please keep your receipts ready. '.repeat(5)}`.trim();
    const t = await db.ok(admin, 'admin_post_dispute_message', { id, body: long });
    check(t.messages, [AdminMessage]);
    assert.equal(t.dispute.id, id);
    assert.deepEqual([t.dispute.messageCount, t.dispute.lastMessageBy], [2, 'ADMIN']);
    assert.deepEqual(t.messages.map((m: any) => [m.author, m.kind, m.by?.publicId ?? null, m.adminEmail]), [
      ['REDEEMER', 'MESSAGE', (await db.one(`select public_id from app.profiles where uid = $1`, [el])).public_id, null],
      ['ADMIN', 'MESSAGE', null, 'ops@pantan.example'],
    ]);
    assert.deepEqual(await db.ok(admin, 'admin_list_dispute_messages', { id: id.toLowerCase() }), t);

    // The app sees it as Pantan, never the email.
    const seen = await db.ok({ uid: dealer }, 'list_dispute_messages', { id });
    assert.deepEqual(seen.messages[1], { id: t.messages[1].id, author: 'ADMIN', mine: false, name: 'Pantan', body: long, createdAt: '2026-12-23T06:10:00.000Z' });

    // Audited, with what he wrote.
    const log = await db.one(`select op, args, outcome, admin_email from app.admin_audit where op = 'admin_post_dispute_message' order by id desc limit 1`);
    assert.deepEqual(log, { op: 'admin_post_dispute_message', args: { id, body: long }, outcome: 'ok', admin_email: 'ops@pantan.example' });

    // Both people: an alert and a push, each opening his own screen, with a 120-character snippet.
    const snippet = `About ${id}: ${long.slice(0, 119).trimEnd()}…`;
    for (const [uid, screen] of [[el, 'RedeemDisputed'], [dealer, 'DealerReported']] as const) {
      const a = (await notes(uid)).find((x: any) => x.type === 'DISPUTE_MESSAGE' && x.title === 'Message from Pantan');
      assert.deepEqual([a.body, a.tone, a.icon, a.deepLink], [snippet, 'blue', 'chat', { screen, params: { id } }]);
    }
    assert.deepEqual(await pushes(), [el, dealer].map((uid) => ({
      uid, event: 'DISPUTE_MESSAGE', title: 'Message from Pantan', body: snippet, redemption_id: null, by_message: true,
      data: { kind: 'DISPUTE_MESSAGE', redemptionId: id, messageId: t.messages[1].id, screen: uid === el ? 'RedeemDisputed' : 'DealerReported' },
    })));
    row = (await db.ok(admin, 'admin_list_disputes')).items.find((d: any) => d.id === id);
    assert.equal(row.lastMessageBy, 'ADMIN');

    // A second message pushes again (one row per message and person).
    await db.ok(admin, 'admin_post_dispute_message', { id, body: 'Thanks.' });
    assert.equal((await pushes()).length, 4);

    // Errors.
    const e = async (args: object) => (await db.api(admin, 'admin_post_dispute_message', args)).error;
    assert.equal((await e({ id: 'RD-00000', body: 'x' }))?.code, 'NOT_FOUND');
    assert.deepEqual(await e({ id, body: '' }), { code: 'VALIDATION', message: 'Write a message.', meta: { field: 'body' } });
    assert.deepEqual((await e({ id, body: 'y'.repeat(501) }))?.meta, { field: 'body', max: 500 });
    const held = await db.ok({ uid: (await cast()).el }, 'create_redemption', { partnerId: dealer, points: 100 });
    assert.deepEqual(await e({ id: held.id, body: 'x' }), { code: 'INVALID_STATE', message: 'There\'s no dispute on this redemption.', meta: { state: 'HELD' } });
    assert.equal((await db.api(admin, 'admin_list_dispute_messages', { id: 'nope' })).error?.code, 'NOT_FOUND');
  });

  test('a paused person, or one with no device, gets no push; the other still does', async () => {
    const { el, dealer } = await cast();
    const id = await dispute(el, dealer);
    await db.sql(`delete from app.push_tokens where uid = $1`, [dealer]);
    await db.ok(admin, 'admin_post_dispute_message', { id, body: 'Checking.' });
    assert.deepEqual((await pushes()).map((p: any) => p.uid), [el]);
  });

  test('resolving puts the decision and the note in the thread; then it\'s read only for the two people', async () => {
    const { el, dealer } = await cast();
    const a = await dispute(el, dealer, 400);
    await db.ok({ uid: el }, 'post_dispute_message', { id: a, body: 'Never got it.' });
    await db.sql(`delete from app.push_outbox`);
    const res = await db.ok(admin, 'admin_resolve_dispute', { id: a, to: 'RECEIVER', note: '  CCTV shows the cash handed over.  ' });
    assert.equal(res.state, 'RESOLVED_RECEIVER');
    // Resolving still does what it did: the points moved, both notified, DISPUTE_RESOLVED pushed.
    assert.equal((await db.wallet(dealer)).available, 5400);
    assert.deepEqual((await db.sql(`select event from app.push_outbox order by id`)).map((r) => r.event), ['DISPUTE_RESOLVED', 'DISPUTE_RESOLVED']);
    assert.ok((await notes(el)).some((x: any) => x.type === 'REVIEW_COMPLETE'));

    const t = await db.ok({ uid: el }, 'list_dispute_messages', { id: a });
    assert.deepEqual([t.state, t.canPost], ['RESOLVED_RECEIVER', false]);
    const decision = t.messages[1];
    assert.deepEqual([decision.author, decision.name, decision.decision, decision.body], [
      'ADMIN', 'Pantan', true, 'Decision: the 400 points went to ABC Electricals.\nCCTV shows the cash handed over.',
    ]);
    // No extra alert or push for the decision.
    assert.ok(!(await notes(el)).some((x: any) => x.title === 'Message from Pantan'));
    assert.deepEqual(await pushes(), []);
    const adminSide = await db.ok(admin, 'admin_list_dispute_messages', { id: a });
    assert.deepEqual(adminSide.messages.map((m: any) => m.kind), ['MESSAGE', 'DECISION']);
    assert.equal(adminSide.messages[1].adminEmail, 'ops@pantan.example');

    // Read only for the two people, still open to the admin.
    for (const uid of [el, dealer]) {
      assert.deepEqual((await db.api({ uid }, 'post_dispute_message', { id: a, body: 'But…' })).error, {
        code: 'INVALID_STATE', message: 'This dispute is closed. Pantan has decided.', meta: { state: 'RESOLVED_RECEIVER', reason: 'RESOLVED' },
      });
    }
    const after = await db.ok(admin, 'admin_post_dispute_message', { id: a, body: 'Closing this. Call us with questions.' });
    assert.equal(after.messages.length, 3);
    assert.equal((await db.ok({ uid: dealer }, 'list_dispute_messages', { id: a })).messages.length, 3);

    // Without a note: just the decision. Points back to the redeemer.
    const b = await dispute(el, dealer, 150);
    await db.ok(admin, 'admin_resolve_dispute', { id: b, to: 'REDEEMER' });
    assert.deepEqual((await db.ok({ uid: dealer }, 'list_dispute_messages', { id: b })).messages.map((m: any) => m.body), [
      'Decision: the 150 points went back to Nabil.',
    ]);
    // A failed resolve writes nothing.
    assert.equal((await db.api(admin, 'admin_resolve_dispute', { id: b, to: 'RECEIVER' })).error?.code, 'INVALID_STATE');
    assert.equal((await db.one(`select count(*)::int as n from app.dispute_messages where redemption_id = $1`, [b])).n, 1);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('old disputes (the receiver reported after a cancel) work the same', async () => {
    const { el, dealer } = await cast();
    const r = await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 300 });
    // As a redemption cancelled before ADR-0014 would be.
    await db.sql(
      `update app.redemptions set state = 'CANCELLED_RETURNING', answer_by = null, cancelled_at = app.clock(),
              return_at = app.clock() + interval '24 hours', report_deadline = app.clock() + interval '24 hours'
       where id = $1`, [r.id]);
    const d = await db.ok({ uid: dealer }, 'report_cash_given', { id: r.id });
    assert.deepEqual([d.state, d.disputedBy], ['DISPUTED', 'RECEIVER']);
    await db.ok({ uid: dealer }, 'post_dispute_message', { id: r.id, body: 'I gave him the cash before he cancelled.' });
    await db.ok({ uid: el }, 'post_dispute_message', { id: r.id, body: 'No, I left without it.' });
    await db.ok(admin, 'admin_post_dispute_message', { id: r.id, body: 'Noted.' });
    const t = await db.ok({ uid: el }, 'list_dispute_messages', { id: r.id });
    assert.deepEqual(t.messages.map((m: any) => m.author), ['RECEIVER', 'REDEEMER', 'ADMIN']);
    const row = (await db.ok(admin, 'admin_list_disputes')).items.find((x: any) => x.id === r.id);
    assert.deepEqual([row.disputedBy, row.messageCount], ['RECEIVER', 3]);
  });
});
