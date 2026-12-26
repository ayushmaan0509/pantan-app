/**
 * Milestone levels on My Rewards (ADR-0015 §2): two lists Pantan sets in the admin panel, served
 * to the app in get_app_config. Display only.
 *
 * Superseded by ADR-0022 (gifts): 20261223000030_milestone_gifts.sql removes the two admin
 * operations, so these tests run on the migrations before it. gifts.test.ts checks what's left.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check } from './shape.ts';

const Level = { name: 'string', points: 'int' };
const Lists = { ELECTRICIAN: [Level], DEALER: [Level] };
const START = [
  { name: 'Starter', points: 0 }, { name: 'Bronze', points: 500 }, { name: 'Silver', points: 2000 },
  { name: 'Gold', points: 5000 }, { name: 'Platinum', points: 10000 },
];

describe('milestone levels (ADR-0015 §2)', () => {
  let db: TestDb;
  let admin: Caller;
  let el: string;
  let dealer: string;

  const set = (role: string, levels: unknown) => db.api(admin, 'admin_set_milestones', { role, levels });

  before(async () => {
    db = await TestDb.create('20261223000030');
    await db.setClock('2026-12-18T06:00:00Z');
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    el = await db.user('ELECTRICIAN', { publicId: 'PAN-10245', username: 'nabil' });
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', business: 'ABC Electricals' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
  });
  after(() => db.close());

  test('get_app_config serves both lists, starting with the five metal levels, to anyone', async () => {
    const c = await db.ok({}, 'get_app_config');
    check(c.milestones, Lists);
    assert.deepEqual(c.milestones, { ELECTRICIAN: START, DEALER: START });
    assert.deepEqual((await db.ok({ uid: el }, 'get_app_config')).milestones, c.milestones);
    assert.deepEqual((await db.ok({ uid: dealer }, 'get_app_config')).milestones, c.milestones);
  });

  test('limits, and the admin operations refuse everyone else', async () => {
    const rows = await db.sql(`select op, access, per_min, per_day, audit from app.api_ops where op like 'admin_%milestones' order by op`);
    assert.deepEqual(rows, [
      { op: 'admin_get_milestones', access: 'admin', per_min: 60, per_day: 3000, audit: true },
      { op: 'admin_set_milestones', access: 'admin', per_min: 30, per_day: 500, audit: true },
    ]);
    const noProfile = { uid: await db.authUser('verified-only@example.com') };
    for (const caller of [{ ip: '198.51.100.3' }, { uid: el }, { uid: dealer }, noProfile] as Caller[]) {
      for (const op of ['admin_get_milestones', 'admin_set_milestones']) {
        assert.equal((await db.api(caller, op, { role: 'DEALER', levels: [] })).error?.code, 'UNAUTHENTICATED', op);
      }
    }
    assert.deepEqual((await db.ok({}, 'get_app_config')).milestones.DEALER, START);
  });

  test('validation: role, count, first at 0, rising points, names', async () => {
    const two = (a: unknown, b: unknown) => [a, b];
    const cases: [string, unknown, string][] = [
      ['DISTRIBUTOR', START, 'role'],
      ['ELECTRICIAN', 'Bronze', 'levels'],
      ['ELECTRICIAN', [{ name: 'Starter', points: 0 }], 'levels'],
      ['ELECTRICIAN', Array.from({ length: 9 }, (_, i) => ({ name: `L${i}`, points: i * 10 })), 'levels'],
      ['ELECTRICIAN', two({ name: 'A', points: 10 }, { name: 'B', points: 20 }), 'levels.0.points'],
      ['ELECTRICIAN', two({ name: 'A', points: 0 }, { name: 'B', points: 0 }), 'levels.1.points'],
      ['ELECTRICIAN', two({ name: 'A', points: 0 }, { name: 'B', points: 10.5 }), 'levels.1.points'],
      ['ELECTRICIAN', two({ name: 'A', points: 0 }, { name: 'B', points: '100' }), 'levels.1.points'],
      ['ELECTRICIAN', two({ name: 'A', points: 0 }, { name: 'B', points: -5 }), 'levels.1.points'],
      ['ELECTRICIAN', two({ name: '  ', points: 0 }, { name: 'B', points: 10 }), 'levels.0.name'],
      ['ELECTRICIAN', two({ name: 'A', points: 0 }, { name: 'x'.repeat(25), points: 10 }), 'levels.1.name'],
      ['ELECTRICIAN', two({ name: 'Gold', points: 0 }, { name: ' gold ', points: 10 }), 'levels.1.name'],
      ['ELECTRICIAN', two({ name: 'A', points: 0 }, 'B'), 'levels.1.name'],
    ];
    for (const [role, levels, field] of cases) {
      const r = await set(role, levels);
      assert.equal(r.error?.code, 'VALIDATION', field);
      assert.equal(r.error?.meta.field, field, JSON.stringify(levels));
    }
    // Nothing changed.
    assert.deepEqual((await db.ok({}, 'get_app_config')).milestones, { ELECTRICIAN: START, DEALER: START });
  });

  test('saving replaces one list (trimmed), an empty list hides it, and every call is logged', async () => {
    await db.sql(`delete from app.admin_audit`);
    const dealerLevels = [{ name: ' Copper ', points: 0 }, { name: 'Brass', points: 150 }, { name: 'x'.repeat(24), points: 600 }];
    const saved = await db.ok(admin, 'admin_set_milestones', { role: 'dealer', levels: dealerLevels });
    check(saved, Lists);
    const want = [{ name: 'Copper', points: 0 }, { name: 'Brass', points: 150 }, { name: 'x'.repeat(24), points: 600 }];
    assert.deepEqual(saved, { ELECTRICIAN: START, DEALER: want });
    assert.deepEqual(await db.ok(admin, 'admin_get_milestones'), saved);
    assert.deepEqual((await db.ok({}, 'get_app_config')).milestones, saved);

    // Milestones off for electricians.
    const off = await db.ok(admin, 'admin_set_milestones', { role: 'ELECTRICIAN', levels: [] });
    assert.deepEqual(off, { ELECTRICIAN: [], DEALER: want });
    assert.deepEqual((await db.ok({ uid: el }, 'get_app_config')).milestones.ELECTRICIAN, []);

    assert.equal((await set('ELECTRICIAN', [{ name: 'A', points: 5 }, { name: 'B', points: 9 }])).error?.code, 'VALIDATION');
    const log = await db.sql(`select op, args, outcome, admin_email from app.admin_audit order by id`);
    assert.deepEqual(log.map((r) => [r.op, r.outcome]), [
      ['admin_set_milestones', 'ok'], ['admin_get_milestones', 'ok'], ['admin_set_milestones', 'ok'], ['admin_set_milestones', 'VALIDATION'],
    ]);
    assert.equal(log[0].admin_email, 'ops@pantan.example');
    assert.equal(log[0].args.role, 'dealer');

    // Back to the starting lists, for any later test.
    await db.ok(admin, 'admin_set_milestones', { role: 'ELECTRICIAN', levels: START });
    await db.ok(admin, 'admin_set_milestones', { role: 'DEALER', levels: START });
  });
});
