/**
 * ADR-0021: an electrician's ID starts with EL- (EL-10245), like DL- and DS-. Sign-up generates
 * EL-1xxxx; existing PAN-nnnnn IDs keep their digits; an old PAN-nnnnn typed anywhere reads as
 * EL-nnnnn. Product and box codes (PAN-XXXX-XXXX-XXXX) don't change.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';

const MIGRATION = '20261223000029';

describe('Electrician IDs start with EL- (ADR-0021)', () => {
  let db: TestDb;
  let admin: Caller;
  let el: string;
  let n = 0;

  before(async () => {
    db = await TestDb.create();
    await db.setClock('2026-12-23T06:00:00Z');
    await db.catalogue();
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    const dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr' });
    await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', business: 'ABC Electricals', linkedTo: dist });
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil', name: 'Nabil Ahmed' });
    await db.user('ELECTRICIAN', { publicId: 'EL-20245', username: 'other', name: 'Other' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
  });
  after(() => db.close());

  const signup = () => ({
    name: 'New Person',
    mobile: `+91 97${String(++n).padStart(8, '0')}`,
    username: `elid.${n}`,
    city: 'Kolkata',
    state: 'West Bengal',
    pincode: '700001',
    language: 'en',
    dealerId: 'DL-2231',
  });

  test('sign-up gives an electrician an EL- ID, in his session and in his dealer\'s notification', async () => {
    await db.sql(`update app.feature_flags set enabled = true where key = 'electrician_dealer_approval'`);
    try {
      const uid = await db.authUser(`elid${++n}@example.com`);
      const s = await db.ok({ uid }, 'register_electrician', signup());
      assert.match(s.publicId, /^EL-1\d{4}$/);
      assert.equal(s.status, 'PENDING_APPROVAL');
      const note = await db.one(`select body from app.notifications where type = 'ELECTRICIAN_REQUEST' order by created_at desc limit 1`);
      assert.match(note.body, new RegExp(`^New Person \\(${s.publicId}\\) wants to join`));
    } finally {
      await db.sql(`update app.feature_flags set enabled = false where key = 'electrician_dealer_approval'`);
    }
  });

  test('normalise_code reads EL- and old PAN- electrician IDs as EL-, and leaves product codes alone', async () => {
    const norm = async (raw: string) => (await db.one(`select app.normalise_code($1) as c`, [raw])).c;
    for (const raw of ['EL-10245', 'el10245', ' el-10245 ', 'PAN-10245', 'pan10245', 'PAN 10245']) {
      assert.equal(await norm(raw), 'EL-10245', raw);
    }
    // Product codes: twelve characters after PAN-, Crockford letters read as digits.
    assert.equal(await norm('pan7100000zzah0'), 'PAN-7100-000Z-ZAH0');
    assert.equal(await norm('PAN-1234-5678-9ABC'), 'PAN-1234-5678-9ABC');
    // Dealers and distributors as before; anything else as typed (upper-cased).
    assert.equal(await norm('dl2231'), 'DL-2231');
    assert.equal(await norm('DS-0417'), 'DS-0417');
    assert.equal(await norm('PAN-1024'), 'PAN-1024');
    assert.equal(await norm('EL-102455'), 'EL-102455');
    // An electrician's ID is never a QR anyone scans.
    for (const raw of ['EL-10245', 'PAN-10245']) {
      assert.equal((await db.one(`select (app.parse_qr($1)).kind as k`, [raw])).k, 'INVALID');
    }
  });

  test('an electrician\'s old PAN- ID is no use as a product code', async () => {
    const r = await db.api({ uid: el }, 'verify_product_code', { code: 'PAN-10245' });
    assert.ok(r.error, JSON.stringify(r));
  });

  test('the admin finds an electrician by his EL- ID or his old PAN- ID', async () => {
    const users = async (search: string) =>
      (await db.ok(admin, 'admin_list_users', { search })).items.map((u: any) => u.publicId).sort();
    assert.deepEqual(await users('EL-10245'), ['EL-10245']);
    assert.deepEqual(await users('PAN-10245'), ['EL-10245']);
    assert.deepEqual(await users('pan10245'), ['EL-10245']);
    assert.deepEqual(await users('PAN-1024'), ['EL-10245']); // the start of one
    // "PAN-" alone, or a product code's start, isn't read as an electrician ID.
    assert.deepEqual(await users('PAN-'), []);
    assert.deepEqual(await users('PAN-1024-'), []);
    // Dealers keep their DL- IDs.
    assert.deepEqual(await users('DL-2231'), ['DL-2231']);
  });

  test('the transactions search finds an electrician\'s scans by his old PAN- ID, and product codes still match', async () => {
    const [code] = await db.codes('P-101', 1);
    await db.ok({ uid: el }, 'claim_product_points', { qrId: code });
    const tx = async (search: string) => (await db.ok(admin, 'admin_list_transactions', { search })).items;
    for (const search of ['EL-10245', 'PAN-10245']) {
      const items = await tx(search);
      assert.equal(items.length, 1, search);
      assert.deepEqual([items[0].user.publicId, items[0].refId], ['EL-10245', code]);
    }
    assert.equal((await tx(code)).length, 1);
    assert.equal((await tx(code.slice(0, 9))).length, 1); // "PAN-XXXX-": the start of the product code
  });

  test('upgrade: existing electricians keep their digits under EL-; product codes, dealers and distributors don\'t change', async () => {
    const old = await TestDb.create(MIGRATION);
    try {
      await old.setClock('2026-12-23T06:00:00Z');
      await old.catalogue();
      const dist = await old.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr' });
      const dealer = await old.user('DEALER', { publicId: 'DL-2231', username: 'abc', linkedTo: dist });
      const e1 = await old.user('ELECTRICIAN', { publicId: 'PAN-10245', username: 'nabil', name: 'Nabil Ahmed' });
      const e2 = await old.user('ELECTRICIAN', { publicId: 'PAN-00999', username: 'old.timer', status: 'PENDING_APPROVAL' });
      // A scan before the upgrade: its ledger row names the product code.
      const [code] = await old.codes('P-101', 1);
      await old.ok({ uid: e1 }, 'claim_product_points', { qrId: code });
      // A new sign-up before the upgrade still got a PAN- ID.
      const uid = await old.authUser('before@example.com');
      const before = await old.ok({ uid }, 'register_electrician', {
        name: 'Before', mobile: '+91 9700000999', username: 'before', city: 'Kolkata', state: 'West Bengal',
        pincode: '700001', language: 'en', dealerId: 'DL-2231',
      });
      assert.match(before.publicId, /^PAN-1\d{4}$/);
      await old.sql(
        `insert into app.notifications (uid, type, title, body, tone, icon, created_at) values
           ($1, 'ELECTRICIAN_REQUEST', 'New Electrician', 'Nabil Ahmed (PAN-10245) wants to join Pantan Rewards as your electrician. Approve or reject.', 'blue', 'user', now()),
           ($1, 'INFO', 'Scanned', 'Code PAN-1234-5678-9ABC was scanned.', 'blue', 'qr', now())`,
        [dealer],
      );
      await old.sql(
        `insert into app.push_outbox (uid, event, redemption_id, title, body, data, created_at)
         values ($1, 'REDEMPTION_REQUEST', 'RD-00001', 'Cash request', 'Nabil Ahmed (PAN-10245) wants ₹150.', '{}', now())`,
        [dealer],
      );

      await old.migrate((name) => name >= MIGRATION);
      await old.sql(`delete from app.rate_limits`);

      const ids = Object.fromEntries(
        (await old.sql(`select uid, public_id from app.profiles`)).map((r: any) => [r.uid, r.public_id]),
      );
      assert.deepEqual(
        [ids[e1], ids[e2], ids[uid], ids[dealer], ids[dist]],
        ['EL-10245', 'EL-00999', 'EL-' + before.publicId.slice(4), 'DL-2231', 'DS-0417'],
      );
      assert.equal((await old.ok({ uid: e1 }, 'get_session')).publicId, 'EL-10245');
      assert.equal((await old.ok({ uid: e2 }, 'get_session')).publicId, 'EL-00999');
      const bodies = (await old.sql(`select body from app.notifications where uid = $1 order by type`, [dealer])).map((r: any) => r.body);
      assert.ok(bodies.includes('Nabil Ahmed (EL-10245) wants to join Pantan Rewards as your electrician. Approve or reject.'), bodies.join('\n'));
      assert.ok(bodies.includes('Code PAN-1234-5678-9ABC was scanned.'));
      assert.ok(!bodies.some((b: string) => /\bPAN-\d{5}\b/.test(b)), bodies.join('\n'));
      assert.equal((await old.one(`select body from app.push_outbox`)).body, 'Nabil Ahmed (EL-10245) wants ₹150.');
      // The scan is untouched and still found by the product code or by his old ID.
      const tx = (await old.ok({ uid: await old.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' },
        'admin_list_transactions', { search: 'PAN-10245' })).items;
      assert.deepEqual(tx.map((t: any) => [t.user.publicId, t.refId]), [['EL-10245', code]]);
      // The used product code still can't be claimed twice.
      assert.ok((await old.api({ uid: e1 }, 'claim_product_points', { qrId: code })).error);
      // Sign-ups after the upgrade get EL-.
      const after = await old.authUser('after@example.com');
      const s = await old.ok({ uid: after }, 'register_electrician', {
        name: 'After', mobile: '+91 9700000998', username: 'after', city: 'Kolkata', state: 'West Bengal',
        pincode: '700001', language: 'en', dealerId: 'DL-2231',
      });
      assert.match(s.publicId, /^EL-1\d{4}$/);
    } finally {
      await old.close();
    }
  });
});
