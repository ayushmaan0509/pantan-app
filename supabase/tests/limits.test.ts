/**
 * ADR-0009 §12: every request passes a usage limit, so nobody can drive unlimited usage —
 * signed in or not, on purpose or by accident.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { TestDb } from './harness.ts';

describe('usage limits', () => {
  let db: TestDb;
  let n = 0;
  const electrician = () => db.user('ELECTRICIAN', { publicId: `PAN-1${String(++n).padStart(4, '0')}`, username: `lim${n}` });

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
  });
  beforeEach(() => db.setClock('2026-11-20T06:00:30Z'));
  after(() => db.close());

  test('each operation has a per-minute limit that resets', async () => {
    const me = await electrician();
    for (let i = 0; i < 30; i++) await db.ok({ uid: me }, 'get_wallet');
    const r = await db.api({ uid: me }, 'get_wallet');
    assert.equal(r.error?.code, 'RATE_LIMITED');
    assert.equal(r.error?.meta.retryAfterSec, 30);
    // Other operations still work: the limit is per operation.
    await db.ok({ uid: me }, 'get_me');
    await db.advanceHours(1 / 60);
    await db.ok({ uid: me }, 'get_wallet');
  });

  test('each operation has a daily limit (reset at midnight India time)', async () => {
    await db.sql(`update app.api_ops set per_day = 3 where op = 'get_faqs'`);
    const me = await electrician();
    for (let i = 0; i < 3; i++) await db.ok({ uid: me }, 'get_faqs');
    assert.equal((await db.api({ uid: me }, 'get_faqs')).error?.code, 'RATE_LIMITED');
    // 06:00 UTC is 11:30 IST; IST midnight is 18:30 UTC.
    await db.setClock('2026-11-20T18:31:00Z');
    await db.ok({ uid: me }, 'get_faqs');
    await db.sql(`update app.api_ops set per_day = 500 where op = 'get_faqs'`);
  });

  test('every signed-in user has an overall budget across operations', async () => {
    await db.sql(`update app.settings set value = '5' where key = 'user_per_min'`);
    const me = await electrician();
    for (const op of ['get_wallet', 'get_me', 'get_faqs', 'get_notifications', 'get_ledger']) {
      await db.ok({ uid: me }, op, op === 'get_ledger' ? { filter: 'ALL' } : {});
    }
    assert.equal((await db.api({ uid: me }, 'get_offers')).error?.code, 'RATE_LIMITED');
    // Someone else is unaffected.
    await db.ok({ uid: await electrician() }, 'get_wallet');
    await db.sql(`update app.settings set value = '120' where key = 'user_per_min'`);
  });

  test('repeated failures are capped, which also slows code guessing', async () => {
    const me = await electrician();
    for (let i = 0; i < 20; i++) {
      const r = await db.api({ uid: me }, 'verify_product_code', { code: `PAN-ZZZZ-ZZZZ-${String(i).padStart(4, '0')}` });
      assert.equal(r.error?.code, 'INVALID');
      if (i % 10 === 9) await db.advanceHours(1 / 60);       // stay under the per-minute limit
    }
    // Now even a real code is refused for the rest of the hour.
    const [real] = await db.codes('P-101', 1);
    const blocked = await db.api({ uid: me }, 'verify_product_code', { code: real });
    assert.equal(blocked.error?.code, 'RATE_LIMITED');
    await db.advanceHours(1);
    await db.ok({ uid: me }, 'verify_product_code', { code: real });
  });

  test('a failed call still counts, though everything it wrote is rolled back', async () => {
    const me = await electrician();
    const before = await db.one(`select count(*)::int as c from app.notifications where uid = $1`, [me]);
    const [plate] = await db.codes('P-701', 1);
    await db.api({ uid: me }, 'claim_product_points', { qrId: plate });   // NOT_ELIGIBLE: no points set
    const after = await db.one(`select count(*)::int as c from app.notifications where uid = $1`, [me]);
    assert.equal(after.c, before.c);
    const hits = await db.one(`select sum(hits)::int as h from app.rate_limits where key like $1`, [`fail:claim_product_points:user:${me}`]);
    assert.equal(hits.h, 1);
  });

  test('before sign-in: limits per IP address, and one ceiling for everyone', async () => {
    await db.sql(`update app.settings set value = '3' where key = 'ip_per_min'`);
    for (let i = 0; i < 3; i++) await db.ok({ ip: '198.51.100.1' }, 'get_faqs');
    assert.equal((await db.api({ ip: '198.51.100.1' }, 'get_faqs')).error?.code, 'RATE_LIMITED');
    await db.ok({ ip: '198.51.100.2' }, 'get_faqs');
    await db.sql(`update app.settings set value = '60' where key = 'ip_per_min'`);

    // A spoofed IP per request still can't get past the global ceiling.
    await db.setClock('2026-11-20T09:00:00Z');
    await db.sql(`update app.settings set value = '10' where key = 'anon_per_hour'`);
    let refused = 0;
    for (let i = 0; i < 15; i++) {
      const r = await db.api({ ip: `192.0.2.${i}` }, 'get_faqs');
      if (r.error?.code === 'RATE_LIMITED') refused++;
    }
    assert.equal(refused, 5);
    // Signed-in users don't share the anonymous ceiling.
    await db.ok({ uid: await electrician() }, 'get_faqs');
    await db.sql(`update app.settings set value = '1000' where key = 'anon_per_hour'`);
  });

  test('support tickets from signed-out users are capped per IP', async () => {
    for (let i = 0; i < 3; i++) await db.ok({ ip: '198.51.100.9' }, 'submit_issue', { category: 'Other', text: 'hi' });
    assert.equal((await db.api({ ip: '198.51.100.9' }, 'submit_issue', { category: 'Other' })).error?.code, 'RATE_LIMITED');
  });

  test('text fields are length-capped', async () => {
    const r = await db.api({ ip: '198.51.100.10' }, 'submit_issue', { category: 'Other', text: 'x'.repeat(1001) });
    assert.equal(r.error?.code, 'VALIDATION');
    assert.equal(r.error?.meta.max, 1000);
  });
});
