/**
 * ADR-0020: each Home banner is shown to chosen roles only. get_home_banners filters by the
 * caller's role; admin_save_banner takes `roles`; banners from before keep showing to everyone.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';

const ALL = ['ELECTRICIAN', 'DEALER', 'DISTRIBUTOR'];
const PICTURES = { pictures: true };
const DESIGNED = `'{"pill":"LIVE","eyebrow":"E","title":"T","subtitle":"S","coinBig":"2X","coinSmall":"P","cta":{"label":"Go","link":{"screen":"Offers"}}}'`;

describe('Home banners per role (ADR-0020)', () => {
  let db: TestDb;
  let admin: Caller;
  let el: string;
  let dealer: string;
  let dist: string;
  let guest: string;

  before(async () => {
    db = await TestDb.create();
    await db.setClock('2026-12-23T06:00:00Z');
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr' });
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', linkedTo: dist });
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil' });
    guest = await db.user('ELECTRICIAN', { publicId: 'EL-10246', username: 'bikash', status: 'PENDING_APPROVAL' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
  });
  after(() => db.close());

  const home = async (caller: Caller) => (await db.ok(caller, 'get_home_banners', PICTURES)).map((b: any) => b.id);

  test('a new banner is for everyone; the admin narrows it; each role gets only its banners', async () => {
    const all = await db.ok(admin, 'admin_save_banner', { imagePath: 'home/all.webp', label: 'Everyone' });
    assert.deepEqual(all.roles, ALL);
    // Stored once each, in a fixed order, whatever order the panel sends.
    const trade = await db.ok(admin, 'admin_save_banner', { imagePath: 'home/trade.webp', label: 'Trade', roles: ['DISTRIBUTOR', 'DEALER', 'DEALER'] });
    assert.deepEqual(trade.roles, ['DEALER', 'DISTRIBUTOR']);
    const elOnly = await db.ok(admin, 'admin_save_banner', { imagePath: 'home/el.webp', label: 'Electricians', roles: ['ELECTRICIAN'] });
    assert.deepEqual(elOnly.roles, ['ELECTRICIAN']);
    assert.deepEqual((await db.ok(admin, 'admin_list_banners')).map((b: any) => b.roles), [ALL, ['DEALER', 'DISTRIBUTOR'], ['ELECTRICIAN']]);

    assert.deepEqual(await home({ uid: el }), [all.id, elOnly.id]);
    assert.deepEqual(await home({ uid: guest }), [all.id, elOnly.id]); // a guest browses his role's banners
    assert.deepEqual(await home({ uid: dealer }), [all.id, trade.id]);
    assert.deepEqual(await home({ uid: dist }), [all.id, trade.id]);
    // No role (not logged in, or no profile yet): only the banners for everyone.
    assert.deepEqual(await home({}), [all.id]);
    assert.deepEqual(await home({ uid: await db.authUser('verified-only@example.com') }), [all.id]);

    // Editing roles only changes roles; leaving them out keeps them.
    const edited = await db.ok(admin, 'admin_save_banner', { id: elOnly.id, roles: ['ELECTRICIAN', 'DISTRIBUTOR'] });
    assert.deepEqual([edited.roles, edited.label, edited.imagePath], [['ELECTRICIAN', 'DISTRIBUTOR'], 'Electricians', 'home/el.webp']);
    assert.deepEqual((await db.ok(admin, 'admin_save_banner', { id: elOnly.id, label: 'Renamed' })).roles, ['ELECTRICIAN', 'DISTRIBUTOR']);
    assert.deepEqual(await home({ uid: dist }), [all.id, trade.id, elOnly.id]);
    assert.deepEqual(await home({ uid: dealer }), [all.id, trade.id]);

    // A role with nothing for it gets [] and falls back to the app's bundled banners.
    await db.ok(admin, 'admin_save_banner', { id: all.id, roles: ['ELECTRICIAN'] });
    await db.ok(admin, 'admin_save_banner', { id: trade.id, roles: ['DISTRIBUTOR'] });
    assert.deepEqual(await home({ uid: dealer }), []);
    assert.deepEqual(await home({}), []);

    // Reorder still returns roles.
    const reordered = await db.ok(admin, 'admin_reorder_banners', { ids: [elOnly.id, trade.id, all.id] });
    assert.deepEqual(reordered.map((b: any) => b.roles), [['ELECTRICIAN', 'DISTRIBUTOR'], ['DISTRIBUTOR'], ['ELECTRICIAN']]);

    // Every change is audited, roles included.
    const audit = await db.sql(`select args from app.admin_audit where op = 'admin_save_banner' and args ? 'roles'`);
    assert.ok(audit.some((r: any) => JSON.stringify(r.args.roles) === '["ELECTRICIAN","DISTRIBUTOR"]'));

    await db.exec(`delete from app.banners`);
  });

  test('designed banners are for everyone and still filtered the same way', async () => {
    await db.exec(`insert into app.banners (id, sort_order, data) values ('designed', 0, ${DESIGNED})`);
    for (const caller of [{}, { uid: el }, { uid: dealer }, { uid: dist }] as Caller[]) {
      assert.deepEqual((await db.ok(caller, 'get_home_banners')).map((b: any) => b.id), ['designed']);
    }
    await db.exec(`update app.banners set roles = '{DEALER}' where id = 'designed'`);
    assert.deepEqual((await db.ok({ uid: dealer }, 'get_home_banners')).map((b: any) => b.id), ['designed']);
    assert.deepEqual(await db.ok({ uid: el }, 'get_home_banners'), []);
    assert.deepEqual(await db.ok({}, 'get_home_banners'), []);
    // The Offers hero is unchanged: the built-in designed banner, for everyone.
    assert.equal((await db.ok({ uid: el }, 'get_offers')).hero?.id, 'designed');
    await db.exec(`delete from app.banners`);
  });

  test('roles must be a non-empty list of the three roles', async () => {
    const bad: unknown[] = [[], 'DEALER', ['dealer'], ['ADMIN'], [null], [1], {}, null, ['DEALER', 'DEALER', 'DEALER', 'DEALER']];
    for (const roles of bad) {
      const r = await db.api(admin, 'admin_save_banner', { imagePath: 'home/x.webp', label: 'X', roles });
      assert.equal(r.error?.code, 'VALIDATION', JSON.stringify(roles));
      assert.equal(r.error?.meta.field, 'roles', JSON.stringify(roles));
    }
    assert.equal((await db.sql(`select count(*)::int as n from app.banners`))[0].n, 0);
    // The table refuses an empty or unknown role list too.
    await assert.rejects(db.exec(`insert into app.banners (id, sort_order, data, roles) values ('x', 1, '{}', '{}')`));
    await assert.rejects(db.exec(`insert into app.banners (id, sort_order, data, roles) values ('x', 1, '{}', '{ADMIN}')`));
  });

  test('upgrade: banners saved before ADR-0020 show to every role', async () => {
    const old = await TestDb.create('20261223000028');
    try {
      await old.setClock('2026-12-23T06:00:00Z');
      const a: Caller = { uid: await old.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
      const e = await old.user('ELECTRICIAN', { publicId: 'PAN-10245', username: 'nabil' });
      const d = await old.user('DEALER', { publicId: 'DL-2231', username: 'abc' });
      const pic = await old.ok(a, 'admin_save_banner', { imagePath: 'home/old.webp', label: 'Old' });
      await old.exec(`insert into app.banners (id, sort_order, data) values ('designed', 0, ${DESIGNED})`);
      await old.migrate((name) => name >= '20261223000028');
      await old.sql(`delete from app.rate_limits`);
      assert.deepEqual((await old.ok(a, 'admin_list_banners'))[0].roles, ALL);
      for (const caller of [{}, { uid: e }, { uid: d }] as Caller[]) {
        assert.deepEqual((await old.ok(caller, 'get_home_banners', PICTURES)).map((b: any) => b.id), ['designed', pic.id]);
      }
    } finally {
      await old.close();
    }
  });
});
