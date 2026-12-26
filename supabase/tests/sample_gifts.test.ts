/**
 * The sample-gifts script (ADR-0024 §6, supabase/scripts/sample-gifts/seed.mjs) runs these exact
 * statements on the live project through the Management API. Here they run on PGlite: six gifts
 * for each role, as admin_save_gift would make them, logged, and nothing twice.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { GIFTS } from '../scripts/sample-gifts/gifts.mjs';
import { AUDIT_BY, COLUMNS_SQL, EXISTING_SQL, imagePath, insertGiftSql } from '../scripts/sample-gifts/sql.mjs';
import { type Caller, TestDb } from './harness.ts';

const ROLES = ['ELECTRICIAN', 'DEALER'] as const;

describe('sample gifts script (ADR-0024 §6)', () => {
  let db: TestDb;
  let admin: Caller;

  /** Runs the script's inserts for every role and gift; returns the new ids (null: skipped). */
  const seed = async () => {
    const ids: (string | null)[] = [];
    for (const role of ROLES) {
      for (const g of GIFTS) {
        const rows = await db.sql(insertGiftSql(role, g, imagePath(g.slug, role)));
        ids.push(rows[0]?.id ?? null);
      }
    }
    return ids;
  };

  before(async () => {
    db = await TestDb.create();
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.exec(`delete from app.gift_requests; delete from app.gifts; delete from app.admin_audit`);
  });
  after(() => db.close());

  test('the six samples, Steam Iron 500 to Motorcycle 10,000, each marked as a sample', () => {
    assert.deepEqual(GIFTS.map((g: any) => [g.slug, g.name, g.points]), [
      ['steam-iron', 'Steam Iron', 500],
      ['electric-kettle', 'Electric Kettle', 1000],
      ['bicycle', 'Bicycle', 1500],
      ['smartphone', 'Smartphone', 3000],
      ['holiday-trip', 'Holiday Trip', 5000],
      ['motorcycle', 'Motorcycle', 10000],
    ]);
    for (const g of GIFTS as any[]) {
      assert.match(g.description, /^Sample gift — Pantan will update the details\. \S/);
      assert.ok(g.description.length <= 1000);
    }
  });

  test('adds them to both lists as the panel would, logged, and a second run adds nothing', async () => {
    assert.deepEqual((await db.sql(COLUMNS_SQL)).map((r) => r.column_name).sort(), ['description', 'id']);
    const ids = await seed();
    assert.equal(ids.length, 12);
    for (const id of ids) assert.match(String(id), /^GF-\d{5}$/);
    assert.equal(new Set(ids).size, 12);

    const panel = (await db.ok(admin, 'admin_list_gifts')).gifts;
    assert.deepEqual(
      panel.map((g: any) => [g.role, g.order, g.name, g.points, g.active, g.imagePath]),
      ROLES.flatMap((role) =>
        GIFTS.map((g: any, i: number) => [role, i + 1, g.name, g.points, true, imagePath(g.slug, role)]),
      ),
    );
    assert.deepEqual(panel.map((g: any) => g.description), [...GIFTS, ...GIFTS].map((g: any) => g.description));
    assert.equal(imagePath('steam-iron', 'ELECTRICIAN'), 'gifts/steam-iron-20261225-000000-ele.png');
    assert.equal(imagePath('steam-iron', 'DEALER'), 'gifts/steam-iron-20261225-000000-dlr.png');

    // The app sees them with their pictures and descriptions.
    const el = await db.user('ELECTRICIAN', { publicId: 'EL-19501', username: 'el19501', name: 'Nabil' });
    const app = (await db.ok({ uid: el }, 'list_gifts')).gifts;
    assert.equal(app.length, 6);
    assert.match(app[0].imageUrl, /\/storage\/v1\/object\/public\/banners\/gifts\/steam-iron-20261225-000000-ele\.png$/);
    assert.equal(app[4].description, (GIFTS[4] as any).description);

    const log = await db.sql(`select admin_uid, admin_email, op, outcome, args from app.admin_audit order by id`);
    assert.equal(log.length, 12);
    for (const r of log) assert.deepEqual([r.admin_uid, r.admin_email, r.op, r.outcome], [null, AUDIT_BY, 'admin_save_gift', 'ok']);
    assert.deepEqual(log[0].args, {
      role: 'ELECTRICIAN', name: 'Steam Iron', points: 500, description: (GIFTS[0] as any).description,
      imagePath: 'gifts/steam-iron-20261225-000000-ele.png', active: true,
    });

    // Again: nothing new, nothing logged.
    assert.deepEqual(await seed(), Array(12).fill(null));
    assert.equal((await db.one(`select count(*)::int as n from app.gifts`)).n, 12);
    assert.equal((await db.one(`select count(*)::int as n from app.admin_audit`)).n, 12);
    assert.equal((await db.sql(EXISTING_SQL)).length, 12);
  });

  test('skips a name already on that list in any case, goes after Pantan\'s own, and never past 20', async () => {
    await db.ok(admin, 'admin_save_gift', { role: 'DEALER', name: 'Toolkit', points: 300 });
    await db.ok(admin, 'admin_save_gift', { role: 'DEALER', name: 'STEAM  IRON', points: 800 });
    for (let i = 1; i <= 17; i++) {
      await db.sql(`delete from app.rate_limits`);
      await db.ok(admin, 'admin_save_gift', { role: 'ELECTRICIAN', name: `Gift ${i}`, points: i });
    }
    const ids = await seed();
    // Electricians: 17 + 3 = 20, so the last three samples don't fit.
    assert.deepEqual(ids.slice(0, 6).map(Boolean), [true, true, true, false, false, false]);
    assert.equal((await db.one(`select count(*)::int as n from app.gifts where role = 'ELECTRICIAN'`)).n, 20);
    // Dealers: the panel saved "STEAM  IRON" as "STEAM IRON", the same name as "Steam Iron" in
    // another case, so that sample is skipped; the rest go after Pantan's two.
    assert.deepEqual(ids.slice(6).map(Boolean), [false, true, true, true, true, true]);
    const dealers = (await db.ok(admin, 'admin_list_gifts')).gifts.filter((g: any) => g.role === 'DEALER');
    assert.deepEqual(dealers.map((g: any) => [g.order, g.name]), [
      [1, 'Toolkit'], [2, 'STEAM IRON'], [3, 'Electric Kettle'], [4, 'Bicycle'], [5, 'Smartphone'], [6, 'Holiday Trip'], [7, 'Motorcycle'],
    ]);
    assert.equal(dealers[1].points, 800);
  });

  test('quotes in the text are safe', async () => {
    const g = { name: "Pantan's Kit", points: 700, description: "It's a '; drop table app.gifts; -- kit" };
    const [row] = await db.sql(insertGiftSql('DEALER', g, "gifts/pantan's-kit.png"));
    assert.ok(row.id);
    assert.deepEqual(await db.one(`select name, description, image_path from app.gifts where id = $1`, [row.id]), {
      name: "Pantan's Kit", description: g.description, image_path: "gifts/pantan's-kit.png",
    });
  });
});

describe('sample gifts script before migration 32', () => {
  test('finds no description column, so it stops before changing anything', async () => {
    const db = await TestDb.create('20261225000032');
    try {
      assert.deepEqual((await db.sql(COLUMNS_SQL)).map((r) => r.column_name), ['id']);
    } finally {
      await db.close();
    }
  });
});
