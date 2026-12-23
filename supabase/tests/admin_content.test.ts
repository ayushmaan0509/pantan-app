/**
 * ADR-0019: the admin edits Terms, Privacy, FAQs and the Help & Support contact details. The app
 * reads them with get_content and get_faqs, as before.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';
import { check } from './shape.ts';

const SEED = readFileSync(new URL('../seed.sql', import.meta.url), 'utf8');

const LegalText = { body: 'string', lastUpdated: 'string|null', updatedAt: 'string|null', isSample: 'boolean' };
const Support = { phone: 'string|null', hours: 'string|null', email: 'string|null', whatsapp: 'string|null', isSample: 'boolean' };
const Faq = { id: 'string', question: 'string', answer: 'string' };
const OPS = ['admin_get_content', 'admin_list_faqs', 'admin_save_faqs', 'admin_set_content', 'admin_set_support'];

describe('admin content: legal text, support details and FAQs (ADR-0019)', () => {
  let db: TestDb;
  let admin: Caller;
  let el: string;

  before(async () => {
    db = await TestDb.create();
    await db.exec(SEED);
    await db.setClock('2026-12-21T20:00:00Z'); // 22 Dec in India
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil' });
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
  });
  after(() => db.close());

  test('limits, and only admins may call the operations', async () => {
    const rows = await db.sql(`select op, access, per_min, per_day, audit from app.api_ops where op = any ($1) order by op`, [OPS]);
    assert.deepEqual(rows, [
      { op: 'admin_get_content', access: 'admin', per_min: 60, per_day: 3000, audit: false },
      { op: 'admin_list_faqs', access: 'admin', per_min: 60, per_day: 3000, audit: false },
      { op: 'admin_save_faqs', access: 'admin', per_min: 30, per_day: 500, audit: true },
      { op: 'admin_set_content', access: 'admin', per_min: 30, per_day: 500, audit: true },
      { op: 'admin_set_support', access: 'admin', per_min: 30, per_day: 500, audit: true },
    ]);
    for (const caller of [{ ip: '198.51.100.7' }, { uid: el }] as Caller[]) {
      for (const op of OPS) {
        assert.equal((await db.api(caller, op, { key: 'terms', body: 'x', items: [] })).error?.code, 'UNAUTHENTICATED', op);
      }
    }
  });

  test('admin_get_content: the seeded text as editable plain text, and the placeholder support details', async () => {
    const c = await db.ok(admin, 'admin_get_content');
    check(c, { terms: LegalText, privacy: LegalText, support: Support });
    assert.equal(c.terms.isSample, true);
    assert.equal(c.terms.lastUpdated, '20 Sep 2026');
    assert.match(c.terms.body, /^# Who can join\n\nElectricians, dealers and distributors/);
    assert.match(c.terms.body, /\n\n# Earning points\n\nScan the QR code/);
    assert.deepEqual(c.support, {
      phone: '1800-XXX-XXXX', hours: 'Mon–Sat, 9 AM – 7 PM', email: null, whatsapp: null, isSample: true,
    });
    // The app sees the same support details in get_content.
    const s = await db.ok({}, 'get_content', { key: 'support' });
    assert.deepEqual(s.support, { phone: '1800-XXX-XXXX', hours: 'Mon–Sat, 9 AM – 7 PM', email: null, whatsapp: null });
  });

  test('the migration adds support details to a block that had none, and makes one when missing', async () => {
    const fresh = await TestDb.create('20261221000027');
    try {
      await fresh.exec(`insert into app.content (kind, id, sort_order, data) values
        ('block', 'support', 5, '{"key":"support","title":"Help & Support","isSample":true,"sections":[]}')`);
      await fresh.migrate((name) => name >= '20261221000027');
      const d = (await fresh.one(`select data from app.content where kind = 'block' and id = 'support'`)).data;
      assert.equal(d.support.phone, '1800-XXX-XXXX');
      assert.deepEqual(d.sections, []);
    } finally {
      await fresh.close();
    }
    const empty = await TestDb.create();
    try {
      const s = await empty.ok({}, 'get_content', { key: 'support' });
      assert.equal(s.support.hours, 'Mon–Sat, 9 AM – 7 PM');
      assert.equal(s.isSample, true);
    } finally {
      await empty.close();
    }
  });

  test('admin_set_content: validation', async () => {
    const cases: [Record<string, unknown>, string, string][] = [
      [{ key: 'about', body: 'x' }, 'key', 'Choose Terms & Conditions or Privacy Policy.'],
      [{ body: 'x' }, 'key', 'Choose Terms & Conditions or Privacy Policy.'],
      [{ key: 'terms' }, 'body', 'Enter the text.'],
      [{ key: 'terms', body: 42 }, 'body', 'Enter the text.'],
      [{ key: 'terms', body: ' \n\n  ' }, 'body', 'Enter the text.'],
      [{ key: 'privacy', body: 'x'.repeat(50001) }, 'body', 'Use at most 50,000 characters.'],
    ];
    for (const [args, field, message] of cases) {
      const r = await db.api(admin, 'admin_set_content', args);
      assert.equal(r.error?.code, 'VALIDATION', JSON.stringify(args).slice(0, 60));
      assert.equal(r.error?.meta.field, field);
      assert.equal(r.error?.message, message);
    }
    assert.equal((await db.ok(admin, 'admin_get_content')).terms.isSample, true);
    // 50,000 characters after trimming is fine, even in Hindi (about 150 KB, over public.api's usual
    // 16 KB cap, which this operation raises for admins only).
    const long = await db.ok(admin, 'admin_set_content', { key: 'privacy', body: `\n ${'य'.repeat(50000)} \n` });
    assert.equal(long.body.length, 50000);
    const rows = await db.sql(`select op, max_args_bytes from app.api_ops where max_args_bytes is not null order by op`);
    assert.deepEqual(rows, [{ op: 'admin_save_faqs', max_args_bytes: 524288 }, { op: 'admin_set_content', max_args_bytes: 262144 }]);
    const big = { key: 'privacy', body: 'y'.repeat(20000) };
    assert.deepEqual((await db.api({ uid: el }, 'admin_set_content', big)).error, { code: 'VALIDATION', message: 'Bad request.' });
    assert.equal((await db.api({ uid: el }, 'admin_set_content', { key: 'privacy', body: 'y' })).error?.code, 'UNAUTHENTICATED');
    assert.equal((await db.api(admin, 'admin_set_content', { key: 'privacy', body: 'y'.repeat(300000) })).error?.message, 'Bad request.');
  });

  test('admin_set_content saves the text, dates it, and the app gets it with sections for older apps', async () => {
    await db.sql(`delete from app.admin_audit`);
    const body = 'Intro line.\r\n\r\n# Who can join\r\nElectricians.\r\n- one\r\n- two\r\n\r\n#  Changes \r\nWe may update these.\r\n\r\n\r\n';
    const saved = await db.ok(admin, 'admin_set_content', { key: 'TERMS', body });
    check(saved, LegalText);
    const want = 'Intro line.\n\n# Who can join\nElectricians.\n- one\n- two\n\n#  Changes \nWe may update these.';
    assert.deepEqual(saved, { body: want, lastUpdated: '22 Dec 2026', updatedAt: '2026-12-21T20:00:00.000Z', isSample: false });

    const t = await db.ok({}, 'get_content', { key: 'terms' });
    assert.equal(t.body, want);
    assert.equal(t.title, 'Terms & Conditions');
    assert.equal(t.lastUpdated, '22 Dec 2026');
    assert.equal(t.isSample, false);
    assert.deepEqual(t.sections, [
      { body: 'Intro line.' },
      { heading: 'Who can join', body: 'Electricians.\n- one\n- two' },
      { heading: 'Changes', body: 'We may update these.' },
    ]);
    assert.deepEqual((await db.ok(admin, 'admin_get_content')).terms, saved);
    // Privacy is untouched.
    assert.equal((await db.ok({}, 'get_content', { key: 'privacy' })).body, 'य'.repeat(50000));

    const log = await db.sql(`select op, args ->> 'key' as key, outcome from app.admin_audit order by id`);
    assert.deepEqual(log, [{ op: 'admin_set_content', key: 'TERMS', outcome: 'ok' }]);
  });

  test('admin_set_support: validation', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ phone: '12345' }, 'phone'],
      [{ phone: '1'.repeat(21) }, 'phone'],
      [{ phone: '1800-XXX-XXXX' }, 'phone'],
      [{ phone: 9830012345 }, 'phone'],
      [{ whatsapp: '98300 12345 ext' }, 'whatsapp'],
      [{ email: 'help@pantan' }, 'email'],
      [{ email: 'help pantan@x.in' }, 'email'],
      [{ email: `${'a'.repeat(250)}@x.in` }, 'email'],
      [{ hours: 'x'.repeat(61) }, 'hours'],
    ];
    for (const [args, field] of cases) {
      const r = await db.api(admin, 'admin_set_support', args);
      assert.equal(r.error?.code, 'VALIDATION', JSON.stringify(args).slice(0, 60));
      assert.equal(r.error?.meta.field, field, JSON.stringify(args).slice(0, 60));
    }
    assert.equal((await db.ok(admin, 'admin_get_content')).support.isSample, true);
  });

  test('admin_set_support replaces the details; empty fields are cleared and the app hides them', async () => {
    const saved = await db.ok(admin, 'admin_set_support', {
      phone: ' +91 98300-12345 ', hours: 'Mon–Sat, 10 AM – 6 PM', email: 'help@pantan.in', whatsapp: '98300 12345',
    });
    check(saved, Support);
    assert.deepEqual(saved, {
      phone: '+91 98300-12345', hours: 'Mon–Sat, 10 AM – 6 PM', email: 'help@pantan.in', whatsapp: '98300 12345', isSample: false,
    });
    const s = await db.ok({ uid: el }, 'get_content', { key: 'support' });
    assert.equal(s.isSample, false);
    assert.deepEqual(s.sections.map((x: any) => x.url ?? null), [
      'tel:+919830012345', null, 'mailto:help@pantan.in', 'https://wa.me/919830012345',
    ]);

    const cleared = await db.ok(admin, 'admin_set_support', { phone: '033 4000 1234', hours: '  ', email: null });
    assert.deepEqual(cleared, { phone: '033 4000 1234', hours: null, email: null, whatsapp: null, isSample: false });
    const s2 = await db.ok({}, 'get_content', { key: 'support' });
    assert.deepEqual(s2.support, { phone: '033 4000 1234', hours: null, email: null, whatsapp: null });
    assert.deepEqual(s2.sections.map((x: any) => x.heading), ['Call Support']);
  });

  test('admin_list_faqs and admin_save_faqs: replace the list in order; validation', async () => {
    const start = await db.ok(admin, 'admin_list_faqs');
    check(start, [Faq]);
    assert.equal(start.length, 9);
    assert.deepEqual(start[0], { id: 'faq-1', question: 'How do I earn points?', answer: start[0].answer });

    const item = (q: unknown, a: unknown) => ({ question: q, answer: a });
    const cases: [unknown, string][] = [
      [undefined, 'items'],
      ['nope', 'items'],
      [Array.from({ length: 51 }, (_, i) => item(`Q${i}`, 'A')), 'items'],
      [[item('Q', 'A'), 'x'], 'items.1.question'],
      [[item(' ', 'A')], 'items.0.question'],
      [[item(5, 'A')], 'items.0.question'],
      [[item('Q'.repeat(201), 'A')], 'items.0.question'],
      [[item('Q', '')], 'items.0.answer'],
      [[item('Q', null)], 'items.0.answer'],
      [[item('Q', 'A'), item('Q2', 'a'.repeat(2001))], 'items.1.answer'],
    ];
    for (const [items, field] of cases) {
      const r = await db.api(admin, 'admin_save_faqs', items === undefined ? {} : { items });
      assert.equal(r.error?.code, 'VALIDATION', field);
      assert.equal(r.error?.meta.field, field);
    }
    assert.equal((await db.ok({}, 'get_faqs')).length, 9);

    const saved = await db.ok(admin, 'admin_save_faqs', {
      items: [item('  Where is my\ncash?  ', ' Ask the dealer.\r\n\r\nThen call us. '), item('How do I earn?', 'Scan.')],
    });
    assert.deepEqual(saved, [
      { id: 'faq-1', question: 'Where is my cash?', answer: 'Ask the dealer.\n\nThen call us.' },
      { id: 'faq-2', question: 'How do I earn?', answer: 'Scan.' },
    ]);
    assert.deepEqual(await db.ok({ uid: el }, 'get_faqs'), [
      { id: 'faq-1', q: 'Where is my cash?', a: 'Ask the dealer.\n\nThen call us.' },
      { id: 'faq-2', q: 'How do I earn?', a: 'Scan.' },
    ]);
    // Reordered.
    const swapped = await db.ok(admin, 'admin_save_faqs', { items: [saved[1], saved[0]].map((f: any) => item(f.question, f.answer)) });
    assert.deepEqual(swapped.map((f: any) => [f.id, f.question]), [['faq-1', 'How do I earn?'], ['faq-2', 'Where is my cash?']]);
    // Fifty is the most.
    const fifty = await db.ok(admin, 'admin_save_faqs', { items: Array.from({ length: 50 }, (_, i) => item(`Q${i}`, `A${i}`)) });
    assert.equal(fifty.length, 50);
    // None at all is allowed: the Help screen shows no questions.
    assert.deepEqual(await db.ok(admin, 'admin_save_faqs', { items: [] }), []);
    assert.deepEqual(await db.ok({}, 'get_faqs'), []);
    await db.ok(admin, 'admin_save_faqs', { items: [item('Kept?', 'Yes.')] });
  });

  test('re-running the seed keeps the admin’s Terms, Privacy, support details and FAQs', async () => {
    const before = await db.ok(admin, 'admin_get_content');
    const faqs = await db.ok(admin, 'admin_list_faqs');
    assert.equal(before.terms.isSample, false);
    await db.exec(SEED);
    assert.deepEqual(await db.ok(admin, 'admin_get_content'), before);
    assert.deepEqual(await db.ok(admin, 'admin_list_faqs'), faqs);
    // About is still refreshed from the app's seed content.
    assert.equal((await db.ok({}, 'get_content', { key: 'about' })).isSample, true);
  });
});
