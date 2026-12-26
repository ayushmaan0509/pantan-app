/**
 * A gift's description (ADR-0024 §4): Pantan writes it in the panel, 0–1,000 characters with line
 * breaks kept; the app's Gift carries it (left out when empty), the panel's AdminGift always does.
 * Existing gifts get '' when the migration runs.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check } from './shape.ts';

const NOW = '2026-12-25T06:00:00.000Z';
const MIGRATION = '20261225000032';

const Gift = { id: 'string', name: 'string', points: 'int', 'imageUrl?': 'string', 'description?': 'string' };
const AdminGift = {
  id: 'string', role: 'ELECTRICIAN|DEALER', name: 'string', points: 'int', order: 'int',
  imagePath: 'string|null', imageUrl: 'string|null', active: 'boolean', description: 'string',
  pending: 'int', delivered: 'int', updatedAt: 'iso',
};

describe('gift descriptions (ADR-0024)', () => {
  let db: TestDb;
  let admin: Caller;
  let el: string;

  const save = (args: Record<string, unknown>) => db.ok(admin, 'admin_save_gift', args);
  const appGifts = async () => (await db.ok({ uid: el }, 'list_gifts')).gifts as any[];

  before(async () => {
    db = await TestDb.create();
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    el = await db.user('ELECTRICIAN', { publicId: 'EL-19001', username: 'el19001', name: 'Nabil' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
    await db.exec(`delete from app.gift_requests; delete from app.gifts; delete from app.admin_audit`);
  });
  after(() => db.close());

  test('saved, tidied, shown to the app when there is one, and logged', async () => {
    const trip = 'Goa, 3 days and 2 nights for two.\r\nFlights and a beach hotel included.\tWorth ₹25,000.';
    const a = await save({ role: 'ELECTRICIAN', name: 'Holiday Trip', points: 5000, description: `  ${trip}\n\n ` });
    check(a, AdminGift);
    assert.equal(a.description, 'Goa, 3 days and 2 nights for two.\nFlights and a beach hotel included. Worth ₹25,000.');
    const b = await save({ role: 'ELECTRICIAN', name: 'Bicycle', points: 1500 });
    assert.equal(b.description, '');

    const listed = await appGifts();
    for (const g of listed) check(g, Gift);
    assert.deepEqual(listed, [
      { id: a.id, name: 'Holiday Trip', points: 5000, description: a.description },
      { id: b.id, name: 'Bicycle', points: 1500 },
    ]);
    const panel = (await db.ok(admin, 'admin_list_gifts')).gifts;
    assert.deepEqual(panel.map((g: any) => g.description), [a.description, '']);

    // Edits change only what's sent: a name change keeps the description; '' or null clears it.
    assert.equal((await save({ id: a.id, name: 'Goa Trip' })).description, a.description);
    assert.equal((await save({ id: b.id, description: 'Sample gift.' })).description, 'Sample gift.');
    assert.equal((await save({ id: b.id, description: '   ' })).description, '');
    await save({ id: a.id, description: null });
    assert.deepEqual((await appGifts()).map((g) => Object.keys(g).includes('description')), [false, false]);

    const log = await db.sql(`select op, outcome, args from app.admin_audit order by id`);
    assert.deepEqual(log.map((r) => [r.op, r.outcome]), Array(6).fill(['admin_save_gift', 'ok']));
    assert.equal(log[3].args.description, 'Sample gift.');
  });

  test('at most 1,000 characters, and only text', async () => {
    const ok = await save({ role: 'DEALER', name: 'Toolkit', points: 300, description: 'x'.repeat(1000) });
    assert.equal(ok.description.length, 1000);
    // 1,000 four-byte characters still fit public.api's 16 KB argument cap.
    const emoji = '🎁'.repeat(1000);
    assert.equal((await save({ id: ok.id, description: emoji })).description, emoji);
    assert.equal((await save({ id: ok.id, description: `\n  ${'y'.repeat(1000)}  \n` })).description.length, 1000);

    const bad: [unknown, number | undefined][] = [
      ['x'.repeat(1001), 1000],
      ['é'.repeat(4001), 1000],
      [42, undefined],
      [true, undefined],
      [['a'], undefined],
      [{ text: 'a' }, undefined],
    ];
    for (const [description, max] of bad) {
      const r = await db.api(admin, 'admin_save_gift', { id: ok.id, description });
      assert.equal(r.error?.code, 'VALIDATION', JSON.stringify(description).slice(0, 40));
      assert.deepEqual(r.error?.meta, max ? { field: 'description', max } : { field: 'description' });
    }
    // A new gift is checked too, and nothing is saved.
    const r = await db.api(admin, 'admin_save_gift', { role: 'DEALER', name: 'Drill', points: 900, description: 7 });
    assert.equal(r.error?.meta.field, 'description');
    assert.equal((await db.one(`select count(*)::int as n from app.gifts`)).n, 1);
    // Control characters other than line breaks are dropped.
    assert.equal((await save({ id: ok.id, description: 'a\u0007b\u001bc\nd\u007f' })).description, 'abc\nd');
    await assert.rejects(db.sql(`update app.gifts set description = repeat('z', 1001)`), /check/);
  });

  test('a request doesn\'t copy it, and redeeming still works', async () => {
    const g = await save({ role: 'ELECTRICIAN', name: 'Steam Iron', points: 500, description: 'Sample gift.' });
    await db.grant(el, 600);
    const r = await db.ok({ uid: el }, 'redeem_gift', { giftId: g.id });
    assert.deepEqual([r.request.name, r.request.points, 'description' in r.request], ['Steam Iron', 500, false]);
    assert.equal((await db.ok({ uid: el }, 'list_my_gift_requests'))[0].description, undefined);
    assert.equal((await db.ok(admin, 'admin_list_gift_requests', {})).items[0].description, undefined);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('nothing new is reachable except through public.api', async () => {
    await assert.rejects(db.asRole('authenticated', `select app.arg_description('{}')`), /permission denied/);
    await assert.rejects(db.asRole('anon', `select description from app.gifts`), /permission denied/);
  });
});

describe('gift descriptions: the upgrade (ADR-0024)', () => {
  test('gifts made before the migration get an empty description and keep everything else', async () => {
    const db = await TestDb.create(MIGRATION);
    try {
      const admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true };
      const before = await db.ok(admin, 'admin_save_gift', { role: 'DEALER', name: 'Toolkit', points: 300, imagePath: 'gifts/toolkit-1.webp' });
      assert.equal('description' in before, false);
      await db.migrate((name) => name >= MIGRATION);
      const [after] = (await db.ok(admin, 'admin_list_gifts')).gifts;
      check(after, AdminGift);
      assert.deepEqual({ ...after, description: undefined }, { ...before, description: undefined });
      assert.equal(after.description, '');
    } finally {
      await db.close();
    }
  });
});
