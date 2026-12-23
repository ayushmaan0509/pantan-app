/**
 * Distributor claims (build spec §10.3), notifications, content, support, and the daily job
 * that keeps tables bounded (ADR-0009 §12).
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { TestDb } from './harness.ts';

describe('claims, content and housekeeping', () => {
  let db: TestDb;
  let n = 0;
  let admin: string;
  const distributor = async (points: number) => {
    const uid = await db.user('DISTRIBUTOR', { publicId: `DS-${String(++n).padStart(4, '0')}`, username: `dist${n}`, business: 'PQR Distributors' });
    await db.grant(uid, points);
    return uid;
  };
  const invoice = (uid: string) => ({ name: 'inv.pdf', mimeType: 'application/pdf', path: `invoices/${uid}/inv.pdf` });

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    admin = await db.authUser('admin@pantan.example', { admin: true });
  });
  after(() => db.close());

  test('a claim reserves points; Pantan pays or rejects it', async () => {
    const me = await distributor(5000);
    // The invoice is optional since ADR-0015; Pantan's setting can make it required again.
    await db.sql(`update app.settings set value = 'true' where key = 'require_claim_invoice'`);
    assert.equal((await db.api({ uid: me }, 'create_claim', { points: 1000 })).error?.meta.field, 'invoice');
    await db.sql(`update app.settings set value = 'false' where key = 'require_claim_invoice'`);
    const wrongFolder = { ...invoice(me), path: 'invoices/someone-else/inv.pdf' };
    assert.equal((await db.api({ uid: me }, 'create_claim', { points: 1000, invoice: wrongFolder })).error?.meta.field, 'invoice');
    assert.equal((await db.api({ uid: me }, 'create_claim', { points: 0, invoice: invoice(me) })).error?.code, 'BELOW_MIN');
    assert.equal((await db.api({ uid: me }, 'create_claim', { points: 5001, invoice: invoice(me) })).error?.code, 'INSUFFICIENT');

    const c = await db.ok({ uid: me }, 'create_claim', { points: 3000, invoice: invoice(me) });
    assert.match(c.id, /^CL-\d{4}$/);
    assert.equal(c.status, 'SUBMITTED');
    assert.equal(c.amount, 3000);
    assert.deepEqual(c.invoice, { name: 'inv.pdf', mimeType: 'application/pdf' });
    assert.deepEqual(await db.wallet(me), { available: 2000, on_hold: 0, frozen: 0, in_claims: 3000, lifetime_earned: 5000 });

    const paid = await db.ok({ uid: admin, admin: true }, 'admin_pay_claim', { id: c.id, paymentRef: 'UTR123' });
    assert.equal(paid.status, 'PAID');
    assert.equal(paid.paymentRef, 'UTR123');
    assert.equal((await db.wallet(me)).in_claims, 0);
    assert.equal((await db.api({ uid: admin, admin: true }, 'admin_reject_claim', { id: c.id, reason: 'x' })).error?.code, 'INVALID_STATE');

    const c2 = await db.ok({ uid: me }, 'create_claim', { points: 500, invoice: invoice(me) });
    await db.ok({ uid: admin, admin: true }, 'admin_reject_claim', { id: c2.id, reason: 'Invoice could not be verified.' });
    assert.equal((await db.wallet(me)).available, 2000);
    const list = await db.ok({ uid: me }, 'list_claims');
    assert.deepEqual(list.map((x: any) => x.status), ['REJECTED', 'PAID']);
    assert.equal((await db.ok({ uid: me }, 'get_claim', { id: c2.id })).rejectReason, 'Invoice could not be verified.');
    const notes = (await db.ok({ uid: me }, 'get_notifications')).map((x: any) => x.title);
    assert.deepEqual(notes.slice(0, 2), ['Claim Rejected', 'Claim Under Review']);
    assert.deepEqual(await db.ledgerMismatches(), []);
  });

  test('another distributor can’t read my claim', async () => {
    const me = await distributor(1000);
    const c = await db.ok({ uid: me }, 'create_claim', { points: 100, invoice: invoice(me) });
    const other = await distributor(0);
    assert.equal((await db.api({ uid: other }, 'get_claim', { id: c.id })).error?.code, 'NOT_FOUND');
  });

  test('notifications: read one, read all', async () => {
    const me = await distributor(1000);
    await db.ok({ uid: me }, 'create_claim', { points: 100, invoice: invoice(me) });
    await db.ok({ uid: me }, 'create_claim', { points: 100, invoice: invoice(me) });
    const [a] = await db.ok({ uid: me }, 'get_notifications');
    await db.ok({ uid: me }, 'mark_notification_read', { id: a.id });
    assert.deepEqual((await db.ok({ uid: me }, 'get_notifications')).map((x: any) => x.read), [true, false]);
    await db.ok({ uid: me }, 'mark_all_notifications_read');
    assert.deepEqual((await db.ok({ uid: me }, 'get_notifications')).map((x: any) => x.read), [true, true]);
    await db.ok({ uid: me }, 'mark_notification_read', { id: 'not-a-uuid' });
  });

  test('content: banners, offers, products and documents', async () => {
    await db.setClock('2026-09-22T06:00:00Z');
    await db.exec(`
      insert into app.offers (id, type, sort_order, title, subtitle, date_text, starts_at, ends_at, multiplier, label,
                              card, detail)
      values ('dpw', 'MULTIPLIER', 1, 'Double Points Week', 'Earn 2x points', '19 Sep',
              '2026-09-20T00:00:00+05:30', '2026-09-30T23:59:00+05:30', 2, 'Double Points Week',
              '{"kind":"OFFER","tag":"Offer","showProgress":false,"linkLabel":"View Details"}',
              '{"eyebrow":"LIVE","title":"Double Points","subtitle":"2x","showEndsAt":true,"coinBig":"2X","coinSmall":"POINTS","rows":[],"steps":["Scan"]}');
      insert into app.offers (id, type, sort_order, title, subtitle, date_text, goal, bonus, card)
      values ('fest', 'CAMPAIGN', 2, 'Festive Campaign', 'Scan 3', '20 Sep', 3, 100,
              '{"kind":"CAMPAIGN","tag":"Reward Campaign","showProgress":true}');
      insert into app.banners (id, sort_order, offer_id, hero_subtitle, data)
      values ('b1', 1, 'dpw', 'Hero subtitle', '{"pill":"LIVE SCHEME","eyebrow":"E","title":"T","subtitle":"S","coinBig":"2X","coinSmall":"P","cta":{"label":"Go","link":{"screen":"OfferDetail"}}}');
      insert into app.content (kind, id, sort_order, data) values
        ('faq', 'f1', 1, '{"id":"f1","q":"Q?","a":"A."}'),
        ('document', 'switches', 0, '{"id":"switches","title":"Switches Catalogue"}');
    `);
    const banners = await db.ok({}, 'get_home_banners');
    assert.equal(banners[0].endsAt, '2026-09-30T18:29:00.000Z');
    const el = await db.user('ELECTRICIAN', { publicId: 'EL-19999', username: 'contentel' });
    const feed = await db.ok({ uid: el }, 'get_offers');
    assert.equal(feed.hero.subtitle, 'Hero subtitle');
    assert.equal(feed.hero.total, 1);
    assert.deepEqual(feed.offers[1].progress, { current: 0, goal: 3, label: '0/3 scans' });
    assert.equal(feed.offers[0].progress, undefined);
    const offer = await db.ok({}, 'get_offer', { id: 'dpw' });
    assert.equal(offer.validText, 'Valid 20–30 Sep 2026');
    assert.equal(offer.rules, '[ADD OFFER TERMS]');
    const [code] = await db.codes('P-101', 1);
    assert.equal((await db.ok({}, 'get_product', { id: code })).id, 'P-101');
    assert.equal((await db.ok({}, 'get_product', { id: 'p-1106' })).categoryName, 'MCBs');
    assert.deepEqual((await db.ok({}, 'get_products', { category: 'mcbs' })).map((p: any) => p.id), ['P-1106']);
    const groups = await db.ok({}, 'get_categories');
    assert.deepEqual(groups.map((g: any) => [g.id, g.productCount, g.series]), [['switches', 1, ['Regular']], ['mcbs', 1, ['SP MCB']], ['plates', 1, ['Silvera']]]);
    assert.equal((await db.api({}, 'get_product', { id: 'NOPE' })).error?.code, 'NOT_FOUND');
    assert.equal((await db.ok({}, 'get_document', { id: 'PdfSwitches' })).title, 'Switches Catalogue');
    assert.deepEqual(await db.ok({}, 'get_faqs'), [{ id: 'f1', q: 'Q?', a: 'A.' }]);
  });

  test('support tickets, with photos only from the user’s own folder', async () => {
    const el = await db.user('ELECTRICIAN', { publicId: 'EL-19998', username: 'ticketel' });
    const t = await db.ok({ uid: el }, 'submit_issue', { category: 'Scan problem', text: 'It failed', photoPath: `issues/${el}/a.jpg` });
    assert.match(t.ticketId, /^T-\d{4}$/);
    assert.equal((await db.api({ uid: el }, 'submit_issue', { category: 'Other', photoPath: 'issues/x/a.jpg' })).error?.meta.field, 'photo');
    assert.equal((await db.api({ ip: '198.51.100.77' }, 'submit_issue', { category: 'Other', photoPath: 'issues/x/a.jpg' })).error?.meta.field, 'photo');
  });

  test('the daily job keeps tables bounded', async () => {
    const me = await distributor(0);
    await db.sql(`insert into app.notifications (uid, type, title, body, tone, icon, created_at)
                  select $1, 'T', 't', 'b', 'ink', 'x', app.clock() - make_interval(mins => n)
                  from generate_series(1, 130) n`, [me]);
    await db.sql(`insert into app.rate_limits values ('old', app.clock() - interval '3 days', 1)`);
    const orphan = await db.authUser('orphan@example.com');
    await db.sql(`update auth.users set created_at = app.clock() - interval '2 days' where id = $1`, [orphan]);
    const fresh = await db.authUser('fresh@example.com');
    await db.sql(`select app.job_daily()`);
    assert.equal((await db.one(`select count(*)::int as c from app.notifications where uid = $1`, [me])).c, 100);
    assert.equal((await db.one(`select count(*)::int as c from app.rate_limits where key = 'old'`)).c, 0);
    assert.equal((await db.one(`select count(*)::int as c from auth.users where id = $1`, [orphan])).c, 0);
    assert.equal((await db.one(`select count(*)::int as c from auth.users where id = $1`, [fresh])).c, 1);
    assert.equal((await db.one(`select count(*)::int as c from auth.users where id = $1`, [admin])).c, 1);
  });
});
