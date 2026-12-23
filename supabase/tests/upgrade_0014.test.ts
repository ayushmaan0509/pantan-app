/**
 * Applying ADR-0014 (migrations 20261217*) to the live database, which already has migrations
 * 01–17, the seed and real rows. Redemptions in progress follow ADR-0014 §1's rules for old rows:
 * HELD moves to the 15-minute answer timer from deploy time; CANCELLED_RETURNING and DISPUTED keep
 * their old paths. Existing accounts keep their status, and voided batches read as switched off.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';

const SEED = readFileSync(new URL('../seed.sql', import.meta.url), 'utf8');
const UPGRADE = '20261217';

describe('upgrading a live database to ADR-0014', () => {
  const BEFORE = '2026-12-16T06:00:00.000Z';
  const DEPLOY = '2026-12-17T06:00:00.000Z';
  let db: TestDb;
  let admin: Caller;
  let el: string;
  let el2: string;
  let el3: string;
  let el4: string;
  let pendingEl: string;
  let dealer: string;
  let dist: string;
  let held: string;
  let returning: string;
  let disputed: string;
  let returned: string;
  let claim: string;
  let voided: { batchId: string; codes: string[] };

  before(async () => {
    // As live is before ADR-0014: migrations 01–17 and the seed.
    db = await TestDb.create(UPGRADE);
    await db.exec(SEED);
    await db.setClock(BEFORE);
    admin = { uid: await db.authUser('ops@pantan.example', { admin: true }), admin: true, email: 'ops@pantan.example' };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', business: 'PQR Distributors' });
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', business: 'ABC Electricals', linkedTo: dist });
    el = await db.user('ELECTRICIAN', { publicId: 'PAN-10245', username: 'nabil', name: 'Nabil Ahmed' });
    el2 = await db.user('ELECTRICIAN', { publicId: 'PAN-10246', username: 'ravi', name: 'Ravi' });
    el3 = await db.user('ELECTRICIAN', { publicId: 'PAN-10247', username: 'sunil', name: 'Sunil' });
    el4 = await db.user('ELECTRICIAN', { publicId: 'PAN-10248', username: 'tapan', name: 'Tapan' });
    pendingEl = await db.user('ELECTRICIAN', { publicId: 'PAN-10249', username: 'waiting', status: 'PENDING_APPROVAL' });
    for (const u of [el, el2, el3, el4]) await db.grant(u, 1000);

    // Real activity through the old operations.
    await db.ok(admin, 'admin_set_group_points', { categoryId: 'switches', points: 25 });
    voided = await db.ok(admin, 'admin_generate_qr_batch', { productId: 'P-101', count: 2 });
    await db.ok(admin, 'admin_void_qr_batch', { batchId: voided.batchId });
    returned = (await db.ok({ uid: el4 }, 'create_redemption', { partnerId: 'DL-2231', points: 100 })).id;
    await db.ok({ uid: el4 }, 'cancel_redemption', { id: returned });
    await db.setClock('2026-12-16T07:00:00Z');
    returning = (await db.ok({ uid: el2 }, 'create_redemption', { partnerId: 'DL-2231', points: 200 })).id;
    await db.ok({ uid: el2 }, 'cancel_redemption', { id: returning });
    disputed = (await db.ok({ uid: el3 }, 'create_redemption', { partnerId: 'DL-2231', points: 300 })).id;
    await db.ok({ uid: el3 }, 'cancel_redemption', { id: disputed });
    await db.ok({ uid: dealer }, 'report_cash_given', { id: disputed });
    await db.setClock('2026-12-17T05:30:00Z');
    held = (await db.ok({ uid: el }, 'create_redemption', { partnerId: 'DL-2231', points: 400 })).id;
    await db.grant(dist, 500);
    claim = (await db.ok({ uid: dist }, 'create_claim', {
      points: 200, invoice: { name: 'inv.pdf', mimeType: 'application/pdf', path: `invoices/${dist}/inv.pdf` },
    })).id;

    // The upgrade itself.
    await db.setClock(DEPLOY);
    await db.migrate((name) => name >= UPGRADE);
  });
  after(() => db.close());

  test('a held redemption now waits 15 minutes from deploy for the dealer’s answer', async () => {
    const r = await db.ok({ uid: el }, 'get_redemption', { id: held });
    assert.deepEqual([r.state, r.answerBy, r.autoCompleteAt], ['HELD', '2026-12-17T06:15:00.000Z', undefined]);
    // The dealer can still give the cash, and the electrician confirms.
    await db.ok({ uid: dealer }, 'answer_redemption', { id: held, answer: 'GIVE_CASH' });
    assert.equal((await db.ok({ uid: el }, 'confirm_cash_received', { id: held })).state, 'COMPLETED');
    assert.equal((await db.wallet(dealer)).available, 400);
  });

  test('cancelled and disputed ones keep their old paths', async () => {
    const r = await db.ok({ uid: el2 }, 'get_redemption', { id: returning });
    assert.deepEqual([r.state, r.returnAt], ['CANCELLED_RETURNING', '2026-12-17T07:00:00.000Z']);
    const d = await db.ok({ uid: el3 }, 'get_redemption', { id: disputed });
    assert.deepEqual([d.state, d.disputedBy], ['DISPUTED', 'RECEIVER']);
    // Cancelled exactly 24 hours before deploy: its points come back on time.
    const old = await db.ok({ uid: el4 }, 'get_redemption', { id: returned });
    assert.deepEqual([old.state, old.returnReason], ['RETURNED', 'CANCELLED']);
    await db.setClock('2026-12-17T07:30:00Z');
    const back = await db.ok({ uid: el2 }, 'get_redemption', { id: returning });
    assert.deepEqual([back.state, back.returnReason, back.returnedAt], ['RETURNED', 'CANCELLED', '2026-12-17T07:00:00.000Z']);
    assert.deepEqual(await db.wallet(el2), { available: 1000, on_hold: 0, frozen: 0, in_claims: 0, lifetime_earned: 1000 });
    assert.equal((await db.ok(admin, 'admin_resolve_dispute', { id: disputed, to: 'RECEIVER' })).state, 'RESOLVED_RECEIVER');
    // The old row's ledger copy is unchanged by the upgrade.
    const row = (await db.ok({ uid: el2 }, 'get_ledger', { filter: 'ALL' })).items[0];
    assert.deepEqual([row.title, row.subtitle], ['Redemption Cancelled', 'ABC Electricals · Cancelled by you · points returned']);
  });

  test('accounts keep their status; the new flag is on; a voided batch reads as off and can be switched on', async () => {
    assert.equal((await db.ok({ uid: dealer }, 'get_session')).status, 'ACTIVE');
    assert.equal((await db.ok({ uid: pendingEl }, 'get_session')).status, 'PENDING_APPROVAL');
    const flags = (await db.ok({}, 'get_app_config')).flags;
    assert.deepEqual([flags.dealer_distributor_approval, flags.electrician_dealer_approval], [true, false]);
    const b = await db.ok(admin, 'admin_get_qr_batch', { batchId: voided.batchId });
    assert.deepEqual([b.active, b.voided], [false, true]);
    await db.ok(admin, 'admin_set_qr_batch_active', { batchId: voided.batchId, active: true });
    assert.equal((await db.ok({ uid: el }, 'claim_product_points', { qrId: voided.codes[0] })).credited, 25);
  });

  test('the waiting claim is paid with notes; nothing is out of balance', async () => {
    const paid = await db.ok(admin, 'admin_pay_claim', { id: claim, notes: 'Paid by NEFT.' });
    assert.deepEqual([paid.status, paid.notes], ['PAID', 'Paid by NEFT.']);
    const d = await db.ok(admin, 'admin_dashboard');
    assert.equal(d.dealerRequestsPending, 0);
    assert.deepEqual(await db.ledgerMismatches(), []);
    const idx = await db.sql(`select indexname from pg_indexes where schemaname = 'app' and indexname in ('redemptions_one_held', 'redemptions_one_open')`);
    assert.deepEqual(idx.map((x) => x.indexname), ['redemptions_one_open']);
  });
});
