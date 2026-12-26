/**
 * App customisation from the admin panel (ADR-0012): picture banners, uploaded PDFs, catalogue
 * editing, and admin-only storage. Plus: every new ADR-0012/0013 operation is limited, and the
 * admin ones refuse everyone else.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check, orNull } from './shape.ts';

const BASE = 'https://jwafwxjkwvyjparjiakr.supabase.co/storage/v1/object/public';

const AdminBanner = {
  id: 'string', order: 'int', imagePath: 'string', imageUrl: 'string', label: 'string',
  link: { type: 'NONE|GROUP|PRODUCT|DOCUMENT|SCAN', 'id?': 'string' },
  roles: ['ELECTRICIAN|DEALER|DISTRIBUTOR'], // ADR-0020
  active: 'boolean', startsAt: 'iso|null', endsAt: 'iso|null', showing: 'boolean', updatedAt: 'iso',
};
const PictureBanner = {
  id: 'string', order: 'int', type: 'PICTURE', imageUrl: 'string', label: 'string',
  'link?': { screen: 'string', 'params?': 'record' },
};
const PdfFile = { docId: 'string', path: 'string', fileUrl: 'string', pages: 'int', sizeMb: 'number', updatedAt: 'iso', updatedBy: 'string|null' };
const AdminBrochure = {
  id: 'string', order: 'int', title: 'string', category: 'string', kind: 'string', docId: 'string',
  pages: 'int', sizeMb: 'number', file: orNull(PdfFile),
};
const GroupRow = {
  id: 'string', name: 'string', kind: 'string', sortOrder: 'int', defaultPoints: 'int|null', dealerDefaultPoints: 'int|null',
  visible: 'boolean', keywords: ['string'], productCount: 'int', earningCount: 'int', updatedAt: 'iso',
};
const ProductRow = {
  id: 'string', qrNo: 'int', groupId: 'string', 'series?': 'string', name: 'string', fullName: 'string',
  description: 'string', specs: [{ label: 'string', value: 'string' }], points: 'int|null', effectivePoints: 'int|null',
  dealerPoints: 'int|null', effectiveDealerPoints: 'int|null', mrp: 'int|null', earnsPoints: 'boolean', active: 'boolean',
  codesIssued: 'int', codesUsed: 'int', boxCodesIssued: 'int', boxCodesUsed: 'int',
  // ADR-0026.
  unitsPerCarton: 'int', imagePath: 'string|null', imageUrl: 'string|null',
};

/** Every operation ADR-0012 and ADR-0013 added. */
const NEW_OPS: Record<string, string> = {
  get_app_config: 'anon', lookup_dealer: 'anon',
  get_my_dealer_request: 'guest', change_dealer: 'guest',
  verify_box_code: 'user', claim_box_points: 'user', list_electrician_requests: 'user', approve_electrician: 'user', reject_electrician: 'user',
  admin_list_flags: 'admin', admin_set_flag: 'admin', admin_list_electrician_requests: 'admin', admin_approve_electrician: 'admin',
  admin_reject_electrician: 'admin', admin_list_banners: 'admin', admin_save_banner: 'admin', admin_delete_banner: 'admin',
  admin_reorder_banners: 'admin', admin_list_pdfs: 'admin', admin_set_group_pdf: 'admin', admin_clear_group_pdf: 'admin',
  admin_save_brochure: 'admin', admin_delete_brochure: 'admin', admin_create_group: 'admin', admin_update_group: 'admin',
  admin_reorder_groups: 'admin', admin_delete_group: 'admin', admin_create_product: 'admin', admin_storage_usage: 'admin',
};

describe('app customisation (ADR-0012)', () => {
  const NOW = '2026-12-01T06:00:00.000Z';
  let db: TestDb;
  let admin: Caller;
  let el: string;

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    await db.setClock(NOW);
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil' });
    await db.exec(`
      insert into app.content (kind, id, sort_order, data) values
        ('document', 'switches', 1, '{"id":"switches","title":"Switches Catalogue","pages":16,"sizeMb":4.2,"updatedAt":"2026-11-28T06:30:00.000Z","assetKey":"switches"}'),
        ('document', 'catalogue', 2, '{"id":"catalogue","title":"Product Catalogue 2026","pages":64,"sizeMb":18.4,"assetKey":"catalogue","isCatalogue":true}'),
        ('brochure', 'brochure-switches', 1, '{"id":"brochure-switches","category":"Switches","title":"Modular Switches Range","pages":12,"sizeMb":4.2,"kind":"switch","docId":"brochure-switches"}');
      update app.product_groups set doc_id = 'switches', pdf_pages = 16, pdf_size_mb = 4.2 where id = 'switches';
    `);
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('every new operation has limits, and the admin ones refuse everyone else', async () => {
    const rows = await db.sql(`select op, access, per_min, per_day from app.api_ops where op = any ($1)`, [Object.keys(NEW_OPS)]);
    assert.equal(rows.length, Object.keys(NEW_OPS).length);
    for (const r of rows) {
      assert.equal(r.access, NEW_OPS[r.op], r.op);
      assert.ok(r.per_min > 0 && r.per_day >= r.per_min, r.op);
    }
    const noProfile = { uid: await db.authUser('verified-only@example.com') };
    for (const [op, access] of Object.entries(NEW_OPS)) {
      if (access !== 'admin') continue;
      for (const caller of [{ ip: '198.51.100.3' }, { uid: el }, noProfile] as Caller[]) {
        assert.equal((await db.api(caller, op, {})).error?.code, 'UNAUTHENTICATED', op);
      }
    }
    // Reads aren't logged; every admin action is.
    const audited = (await db.sql(`select op from app.api_ops where op = any ($1) and audit`, [Object.keys(NEW_OPS)])).map((r) => r.op);
    for (const op of audited) assert.ok(!/^admin_(list|storage)/.test(op), op);
    assert.equal(audited.length, Object.keys(NEW_OPS).filter((o) => /^admin_/.test(o) && !/^admin_(list|storage)/.test(o)).length);
  });

  // ---------------------------------------------------------------- banners

  test('picture banners: on and in date only, with a public imageUrl and the tap target as a DeepLink', async () => {
    const PICTURES = { pictures: true }; // what the app sends from the build that draws picture banners
    assert.deepEqual(await db.ok({}, 'get_home_banners', PICTURES), []); // the app falls back to its bundled banners
    const a = await db.ok(admin, 'admin_save_banner', { imagePath: 'home/diwali.webp', label: 'Diwali offer', link: { type: 'GROUP', id: 'switches' } });
    check(a, AdminBanner);
    assert.deepEqual([a.imageUrl, a.active, a.showing, a.startsAt, a.endsAt, a.link], [`${BASE}/banners/home/diwali.webp`, true, true, null, null, { type: 'GROUP', id: 'switches' }]);
    const b = await db.ok(admin, 'admin_save_banner', { imagePath: 'home/new.png', label: 'New plates', link: { type: 'PRODUCT', id: 'p-701' }, startsAt: '2026-12-05T00:00:00+05:30' });
    const c = await db.ok(admin, 'admin_save_banner', { imagePath: 'home/old.jpg', label: 'Old', endsAt: '2026-11-30T00:00:00Z' });
    const d = await db.ok(admin, 'admin_save_banner', { imagePath: 'home/off.jpg', label: 'Off', active: false, link: { type: 'SCAN' } });
    const e = await db.ok(admin, 'admin_save_banner', { imagePath: 'home/pdf.jpeg', label: 'Catalogue', link: { type: 'DOCUMENT', id: 'catalogue' } });
    assert.deepEqual([b.showing, c.showing, d.showing], [false, false, false]);

    // The app released before ADR-0012 asks with no arguments. It draws every banner as a designed
    // card (b.cta.label…), so it never gets a picture banner and keeps its bundled ones.
    assert.deepEqual(await db.ok({}, 'get_home_banners'), []);
    assert.deepEqual(await db.ok({}, 'get_home_banners', { pictures: 'yes' }), []);
    const home = await db.ok({}, 'get_home_banners', PICTURES);
    for (const x of home) check(x, PictureBanner);
    assert.deepEqual(home, [
      { id: a.id, order: a.order, type: 'PICTURE', imageUrl: `${BASE}/banners/home/diwali.webp`, label: 'Diwali offer', link: { screen: 'CategoryProducts', params: { category: 'switches' } } },
      { id: e.id, order: e.order, type: 'PICTURE', imageUrl: `${BASE}/banners/home/pdf.jpeg`, label: 'Catalogue', link: { screen: 'PdfViewer', params: { id: 'catalogue' } } },
    ]);
    // In date once its start comes; the product link reads as ProductDetail.
    await db.setClock('2026-12-05T00:00:00+05:30');
    const later = await db.ok({}, 'get_home_banners', PICTURES);
    assert.deepEqual(later.find((x: any) => x.id === b.id).link, { screen: 'ProductDetail', params: { id: 'P-701' } });
    await db.setClock(NOW);
    // Switched on: the SCAN link has no params.
    await db.ok(admin, 'admin_save_banner', { id: d.id, active: true });
    assert.deepEqual((await db.ok({}, 'get_home_banners', PICTURES)).find((x: any) => x.id === d.id).link, { screen: 'Scan' });

    // A designed banner (the old form) still comes through in its own shape, and is the only hero.
    await db.exec(`insert into app.banners (id, sort_order, data) values ('designed', 0, '{"pill":"LIVE","eyebrow":"E","title":"T","subtitle":"S","coinBig":"2X","coinSmall":"P","cta":{"label":"Go","link":{"screen":"Offers"}}}')`);
    const mixed = await db.ok({}, 'get_home_banners', PICTURES);
    assert.deepEqual([mixed[0].id, mixed[0].type, mixed[0].pill], ['designed', undefined, 'LIVE']);
    // The released app gets the designed one only.
    assert.deepEqual((await db.ok({}, 'get_home_banners')).map((x: any) => x.id), ['designed']);
    const feed = await db.ok({ uid: el }, 'get_offers');
    assert.deepEqual([feed.hero.id, feed.hero.total], ['designed', 1]);
    await db.exec(`delete from app.banners where id = 'designed'`);

    // Reorder (every picture banner once), edit, delete.
    const ids = (await db.ok(admin, 'admin_list_banners')).map((x: any) => x.id);
    assert.deepEqual(ids, [a.id, b.id, c.id, d.id, e.id]);
    const reordered = await db.ok(admin, 'admin_reorder_banners', { ids: [e.id, a.id, b.id, c.id, d.id] });
    for (const x of reordered) check(x, AdminBanner);
    assert.deepEqual(reordered.map((x: any) => [x.id, x.order]), [[e.id, 1], [a.id, 2], [b.id, 3], [c.id, 4], [d.id, 5]]);
    assert.equal((await db.ok({}, 'get_home_banners', PICTURES))[0].id, e.id);
    for (const bad of [[e.id, a.id], [e.id, a.id, b.id, c.id, d.id, d.id], [e.id, a.id, b.id, c.id, 'BN-00000']]) {
      assert.equal((await db.api(admin, 'admin_reorder_banners', { ids: bad })).error?.meta.field, 'ids');
    }
    const edited = await db.ok(admin, 'admin_save_banner', { id: a.id, label: 'Diwali!', link: null, endsAt: '2026-12-10T00:00:00Z' });
    assert.deepEqual([edited.label, edited.link, edited.endsAt, edited.imagePath], ['Diwali!', { type: 'NONE' }, '2026-12-10T00:00:00.000Z', 'home/diwali.webp']);
    assert.equal((await db.ok({}, 'get_home_banners', PICTURES)).find((x: any) => x.id === a.id).link, undefined);
    await db.ok(admin, 'admin_delete_banner', { id: c.id });
    assert.equal((await db.api(admin, 'admin_delete_banner', { id: c.id })).error?.code, 'NOT_FOUND');

    // Validation.
    const bad: [object, string][] = [
      [{ imagePath: 'x.gif', label: 'L' }, 'imagePath'],
      [{ imagePath: '../x.jpg', label: 'L' }, 'imagePath'],
      [{ imagePath: 'x.jpg' }, 'label'],
      [{ imagePath: 'x.jpg', label: 'L', link: { type: 'GROUP', id: 'nope' } }, 'link'],
      [{ imagePath: 'x.jpg', label: 'L', link: { type: 'WEB', id: 'x' } }, 'link'],
      [{ imagePath: 'x.jpg', label: 'L', startsAt: '2026-12-10T00:00:00Z', endsAt: '2026-12-09T00:00:00Z' }, 'endsAt'],
      [{ imagePath: 'x.jpg', label: 'L', startsAt: 'someday' }, 'startsAt'],
      [{ imagePath: 'x.jpg', label: 'x'.repeat(81) }, 'label'],
    ];
    for (const [args, field] of bad) {
      assert.equal((await db.api(admin, 'admin_save_banner', args)).error?.meta.field, field, JSON.stringify(args));
    }
    assert.equal((await db.api(admin, 'admin_save_banner', { id: 'BN-99999', label: 'x' })).error?.code, 'NOT_FOUND');
  });

  // ---------------------------------------------------------------- PDFs

  test('PDFs: a group’s catalogue, a new group’s, the "All products" one; cleared, the samples come back', async () => {
    const before = (await db.ok({}, 'get_categories')).find((g: any) => g.id === 'switches');
    assert.equal(before.fileUrl, undefined);
    const f = await db.ok(admin, 'admin_set_group_pdf', { groupId: 'switches', path: 'groups/switches-2027.pdf', pages: 20, sizeMb: 5.25 });
    check(f, PdfFile);
    assert.deepEqual([f.docId, f.fileUrl, f.updatedAt, f.updatedBy], ['switches', `${BASE}/catalogue/groups/switches-2027.pdf`, NOW, 'ops@pantan.example']);
    const sw = (await db.ok({}, 'get_categories')).find((g: any) => g.id === 'switches');
    assert.deepEqual([sw.docId, sw.fileUrl, sw.pages, sw.sizeMb, sw.updatedAt], ['switches', f.fileUrl, 20, 5.25, NOW]);
    const doc = await db.ok({}, 'get_document', { id: 'PdfSwitches' });
    assert.deepEqual([doc.title, doc.assetKey, doc.fileUrl, doc.pages, doc.sizeMb], ['Switches Catalogue', 'switches', f.fileUrl, 20, 5.25]);

    // Plates had no PDF: it gets one, under its own id, with a plain document.
    await db.ok(admin, 'admin_set_group_pdf', { groupId: 'plates', path: 'groups/plates.pdf', pages: 4, sizeMb: 1 });
    assert.equal((await db.ok({}, 'get_categories')).find((g: any) => g.id === 'plates').docId, 'plates');
    const plates = await db.ok({}, 'get_document', { id: 'plates' });
    assert.deepEqual(plates, {
      id: 'plates', title: 'Plates Catalogue', eyebrow: 'PRODUCT RANGE', coverTitle: 'Plates', kind: 'switch', features: [], rows: [],
      assetKey: '', isCatalogue: false, fileUrl: `${BASE}/catalogue/groups/plates.pdf`, pages: 4, sizeMb: 1, updatedAt: NOW,
    });

    await db.ok(admin, 'admin_set_group_pdf', { groupId: 'all', path: 'all/catalogue-2027.pdf', pages: 80, sizeMb: 7.9 });
    const all = await db.ok({}, 'get_document', { id: 'CatalogueBrochure' });
    assert.deepEqual([all.title, all.isCatalogue, all.fileUrl, all.pages], ['Product Catalogue 2026', true, `${BASE}/catalogue/all/catalogue-2027.pdf`, 80]);

    const list = await db.ok(admin, 'admin_list_pdfs');
    check(list, {
      catalogue: orNull(PdfFile), groups: [{ groupId: 'string', name: 'string', docId: 'string|null', file: orNull(PdfFile) }],
      brochures: [AdminBrochure],
    });
    assert.equal(list.catalogue.path, 'all/catalogue-2027.pdf');
    assert.deepEqual(list.groups.map((g: any) => [g.groupId, g.docId, g.file?.path ?? null]), [
      ['switches', 'switches', 'groups/switches-2027.pdf'], ['mcbs', null, null], ['plates', 'plates', 'groups/plates.pdf'],
    ]);

    // Clearing: the sample comes back for switches; plates has no PDF again.
    await db.ok(admin, 'admin_clear_group_pdf', { groupId: 'switches' });
    await db.ok(admin, 'admin_clear_group_pdf', { groupId: 'plates' });
    await db.ok(admin, 'admin_clear_group_pdf', { groupId: 'all' });
    const cats = await db.ok({}, 'get_categories');
    assert.deepEqual([cats[0].fileUrl, cats[0].pages, cats[0].sizeMb], [undefined, 16, 4.2]);
    assert.equal(cats.find((g: any) => g.id === 'plates').docId, undefined);
    assert.equal((await db.api({}, 'get_document', { id: 'plates' })).error?.code, 'NOT_FOUND');
    assert.equal((await db.ok({}, 'get_document', { id: 'catalogue' })).fileUrl, undefined);

    for (const [args, field] of [
      [{ groupId: 'mcbs', path: 'x.docx', pages: 1, sizeMb: 1 }, 'path'],
      [{ groupId: 'mcbs', path: 'x.pdf', pages: 0, sizeMb: 1 }, 'pages'],
      [{ groupId: 'mcbs', path: 'x.pdf', pages: 1, sizeMb: 8.5 }, 'sizeMb'],
    ] as [object, string][]) {
      assert.equal((await db.api(admin, 'admin_set_group_pdf', args)).error?.meta.field, field, JSON.stringify(args));
    }
    assert.equal((await db.api(admin, 'admin_set_group_pdf', { groupId: 'nope', path: 'x.pdf', pages: 1, sizeMb: 1 })).error?.code, 'NOT_FOUND');
  });

  test('brochures: create, update and delete; the app’s list carries the fileUrl', async () => {
    const made = await db.ok(admin, 'admin_save_brochure', { title: 'MCB Guide', category: 'MCBs', kind: 'mcb', path: 'brochures/mcb.pdf', pages: 6, sizeMb: 2 });
    check(made, AdminBrochure);
    assert.match(made.id, /^brochure-\d{5}$/);
    assert.equal(made.docId, made.id);
    let app = await db.ok({}, 'get_brochures');
    assert.deepEqual(app.map((b: any) => b.id), ['brochure-switches', made.id]);
    assert.deepEqual(app[1], {
      id: made.id, docId: made.id, title: 'MCB Guide', category: 'MCBs', kind: 'mcb', pages: 6, sizeMb: 2,
      fileUrl: `${BASE}/catalogue/brochures/mcb.pdf`, updatedAt: NOW,
    });
    assert.equal((await db.ok({}, 'get_document', { id: made.id })).title, 'MCB Guide');
    // The seeded brochure keeps its sample until a file is uploaded for it.
    assert.equal(app[0].fileUrl, undefined);
    await db.ok(admin, 'admin_save_brochure', { id: 'brochure-switches', path: 'brochures/sw.pdf', pages: 14, sizeMb: 3.5 });
    const renamed = await db.ok(admin, 'admin_save_brochure', { id: made.id, title: 'MCB Range 2027' });
    assert.deepEqual([renamed.title, renamed.file.path], ['MCB Range 2027', 'brochures/mcb.pdf']);
    app = await db.ok({}, 'get_brochures');
    assert.deepEqual([app[0].fileUrl, app[0].pages, app[1].title], [`${BASE}/catalogue/brochures/sw.pdf`, 14, 'MCB Range 2027']);
    assert.equal((await db.ok({}, 'get_document', { id: 'brochure-switches' })).fileUrl, `${BASE}/catalogue/brochures/sw.pdf`);

    await db.ok(admin, 'admin_delete_brochure', { id: made.id });
    assert.deepEqual((await db.ok({}, 'get_brochures')).map((b: any) => b.id), ['brochure-switches']);
    assert.equal((await db.one(`select count(*)::int as n from app.pdf_files where doc_id = $1`, [made.id])).n, 0);
    assert.equal((await db.api(admin, 'admin_delete_brochure', { id: made.id })).error?.code, 'NOT_FOUND');
    assert.equal((await db.api(admin, 'admin_save_brochure', { title: 'No file', category: 'X', kind: 'acc' })).error?.meta.field, 'path');
    assert.equal((await db.api(admin, 'admin_save_brochure', { title: 'T', category: 'X', kind: 'lamp', path: 'a.pdf', pages: 1, sizeMb: 1 })).error?.meta.field, 'kind');
  });

  // ---------------------------------------------------------------- catalogue editing

  test('groups: create (id from the name), edit, hide, reorder; only an empty group can be deleted', async () => {
    const g = await db.ok(admin, 'admin_create_group', { name: 'LED Lights & Strips', kind: 'acc', keywords: [' LED ', 'Strip', ''] });
    check(g, GroupRow);
    assert.deepEqual([g.id, g.sortOrder, g.keywords, g.visible, g.defaultPoints, g.dealerDefaultPoints], ['led-lights-strips', 4, ['led', 'strip'], true, null, null]);
    assert.equal((await db.api(admin, 'admin_create_group', { name: 'LED lights - strips', kind: 'acc' })).error?.meta.reason, 'taken');
    assert.equal((await db.api(admin, 'admin_create_group', { name: 'All', kind: 'acc' })).error?.meta.reason, 'taken');
    // A group's PDF is saved under its id, so an id a document already uses is taken too: the "All
    // products" catalogue's, or a brochure's. Otherwise its upload would replace theirs.
    for (const name of ['Catalogue', 'Brochure Switches']) {
      const r = await db.api(admin, 'admin_create_group', { name, kind: 'acc' });
      assert.deepEqual([r.error?.meta.field, r.error?.meta.reason], ['name', 'taken'], name);
    }
    assert.equal((await db.api(admin, 'admin_create_group', { name: '123', kind: 'acc' })).error?.meta.field, 'name');
    assert.equal((await db.api(admin, 'admin_create_group', { name: 'Lamps', kind: 'lamp' })).error?.meta.field, 'kind');
    assert.ok((await db.ok({}, 'get_categories')).some((c: any) => c.id === g.id));

    const renamed = await db.ok(admin, 'admin_update_group', { groupId: g.id, name: 'LED Lights', visible: false });
    assert.deepEqual([renamed.id, renamed.name, renamed.visible, renamed.keywords], [g.id, 'LED Lights', false, ['led', 'strip']]);
    // Points stay on admin_set_group_points, now with dealer points too; only the fields sent change.
    const pts = await db.ok(admin, 'admin_set_group_points', { categoryId: g.id, dealerPoints: 7 });
    assert.deepEqual([pts.defaultPoints, pts.dealerDefaultPoints], [null, 7]);
    assert.deepEqual((await db.ok(admin, 'admin_set_group_points', { categoryId: g.id, points: 12 })).dealerDefaultPoints, 7);

    // Hidden: not on the Products tab, and its products aren't listed.
    const p = await db.ok(admin, 'admin_create_product', { id: 'p-1107', groupId: g.id, name: 'LED Strip 5m' });
    assert.ok(!(await db.ok({}, 'get_categories')).some((c: any) => c.id === g.id));
    assert.deepEqual(await db.ok({}, 'get_products', { category: g.id }), []);
    assert.equal((await db.ok({}, 'get_product', { id: 'P-1107' })).name, 'LED Strip 5m'); // a scan still finds it
    await db.ok(admin, 'admin_update_group', { groupId: g.id, visible: true });
    assert.deepEqual((await db.ok({}, 'get_products', { category: g.id })).map((x: any) => x.id), ['P-1107']);

    const order = await db.ok(admin, 'admin_reorder_groups', { ids: [g.id, 'plates', 'switches', 'mcbs'] });
    for (const x of order) check(x, GroupRow);
    assert.deepEqual((await db.ok({}, 'get_categories')).map((c: any) => c.id), [g.id, 'plates', 'switches', 'mcbs']);
    assert.equal((await db.api(admin, 'admin_reorder_groups', { ids: ['plates'] })).error?.meta.field, 'ids');
    await db.ok(admin, 'admin_reorder_groups', { ids: ['switches', 'mcbs', 'plates', g.id] });

    const full = await db.api(admin, 'admin_delete_group', { groupId: g.id });
    assert.deepEqual([full.error?.code, full.error?.meta], ['INVALID_STATE', { productCount: 1 }]);
    await db.ok(admin, 'admin_update_product', { productId: p.id, groupId: 'switches' });
    assert.equal(await db.ok(admin, 'admin_delete_group', { groupId: g.id }), null);
    assert.equal((await db.api(admin, 'admin_delete_group', { groupId: g.id })).error?.code, 'NOT_FOUND');
  });

  test('products: the next QR number after the highest, both points, full edits; ids and QR numbers never change', async () => {
    const max = (await db.one(`select max(qr_no)::int as m from app.skus`)).m;
    const a = await db.ok(admin, 'admin_create_product', {
      id: ' p-1201k ', groupId: 'mcbs', name: 'DP 40A MCB', series: 'DP MCB', description: 'Two pole.',
      specs: [{ label: 'Rating', value: '40A' }], points: 30, dealerPoints: 8, mrp: 450,
    });
    check(a, ProductRow);
    assert.deepEqual([a.id, a.qrNo, a.fullName, a.points, a.effectivePoints, a.dealerPoints, a.effectiveDealerPoints, a.mrp, a.codesIssued, a.boxCodesIssued],
      ['P-1201K', max + 1, 'DP 40A MCB', 30, 30, 8, 8, 450, 0, 0]);
    const b = await db.ok(admin, 'admin_create_product', { id: 'P-1202', groupId: 'mcbs', name: 'DP 63A MCB' });
    assert.equal(b.qrNo, max + 2);
    assert.deepEqual([b.points, b.dealerPoints, b.effectivePoints, b.description, b.specs], [null, null, null, '', []]);

    for (const [args, field] of [
      [{ id: 'P-101', groupId: 'mcbs', name: 'Dup' }, 'id'],
      [{ id: 'X-1', groupId: 'mcbs', name: 'Bad' }, 'id'],
      [{ id: 'P-1203', groupId: 'nope', name: 'Bad' }, 'groupId'],
      [{ id: 'P-1203', groupId: 'mcbs' }, 'name'],
      [{ id: 'P-1203', groupId: 'mcbs', name: 'S', specs: [{ label: '' }] }, 'specs'],
    ] as [object, string][]) {
      assert.equal((await db.api(admin, 'admin_create_product', args)).error?.meta.field, field, JSON.stringify(args));
    }
    assert.equal((await db.api(admin, 'admin_create_product', { id: 'P-101', groupId: 'mcbs', name: 'Dup' })).error?.meta.reason, 'taken');

    const u = await db.ok(admin, 'admin_update_product', {
      productId: 'P-1202', id: 'P-9999', qrNo: 5, name: 'DP 63A MCB (new)', fullName: 'Pantan DP 63A MCB', series: 'DP MCB',
      description: 'Updated.', specs: [{ label: 'Poles', value: '2' }], groupId: 'switches', dealerPoints: 12,
    });
    assert.deepEqual([u.id, u.name, u.fullName, u.series, u.description, u.specs, u.category], ['P-1202', 'DP 63A MCB (new)', 'Pantan DP 63A MCB', 'DP MCB', 'Updated.', [{ label: 'Poles', value: '2' }], 'switches']);
    const row = (await db.ok(admin, 'admin_list_products', { groupId: 'switches' })).products.find((x: any) => x.id === 'P-1202');
    assert.deepEqual([row.qrNo, row.dealerPoints, row.effectivePoints], [max + 2, 12, 25]); // the group's 25
    await db.ok(admin, 'admin_update_product', { productId: 'P-1202', series: null, dealerPoints: null });
    const cleared = (await db.ok(admin, 'admin_list_products', { groupId: 'switches' })).products.find((x: any) => x.id === 'P-1202');
    assert.deepEqual([cleared.series, cleared.dealerPoints], [undefined, null]);
    // Codes printed for it decode to it.
    const [code] = await db.codes('P-1202', 1);
    assert.equal((await db.ok({}, 'get_product', { id: code })).id, 'P-1202');
    // There's no way to delete a product.
    assert.equal((await db.one(`select count(*)::int as n from app.api_ops where op like '%delete_product%'`)).n, 0);
    // The numbering stops at 1023.
    await db.sql(`insert into app.skus (id, qr_no, group_id, name, full_name) values ('P-9998', 1023, 'mcbs', 'Last', 'Last')`);
    assert.equal((await db.api(admin, 'admin_create_product', { id: 'P-9997', groupId: 'mcbs', name: 'Too many' })).error?.code, 'INVALID_STATE');
    await db.sql(`delete from app.skus where id = 'P-9998'`);
  });

  // ---------------------------------------------------------------- storage

  test('storage: only admins write pictures and PDFs; the buckets have their caps; the panel sees usage', async () => {
    const buckets = await db.sql(`select id, public, file_size_limit::int as size, allowed_mime_types as types from storage.buckets where id in ('banners', 'catalogue') order by id`);
    assert.deepEqual(buckets, [
      { id: 'banners', public: true, size: 307200, types: ['image/jpeg', 'image/png', 'image/webp'] },
      { id: 'catalogue', public: true, size: 8388608, types: ['application/pdf'] },
    ]);
    for (const [bucket, name] of [['banners', 'home/a.jpg'], ['catalogue', 'groups/a.pdf']]) {
      assert.equal(await db.storageWrite({ uid: el }, 'insert', bucket, name), false, `electrician uploads to ${bucket}`);
      assert.equal(await db.storageWrite(admin, 'insert', bucket, name, 200_000), true, `admin uploads to ${bucket}`);
      assert.equal(await db.storageWrite({ uid: el }, 'update', bucket, name), false, `electrician replaces in ${bucket}`);
      assert.equal(await db.storageWrite({ uid: el }, 'delete', bucket, name), false, `electrician deletes from ${bucket}`);
      assert.equal(await db.storageWrite(admin, 'update', bucket, name, 250_000), true, `admin replaces in ${bucket}`);
    }
    // Admins don't get into people's own folders by this.
    assert.equal(await db.storageWrite(admin, 'insert', 'avatars', `${el}/x.jpg`), false);
    assert.equal(await db.storageWrite({ uid: el }, 'insert', 'avatars', `${el}/x.jpg`), true);
    assert.deepEqual(await db.readableObjects(admin), ['banners/home/a.jpg', 'catalogue/groups/a.pdf']);

    const usage = await db.ok(admin, 'admin_storage_usage');
    check(usage, {
      buckets: [{ id: 'string', public: 'boolean', files: 'int', bytes: 'int', fileSizeLimit: 'int|null' }],
      customisationBytes: 'int', capBytes: 'int',
    });
    assert.deepEqual(usage.buckets.find((b: any) => b.id === 'banners'), { id: 'banners', public: true, files: 1, bytes: 250_000, fileSizeLimit: 307200 });
    assert.deepEqual([usage.customisationBytes, usage.capBytes], [500_000, 500 * 1048576]);

    assert.equal(await db.storageWrite(admin, 'delete', 'banners', 'home/a.jpg'), true);
    assert.equal((await db.ok(admin, 'admin_storage_usage')).customisationBytes, 250_000);
  });
});
