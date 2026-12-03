/**
 * The production seed (ADR-0010): Pantan's catalogue and starting content, safe to re-run.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { TestDb } from './harness.ts';

const SEED = readFileSync(new URL('../seed.sql', import.meta.url), 'utf8');
const CATALOGUE = JSON.parse(readFileSync(new URL('../../apps/mobile/src/api/catalogue.json', import.meta.url), 'utf8'));

describe('seed.sql', () => {
  let db: TestDb;
  before(async () => {
    db = await TestDb.create();
    await db.exec(SEED);
  });
  after(() => db.close());

  test('loads every group and product from the catalogue, with unique QR numbers', async () => {
    const groups = await db.ok({}, 'get_categories');
    assert.deepEqual(groups.map((g: any) => g.id), CATALOGUE.groups.map((g: any) => g.id));
    const counts = await db.one(`select count(*)::int as n, count(distinct qr_no)::int as q from app.skus`);
    assert.deepEqual(counts, { n: CATALOGUE.products.length, q: CATALOGUE.products.length });
    const plates = groups.find((g: any) => g.id === 'plates');
    assert.ok(plates.series.includes('Slimlux White'));
  });

  test('nothing earns until Pantan sets points', async () => {
    const earning = await db.one(`select count(*)::int as n from app.skus s where coalesce(app.sku_points(s), 0) > 0`);
    assert.equal(earning.n, 0);
    const p = await db.ok({}, 'get_product', { id: 'P-101' });
    assert.equal(p.points, 0);
    assert.equal(p.earnsPoints, false);
  });

  test('re-running keeps every product’s QR number, and new products get fresh ones', async () => {
    const before = await db.sql(`select id, qr_no from app.skus order by id`);
    await db.exec(`delete from app.skus where id = 'P-101'`);
    await db.exec(SEED);
    const after = await db.sql<{ id: string; qr_no: number }>(`select id, qr_no from app.skus order by id`);
    const unchanged = (rows: any[]) => rows.filter((r) => r.id !== 'P-101');
    assert.deepEqual(unchanged(after), unchanged(before));
    const max = Math.max(...before.map((r: any) => r.qr_no));
    assert.equal(after.find((r) => r.id === 'P-101')!.qr_no, max + 1);
  });

  test('re-running never overwrites an admin’s catalogue edits (ADR-0012 §3)', async () => {
    await db.exec(`
      update app.product_groups set name = 'Edited Switches', keywords = '{edited}', visible = false where id = 'switches';
      update app.skus set name = 'Edited Switch', description = 'Edited.', series = null, sort_order = 99 where id = 'P-101';
      update app.content set data = data || '{"title":"Edited Brochure"}' where kind = 'brochure' and id = 'brochure-switches';
    `);
    await db.exec(SEED);
    assert.deepEqual(await db.one(`select name, keywords, visible from app.product_groups where id = 'switches'`),
      { name: 'Edited Switches', keywords: ['edited'], visible: false });
    assert.deepEqual(await db.one(`select name, description, series, sort_order from app.skus where id = 'P-101'`),
      { name: 'Edited Switch', description: 'Edited.', series: null, sort_order: 99 });
    assert.equal((await db.one(`select data ->> 'title' as t from app.content where kind = 'brochure' and id = 'brochure-switches'`)).t, 'Edited Brochure');
  });

  test('ships the app’s starting content', async () => {
    assert.equal((await db.ok({}, 'get_faqs')).length, 9);
    assert.equal((await db.ok({}, 'get_content', { key: 'terms' })).isSample, true);
    assert.equal((await db.ok({}, 'get_document', { id: 'catalogue' })).isCatalogue, true);
    const feed = await db.ok({}, 'get_offers');
    assert.equal(feed.hero, undefined);
    assert.deepEqual(feed.offers, []);
  });
});
