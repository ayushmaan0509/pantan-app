/**
 * The basic admin panel's backend (ADR-0011): the read operations, the activity log, admins
 * reading invoices, and the changes to the admin actions. Every result is checked key by key
 * against the panel's contract, apps/admin-panel/src/api/types.ts.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import { type Caller, TestDb } from './harness.ts';

// ------------------------------------------------------------------ the contract, as data

/**
 * A type from types.ts. A string is a scalar: 'string', 'int', 'boolean', 'iso' (a UTC ISO-8601
 * date), 'record' (any object), or a union of literals such as 'E2D|D2S'. A trailing '|null'
 * means the field is always present but may be null. A key ending in '?' is optional: left out
 * when empty, never null.
 */
type Shape = string | Shape[] | { [key: string]: Shape };

function check(value: unknown, shape: Shape, path = '$'): void {
  if (Array.isArray(shape)) {
    assert.ok(Array.isArray(value), `${path} should be an array`);
    value.forEach((v, i) => check(v, shape[0], `${path}[${i}]`));
    return;
  }
  if (typeof shape === 'object') {
    assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), `${path} should be an object`);
    const obj = value as Record<string, unknown>;
    const fields = new Map(Object.entries(shape).map(([k, s]) => [k.replace(/\?$/, ''), { optional: k.endsWith('?'), s }]));
    for (const k of Object.keys(obj)) assert.ok(fields.has(k), `${path}.${k} isn't in the contract`);
    for (const [k, { optional, s }] of fields) {
      if (!(k in obj)) {
        assert.ok(optional, `${path}.${k} is missing`);
        continue;
      }
      check(obj[k], s, `${path}.${k}`);
    }
    return;
  }
  const nullable = shape.endsWith('|null');
  const base = nullable ? shape.slice(0, -'|null'.length) : shape;
  if (value === null) {
    assert.ok(nullable, `${path} is null`);
    return;
  }
  switch (base) {
    case 'string':
      assert.equal(typeof value, 'string', `${path} should be a string`);
      break;
    case 'int':
      assert.ok(Number.isInteger(value), `${path} should be a whole number`);
      break;
    case 'boolean':
      assert.equal(typeof value, 'boolean', `${path} should be a boolean`);
      break;
    case 'iso':
      assert.equal(typeof value, 'string', `${path} should be a date string`);
      assert.match(value as string, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, `${path} should be an ISO date`);
      break;
    case 'record':
      assert.ok(typeof value === 'object' && !Array.isArray(value), `${path} should be an object`);
      break;
    default:
      assert.ok(base.split('|').includes(value as string), `${path} = ${JSON.stringify(value)}, not one of ${base}`);
  }
}

const ROLE = 'ELECTRICIAN|DEALER|DISTRIBUTOR';
const USER_STATUS = 'ACTIVE|PENDING_APPROVAL|BLOCKED|TERMINATED'; // TERMINATED: ADR-0014
const CLAIM_STATUS = 'SUBMITTED|UNDER_REVIEW|APPROVED|PAID|REJECTED';
const STATE = 'HELD|CASH_GIVEN|COMPLETED|CANCELLED_RETURNING|RETURNED|DISPUTED|RESOLVED_RECEIVER|RESOLVED_REDEEMER';

const Party = { uid: 'string', role: ROLE, publicId: 'string', name: 'string', 'businessName?': 'string', mobile: 'string', city: 'string' };
const Wallet = { available: 'int', onHold: 'int', frozen: 'int', inClaims: 'int', lifetimeEarned: 'int' };
const pageOf = (item: Shape): Shape => ({ items: [item], nextCursor: 'string|null' });

const Dashboard: Shape = {
  generatedAt: 'iso',
  pointValueInr: 'int',
  users: [{ role: ROLE, status: USER_STATUS, count: 'int' }],
  applicationsPending: 'int',
  electricianRequestsPending: 'int',
  dealerRequestsPending: 'int', // ADR-0014
  claims: [{ status: CLAIM_STATUS, count: 'int', points: 'int' }],
  disputesOpen: 'int',
  redemptionsHeld: { count: 'int', points: 'int' },
  points: { creditedToday: 'int', creditedTotal: 'int', available: 'int', onHold: 'int', inClaims: 'int' },
  codesUsedToday: 'int',
};
const ApplicationRow: Shape = {
  applicationId: 'string',
  status: 'PENDING|APPROVED|REJECTED',
  submittedAt: 'iso',
  'reviewedAt?': 'iso',
  'reviewedBy?': 'string',
  'distributorId?': 'string',
  'rejectReason?': 'string',
  applicant: {
    uid: 'string', name: 'string', 'businessName?': 'string', username: 'string', 'email?': 'string', mobile: 'string',
    'address?': 'string', city: 'string', state: 'string', pincode: 'string', 'gstin?': 'string', 'serviceAreas?': ['string'],
  },
};
const ClaimRow: Shape = {
  id: 'string', status: CLAIM_STATUS, points: 'int', amountInr: 'int', createdAt: 'iso',
  'reviewedAt?': 'iso', 'paidAt?': 'iso', 'paymentRef?': 'string', 'notes?': 'string', 'rejectReason?': 'string',
  'invoice?': { name: 'string', mime: 'string', path: 'string' },
  distributor: { ...Party, 'gstin?': 'string', 'bankLast4?': 'string' },
};
const DisputeRow: Shape = {
  id: 'string', kind: 'E2D|D2S', state: STATE, points: 'int', amountInr: 'int', createdAt: 'iso',
  'cancelledAt?': 'iso', 'reportedAt?': 'iso', 'resolvedAt?': 'iso', 'resolution?': 'RECEIVER|REDEEMER',
  'cashGivenAt?': 'iso', 'disputedBy?': 'RECEIVER|REDEEMER', // ADR-0014
  messageCount: 'int', 'lastMessageAt?': 'iso', 'lastMessageBy?': 'REDEEMER|RECEIVER|ADMIN', // ADR-0023
  redeemer: { ...Party, reportedCancels: 'int' },
  receiver: Party,
};
const UserRow = {
  ...Party, status: USER_STATUS, username: 'string', 'email?': 'string', state: 'string', createdAt: 'iso', wallet: Wallet,
  // ADR-0014
  'pausedFrom?': 'ACTIVE|PENDING_APPROVAL', 'statusChangedAt?': 'iso', 'dealerCount?': 'int',
};
const UserDetail: Shape = {
  user: {
    ...UserRow, 'address?': 'string', 'locality?': 'string', pincode: 'string', 'gstin?': 'string',
    'serviceAreas?': ['string'], 'linkedDistributor?': Party, 'applicationId?': 'string', mobileVerified: 'boolean',
  },
  ledger: [{ id: 'string', type: 'string', points: 'int', title: 'string', subtitle: 'string', status: 'string', struck: 'boolean', createdAt: 'iso' }],
  redemptions: [{ id: 'string', kind: 'E2D|D2S', state: STATE, points: 'int', createdAt: 'iso', asRedeemer: 'boolean', counterparty: Party }],
  claims: [{ id: 'string', status: CLAIM_STATUS, points: 'int', createdAt: 'iso', 'paidAt?': 'iso', 'paymentRef?': 'string', 'notes?': 'string' }],
  scans: 'int',
  // ADR-0014
  openItems: { redemptionsAsRedeemer: 'int', redemptionsAsReceiver: 'int', claims: 'int', disputes: 'int', requests: 'int' },
  statusHistory: [{ at: 'iso', action: 'PAUSE|RESUME|TERMINATE', fromStatus: USER_STATUS, toStatus: USER_STATUS, 'reason?': 'string', by: 'string' }],
  'dealers?': [{ uid: 'string', publicId: 'string', name: 'string', 'businessName?': 'string', mobile: 'string', city: 'string', status: USER_STATUS, available: 'int' }],
};
const ProductList: Shape = {
  groups: [{
    id: 'string', name: 'string', kind: 'string', sortOrder: 'int', defaultPoints: 'int|null',
    productCount: 'int', earningCount: 'int', updatedAt: 'iso',
    // ADR-0012/0013
    dealerDefaultPoints: 'int|null', visible: 'boolean', keywords: ['string'],
  }],
  products: [{
    id: 'string', groupId: 'string', 'series?': 'string', name: 'string', fullName: 'string', points: 'int|null',
    effectivePoints: 'int|null', mrp: 'int|null', earnsPoints: 'boolean', active: 'boolean', codesIssued: 'int', codesUsed: 'int',
    // ADR-0012/0013
    qrNo: 'int', description: 'string', specs: [{ label: 'string', value: 'string' }],
    dealerPoints: 'int|null', effectiveDealerPoints: 'int|null', boxCodesIssued: 'int', boxCodesUsed: 'int',
    // ADR-0026
    unitsPerCarton: 'int', imagePath: 'string|null', imageUrl: 'string|null',
  }],
};
const BatchRow: Shape = {
  batchId: 'string', productId: 'string', productName: 'string', 'series?': 'string', firstSerial: 'int', count: 'int',
  createdAt: 'iso', 'createdBy?': 'string', voided: 'boolean', 'voidedAt?': 'iso', used: 'int',
  boxUsed: 'int', // ADR-0013
  active: 'boolean', // ADR-0014
  prefix: 'string', unitsPerCarton: 'int', cartonCount: 'int', // ADR-0026
};
const BatchDetail: Shape = {
  batchId: 'string', productId: 'string', firstSerial: 'int', count: 'int', voided: 'boolean', codes: ['string'],
  boxCodes: ['string'], // ADR-0013
  prefix: 'string', unitsPerCarton: 'int', cartonCount: 'int', // ADR-0026
  // ADR-0014
  active: 'boolean', productName: 'string', 'series?': 'string',
  label: {
    productCode: 'string',
    product: { kind: 'PRODUCT', audience: 'ELECTRICIAN', audienceLabel: 'Electrician', points: 'int|null', caption: 'string' },
    box: { kind: 'BOX', audience: 'DEALER', audienceLabel: 'Dealer', points: 'int|null', caption: 'string' },
  },
};
const AuditRow: Shape = { id: 'int', at: 'iso', adminEmail: 'string', op: 'string', args: 'record', outcome: 'string' };

const NEW_OPS = [
  'admin_dashboard', 'admin_get_user', 'admin_list_applications', 'admin_list_audit', 'admin_list_claims',
  'admin_list_disputes', 'admin_list_products', 'admin_list_qr_batches', 'admin_list_users',
];
const AUDITED = [
  'admin_approve_claim', 'admin_approve_distributor', 'admin_generate_qr_batch', 'admin_get_qr_batch', 'admin_pay_claim',
  'admin_reject_claim', 'admin_reject_distributor', 'admin_resolve_dispute', 'admin_review_claim',
  'admin_set_group_points', 'admin_update_product', 'admin_void_qr_batch',
  // ADR-0012 and ADR-0013's admin actions.
  'admin_approve_electrician', 'admin_clear_group_pdf', 'admin_create_group', 'admin_create_product',
  'admin_delete_banner', 'admin_delete_brochure', 'admin_delete_group', 'admin_reject_electrician',
  'admin_reorder_banners', 'admin_reorder_groups', 'admin_save_banner', 'admin_save_brochure', 'admin_set_flag',
  'admin_set_group_pdf', 'admin_update_group',
  // ADR-0014's.
  'admin_set_user_status', 'admin_approve_dealer', 'admin_reject_dealer', 'admin_set_qr_batch_active',
  // ADR-0015's milestone operations were removed by ADR-0022, whose changes are logged instead.
  'admin_save_gift', 'admin_reorder_gifts', 'admin_delete_gift', 'admin_deliver_gift_request', 'admin_reject_gift_request',
  // ADR-0019's.
  'admin_set_content', 'admin_set_support', 'admin_save_faqs',
  // ADR-0023's.
  'admin_post_dispute_message',
  // ADR-0026's.
  'admin_set_qr_prefix',
];

// ------------------------------------------------------------------ the tests

describe('admin panel (ADR-0011)', () => {
  const NOW = '2026-11-20T06:00:00.000Z'; // 11:30 in India
  const T7 = '2026-11-20T07:00:00.000Z';
  const EMAIL = 'ops@pantan.example';
  let db: TestDb;
  let admin: Caller;
  let dist: string;
  let dealer: string;
  let el: string;
  let el2: string;
  let priya: string;
  let applicationId: string;
  let claimId: string;
  let disputeId: string;
  let testBatchCodes: string[];
  let k = 0;
  const invoice = (uid: string) => ({ name: 'inv.pdf', mimeType: 'application/pdf', path: `invoices/${uid}/inv.pdf` });
  const auditCount = async () => (await db.one<{ n: number }>(`select count(*)::int as n from app.admin_audit`)).n;

  /** A distributor sign-up through the app, waiting for approval. */
  const apply = async (name: string) => {
    const n = ++k;
    const uid = await db.authUser(`applicant${n}@example.com`);
    const r = await db.ok({ uid }, 'register_distributor', {
      name, mobile: `90000005${String(n).padStart(2, '0')}`, username: `applicant${n}`, city: 'Howrah',
      state: 'West Bengal', pincode: '711101', companyName: `${name} Traders`, gstin: '19AAFCD0417K1Z3',
      address: 'GT Road', serviceAreas: ['Howrah'],
    });
    return r.applicationId as string;
  };

  before(async () => {
    db = await TestDb.create();
    await db.catalogue();
    await db.setClock('2026-11-19T12:00:00Z');
    admin = { uid: await db.authUser(EMAIL, { admin: true }), admin: true, email: EMAIL };
    dist = await db.user('DISTRIBUTOR', { publicId: 'DS-0417', username: 'pqr', name: 'Sanjay Bose', business: 'PQR Distributors', mobile: '9831044556' });
    await db.sql(
      `update app.profiles set gstin = '19AAFCP0417K1Z3', bank_last4 = '4321', state = 'West Bengal', pincode = '700001',
              address = 'Strand Road', service_areas = '{Kolkata,Howrah}' where uid = $1`,
      [dist],
    );
    dealer = await db.user('DEALER', { publicId: 'DL-2231', username: 'abc', name: 'Amit Shaw', business: 'ABC Electricals', linkedTo: dist, mobile: '9830011223' });
    el = await db.user('ELECTRICIAN', { publicId: 'EL-10245', username: 'nabil', name: 'Nabil Ahmed', mobile: '9876543210' });
    el2 = await db.user('ELECTRICIAN', { publicId: 'EL-10246', username: 'ravi_k', name: 'Ravi Kumar', mobile: '9876500000' });
    await db.user('ELECTRICIAN', { publicId: 'EL-10247', username: 'ravixk', name: 'Ravi Xavier', mobile: '9876500001', status: 'BLOCKED' });
    await db.grant(el, 1000);
    await db.grant(el2, 800);
    await db.grant(dist, 5000);

    // Three codes for the switch (25 points by its group). Nabil scans one at 23:30 in India the
    // day before, and one at 00:15 today.
    testBatchCodes = await db.codes('P-101', 3);
    await db.setClock('2026-11-19T18:00:00Z');
    await db.ok({ uid: el }, 'claim_product_points', { qrId: testBatchCodes[0] });
    await db.setClock('2026-11-19T18:45:00Z');
    await db.ok({ uid: el }, 'claim_product_points', { qrId: testBatchCodes[1] });

    await db.setClock(NOW);
    // Nabil redeems 500 at ABC, ABC taps Give cash, and Nabil says he didn't get it: a dispute.
    disputeId = (await db.ok({ uid: el }, 'create_redemption', { partnerId: dealer, points: 500 })).id;
    await db.ok({ uid: dealer }, 'answer_redemption', { id: disputeId, answer: 'GIVE_CASH' });
    await db.ok({ uid: el }, 'report_cash_not_received', { id: disputeId });
    // Ravi has 300 on hold at ABC.
    await db.ok({ uid: el2 }, 'create_redemption', { partnerId: dealer, points: 300 });
    // PQR claims 3,000 from Pantan.
    claimId = (await db.ok({ uid: dist }, 'create_claim', { points: 3000, invoice: invoice(dist) })).id;
    // Priya applies to be a distributor.
    priya = await db.authUser('priya@example.com');
    applicationId = (await db.ok({ uid: priya }, 'register_distributor', {
      name: 'Priya Das', mobile: '9000000417', username: 'priya.das', city: 'Howrah', state: 'West Bengal', pincode: '711101',
      companyName: 'Das Traders', gstin: '19AAFCD0417K1Z3', address: 'GT Road', serviceAreas: ['Howrah', 'Hooghly'],
    })).applicationId;
  });
  beforeEach(async () => {
    await db.sql(`delete from app.rate_limits`);
    await db.setClock(NOW);
  });
  after(() => db.close());

  test('only an admin can call admin operations, old or new', async () => {
    const ops = (await db.sql<{ op: string }>(`select op from app.api_ops where access = 'admin' order by op`)).map((r) => r.op);
    for (const op of [...NEW_OPS, ...AUDITED]) assert.ok(ops.includes(op), op);
    const noProfile = await db.authUser('just-verified@example.com');
    const callers: [string, Caller][] = [
      ['anon', { ip: '198.51.100.90' }],
      ['an active electrician', { uid: el }],
      ['a signed-in user with no profile', { uid: noProfile }],
    ];
    for (const op of ops) {
      // There are more admin operations than one IP may call in a minute before sign-in.
      await db.sql(`delete from app.rate_limits`);
      for (const [who, caller] of callers) {
        assert.equal((await db.api(caller, op, {})).error?.code, 'UNAUTHENTICATED', `${op} as ${who}`);
      }
    }
    // Refused calls leave nothing in the activity log.
    assert.equal(await auditCount(), 0);
  });

  test('the new operations: admin only, limited, not logged; the actions are logged', async () => {
    const rows = await db.sql(
      `select op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit from app.api_ops where op = any ($1) order by op`,
      [NEW_OPS],
    );
    assert.deepEqual(rows.map((r) => r.op), NEW_OPS);
    for (const { op, ...limits } of rows) {
      assert.deepEqual(limits, { access: 'admin', roles: null, per_min: 60, per_day: 3000, fail_codes: null, fail_per_hour: null, audit: false }, op);
    }
    assert.deepEqual((await db.sql(`select op from app.api_ops where audit`)).map((r) => r.op).sort(), [...AUDITED].sort());
  });

  test('dashboard: counts and totals, with today counted from midnight in India', async () => {
    const d = await db.ok(admin, 'admin_dashboard');
    check(d, Dashboard);
    assert.equal(d.generatedAt, NOW);
    assert.equal(d.pointValueInr, 1);
    assert.deepEqual(d.users, [
      { role: 'ELECTRICIAN', status: 'ACTIVE', count: 2 },
      { role: 'ELECTRICIAN', status: 'BLOCKED', count: 1 },
      { role: 'DEALER', status: 'ACTIVE', count: 1 },
      { role: 'DISTRIBUTOR', status: 'ACTIVE', count: 1 },
      { role: 'DISTRIBUTOR', status: 'PENDING_APPROVAL', count: 1 },
    ]);
    assert.equal(d.applicationsPending, 1);
    assert.deepEqual(d.claims, [{ status: 'SUBMITTED', count: 1, points: 3000 }]);
    assert.equal(d.disputesOpen, 1);
    assert.deepEqual(d.redemptionsHeld, { count: 1, points: 300 });
    // Only the 00:15 scan is today. Credited in total: electricians' lifetime, Nabil 1,050 + Ravi
    // 800 (PQR's seeded 5,000 is a distributor's, so it isn't counted). Available: Nabil 550 (500
    // frozen in the dispute) + Ravi 500 + PQR 2,000.
    assert.deepEqual(d.points, { creditedToday: 25, creditedTotal: 1850, available: 3050, onHold: 300, inClaims: 3000 });
    assert.equal(d.codesUsedToday, 1);
  });

  test('applications: the pending queue; approve, or reject with a reason', async () => {
    const pending = await db.ok(admin, 'admin_list_applications');
    check(pending, pageOf(ApplicationRow));
    assert.deepEqual(pending, {
      items: [{
        applicationId, status: 'PENDING', submittedAt: NOW,
        applicant: {
          uid: priya, name: 'Priya Das', businessName: 'Das Traders', username: 'priya.das', email: 'priya@example.com',
          mobile: '9000000417', address: 'GT Road', city: 'Howrah', state: 'West Bengal', pincode: '711101',
          gstin: '19AAFCD0417K1Z3', serviceAreas: ['Howrah', 'Hooghly'],
        },
      }],
      nextCursor: null,
    });

    await db.advanceHours(1);
    const rina = await apply('Rina Sen');
    await db.advanceHours(1);
    const tarun = await apply('Tarun Roy');
    await db.advanceHours(1);
    const uday = await apply('Uday Pal');
    assert.equal((await db.api(admin, 'admin_reject_distributor', { applicationId: rina, reason: 'x'.repeat(301) })).error?.meta.field, 'reason');
    const reason = 'GSTIN does not match the company name.';
    await db.ok(admin, 'admin_reject_distributor', { applicationId: rina, reason });
    await db.ok(admin, 'admin_reject_distributor', { applicationId: uday });
    await db.ok(admin, 'admin_approve_distributor', { applicationId: tarun });

    assert.equal((await db.one(`select reject_reason from app.distributor_applications where id = $1`, [rina])).reject_reason, reason);
    const rejected = await db.ok(admin, 'admin_list_applications', { status: 'REJECTED' });
    check(rejected, pageOf(ApplicationRow));
    // Newest first; no reason given means no rejectReason.
    assert.deepEqual(rejected.items.map((a: any) => [a.applicationId, a.rejectReason, a.reviewedBy, a.distributorId]), [
      [uday, undefined, EMAIL, undefined],
      [rina, reason, EMAIL, undefined],
    ]);
    const approved = await db.ok(admin, 'admin_list_applications', { status: 'APPROVED' });
    check(approved, pageOf(ApplicationRow));
    assert.equal(approved.items[0].applicationId, tarun);
    assert.match(approved.items[0].distributorId, /^DS-\d{4}$/);
    assert.equal(approved.items[0].reviewedBy, EMAIL);
    assert.equal(approved.items[0].reviewedAt, '2026-11-20T09:00:00.000Z');
    assert.equal(approved.items[0].rejectReason, undefined);
    assert.deepEqual((await db.ok(admin, 'admin_list_applications')).items.map((a: any) => a.applicationId), [applicationId]);
    assert.equal((await db.api(admin, 'admin_list_applications', { status: 'LOST' })).error?.code, 'VALIDATION');

    // Rejected applicants keep a PENDING_APPROVAL profile, but the dashboard doesn't count them as
    // waiting: only Priya is. PQR and Tarun are active.
    const users = (await db.ok(admin, 'admin_dashboard')).users.filter((u: any) => u.role === 'DISTRIBUTOR');
    assert.deepEqual(users, [
      { role: 'DISTRIBUTOR', status: 'ACTIVE', count: 2 },
      { role: 'DISTRIBUTOR', status: 'PENDING_APPROVAL', count: 1 },
    ]);
    assert.equal((await db.one(`select status from app.profiles where public_id = $1`, [rina])).status, 'PENDING_APPROVAL');
  });

  test('claims: the open queue with the invoice, then review, pay or reject', async () => {
    await db.advanceHours(1);
    const second = (await db.ok({ uid: dist }, 'create_claim', { points: 500, invoice: invoice(dist) })).id;
    const open = await db.ok(admin, 'admin_list_claims');
    check(open, pageOf(ClaimRow));
    assert.deepEqual(open.items.map((c: any) => c.id), [claimId, second]); // oldest first
    assert.deepEqual(open.items[0], {
      id: claimId, status: 'SUBMITTED', points: 3000, amountInr: 3000, createdAt: NOW,
      // The path inside the private invoices bucket, ready for a signed link.
      invoice: { name: 'inv.pdf', mime: 'application/pdf', path: `${dist}/inv.pdf` },
      distributor: {
        uid: dist, role: 'DISTRIBUTOR', publicId: 'DS-0417', name: 'Sanjay Bose', businessName: 'PQR Distributors',
        mobile: '9831044556', city: 'Kolkata', gstin: '19AAFCP0417K1Z3', bankLast4: '4321',
      },
    });
    await db.sql(`update app.settings set value = '2' where key = 'point_value_inr'`);
    assert.equal((await db.ok(admin, 'admin_list_claims')).items[0].amountInr, 6000);
    await db.sql(`update app.settings set value = '1' where key = 'point_value_inr'`);

    await db.ok(admin, 'admin_review_claim', { id: claimId });
    await db.ok(admin, 'admin_pay_claim', { id: claimId, paymentRef: 'UTR0001' });
    await db.ok(admin, 'admin_reject_claim', { id: second, reason: 'Invoice unreadable.' });
    assert.deepEqual((await db.ok(admin, 'admin_list_claims')).items, []);
    const paid = await db.ok(admin, 'admin_list_claims', { status: 'PAID' });
    check(paid, pageOf(ClaimRow));
    assert.deepEqual([paid.items[0].id, paid.items[0].paymentRef, paid.items[0].paidAt, paid.items[0].reviewedAt], [claimId, 'UTR0001', T7, T7]);
    const rejected = await db.ok(admin, 'admin_list_claims', { status: 'REJECTED' });
    assert.deepEqual([rejected.items[0].id, rejected.items[0].rejectReason, rejected.items[0].paidAt], [second, 'Invoice unreadable.', undefined]);

    // A claim without an invoice (optional by default since ADR-0015) has no `invoice`.
    const bare = (await db.ok({ uid: dist }, 'create_claim', { points: 100 })).id;
    const listed = (await db.ok(admin, 'admin_list_claims', { status: 'SUBMITTED' })).items[0];
    check(listed, ClaimRow);
    assert.deepEqual([listed.id, 'invoice' in listed], [bare, false]);
    assert.equal((await db.api(admin, 'admin_list_claims', { status: 'LOST' })).error?.code, 'VALIDATION');
  });

  test('disputes: both parties and the amounts; resolving keeps the note in the log', async () => {
    const open = await db.ok(admin, 'admin_list_disputes');
    check(open, pageOf(DisputeRow));
    assert.deepEqual(open, {
      items: [{
        id: disputeId, kind: 'E2D', state: 'DISPUTED', points: 500, amountInr: 500,
        createdAt: NOW, cashGivenAt: NOW, reportedAt: NOW, disputedBy: 'REDEEMER', messageCount: 0,
        redeemer: { uid: el, role: 'ELECTRICIAN', publicId: 'EL-10245', name: 'Nabil Ahmed', mobile: '9876543210', city: 'Kolkata', reportedCancels: 0 },
        receiver: { uid: dealer, role: 'DEALER', publicId: 'DL-2231', name: 'Amit Shaw', businessName: 'ABC Electricals', mobile: '9830011223', city: 'Kolkata' },
      }],
      nextCursor: null,
    });

    const tooLong = await db.api(admin, 'admin_resolve_dispute', { id: disputeId, to: 'RECEIVER', note: 'x'.repeat(301) });
    assert.equal(tooLong.error?.meta.field, 'note');
    assert.equal((await db.ok(admin, 'admin_list_disputes')).items.length, 1);
    const note = 'ABC showed the cash book entry.';
    await db.ok(admin, 'admin_resolve_dispute', { id: disputeId, to: 'RECEIVER', note });
    assert.deepEqual((await db.ok(admin, 'admin_list_disputes')).items, []);
    const resolved = await db.ok(admin, 'admin_list_disputes', { state: 'RESOLVED' });
    check(resolved, pageOf(DisputeRow));
    assert.deepEqual([resolved.items[0].state, resolved.items[0].resolution, resolved.items[0].resolvedAt], ['RESOLVED_RECEIVER', 'RECEIVER', NOW]);
    // ADR-0023: the decision and the note are in the dispute's messages too.
    assert.deepEqual([resolved.items[0].messageCount, resolved.items[0].lastMessageBy], [1, 'ADMIN']);
    // ABC received the 500 points (its lifetime earnings grew), but nothing new was credited.
    assert.equal((await db.one(`select lifetime_earned::int as n from app.wallets where uid = $1`, [dealer])).n, 500);
    assert.equal((await db.ok(admin, 'admin_dashboard')).points.creditedTotal, 1850);
    const logged = await db.one(`select args, outcome, admin_email from app.admin_audit where op = 'admin_resolve_dispute' order by id desc limit 1`);
    assert.deepEqual(logged, { args: { id: disputeId, to: 'RECEIVER', note }, outcome: 'ok', admin_email: EMAIL });
    assert.equal((await db.api(admin, 'admin_list_disputes', { state: 'OPEN' })).error?.code, 'VALIDATION');
  });

  test('users: newest first, filtered by role and status, searched anywhere in the text', async () => {
    const all = await db.ok(admin, 'admin_list_users');
    check(all, pageOf(UserRow));
    const newestFirst = (await db.sql(`select uid from app.profiles order by created_at desc, uid desc`)).map((r) => r.uid);
    assert.deepEqual(all.items.map((u: any) => u.uid), newestFirst);
    const { createdAt, ...nabil } = all.items.find((u: any) => u.uid === el);
    assert.match(createdAt, /Z$/);
    assert.deepEqual(nabil, {
      uid: el, role: 'ELECTRICIAN', publicId: 'EL-10245', name: 'Nabil Ahmed', mobile: '9876543210', city: 'Kolkata',
      status: 'ACTIVE', username: 'nabil', email: 'nabil@example.com', state: '',
      wallet: { available: 550, onHold: 0, frozen: 0, inClaims: 0, lifetimeEarned: 1050 },
    });

    const list = async (args: object) => (await db.ok(admin, 'admin_list_users', args)).items.map((u: any) => u.username);
    assert.deepEqual(await list({ role: 'DEALER' }), ['abc']);
    assert.deepEqual(await list({ status: 'BLOCKED' }), ['ravixk']);
    assert.ok((await list({ role: 'DISTRIBUTOR', status: 'PENDING_APPROVAL' })).includes('priya.das'));
    assert.deepEqual(await list({ search: 'NABIL' }), ['nabil']); // name, any case
    assert.deepEqual(await list({ search: 'abc elec' }), ['abc']); // business name
    assert.deepEqual(await list({ search: 'dl-22' }), ['abc']); // public ID
    assert.deepEqual(await list({ search: '98765432' }), ['nabil']); // mobile
    assert.deepEqual(await list({ search: 'priya@exa' }), ['priya.das']); // email
    assert.deepEqual(await list({ search: 'ravi_k' }), ['ravi_k']); // _ is itself, not any character
    assert.deepEqual(await list({ search: '%' }), []); // and so is %
    assert.deepEqual(await list({ search: 'ravi', status: 'ACTIVE' }), ['ravi_k']);
    for (const args of [{ search: 'x'.repeat(61) }, { role: 'ADMIN' }, { status: 'GONE' }]) {
      assert.equal((await db.api(admin, 'admin_list_users', args)).error?.code, 'VALIDATION', JSON.stringify(args));
    }
  });

  test('one user: profile, wallet, ledger, redemptions, claims and scans', async () => {
    const e = await db.ok(admin, 'admin_get_user', { uid: el });
    check(e, UserDetail);
    assert.equal(e.user.mobileVerified, false);
    assert.equal(e.user.linkedDistributor, undefined);
    assert.equal(e.scans, 2);
    const ledger = (await db.sql(`select id from app.ledger where uid = $1 order by created_at desc, id desc`, [el])).map((r) => r.id);
    assert.deepEqual(e.ledger.map((l: any) => l.id), ledger);
    assert.deepEqual(e.ledger[0], {
      id: `led_${disputeId}_out`, type: 'REDEEM_DEBIT', points: -500, title: 'Reward Redeemed', subtitle: '₹500 cash · ABC Electricals',
      status: 'done', struck: false, createdAt: NOW,
    });
    assert.deepEqual(e.redemptions.map((r: any) => [r.id, r.state, r.asRedeemer, r.counterparty.uid]), [[disputeId, 'RESOLVED_RECEIVER', true, dealer]]);
    assert.deepEqual(e.claims, []);

    const d = await db.ok(admin, 'admin_get_user', { uid: dealer });
    check(d, UserDetail);
    assert.deepEqual(d.user.linkedDistributor, {
      uid: dist, role: 'DISTRIBUTOR', publicId: 'DS-0417', name: 'Sanjay Bose', businessName: 'PQR Distributors', mobile: '9831044556', city: 'Kolkata',
    });
    assert.deepEqual(d.redemptions.map((r: any) => r.asRedeemer), [false, false]);
    assert.deepEqual(new Set(d.redemptions.map((r: any) => r.counterparty.uid)), new Set([el, el2]));
    assert.equal(d.scans, 0);

    const s = await db.ok(admin, 'admin_get_user', { uid: dist });
    check(s, UserDetail);
    assert.deepEqual([s.user.gstin, s.user.address, s.user.serviceAreas], ['19AAFCP0417K1Z3', 'Strand Road', ['Kolkata', 'Howrah']]);
    assert.equal(s.claims.length, 3);
    const paid = s.claims.find((c: any) => c.id === claimId);
    assert.deepEqual(paid, { id: claimId, status: 'PAID', points: 3000, createdAt: NOW, paidAt: T7, paymentRef: 'UTR0001' });

    const p = await db.ok(admin, 'admin_get_user', { uid: priya });
    check(p, UserDetail);
    assert.deepEqual([p.user.status, p.user.applicationId, p.user.publicId], ['PENDING_APPROVAL', applicationId, applicationId]);

    for (const uid of ['00000000-0000-0000-0000-000000000000', 'not-a-uuid', '', undefined, admin.uid]) {
      assert.equal((await db.api(admin, 'admin_get_user', { uid })).error?.code, 'NOT_FOUND', String(uid));
    }
  });

  test('points and products: every group, one group’s products, and what a scan earns', async () => {
    const groupsOnly = await db.ok(admin, 'admin_list_products');
    check(groupsOnly, ProductList);
    assert.deepEqual(groupsOnly.products, []);
    assert.deepEqual(groupsOnly.groups.map((g: any) => [g.id, g.sortOrder, g.defaultPoints, g.productCount, g.earningCount]), [
      ['switches', 1, 25, 1, 1],
      ['mcbs', 2, null, 1, 1],
      ['plates', 3, null, 1, 0],
    ]);
    const products = async (groupId: string) => {
      const r = await db.ok(admin, 'admin_list_products', { groupId });
      check(r, ProductList);
      return r.products;
    };
    // The group's 25, used twice out of three issued; `| null` fields are there as null.
    assert.deepEqual(await products('switches'), [{
      id: 'P-101', groupId: 'switches', series: 'Regular', name: '6A 1-Way Switch', fullName: 'Pantan Regular Series 1-Module Switch (White)',
      points: null, effectivePoints: 25, mrp: null, earnsPoints: true, active: true, codesIssued: 3, codesUsed: 2,
      qrNo: 1, description: 'A switch.', specs: [], dealerPoints: null, effectiveDealerPoints: null, boxCodesIssued: 3, boxCodesUsed: 0,
      unitsPerCarton: 1, imagePath: null, imageUrl: null,
    }]);
    // Its own 60, with no group default.
    assert.deepEqual((await products('mcbs')).map((p: any) => [p.points, p.effectivePoints]), [[60, 60]]);
    // No points anywhere: doesn't earn.
    assert.deepEqual((await products('plates')).map((p: any) => [p.points, p.effectivePoints]), [[null, null]]);

    await db.ok(admin, 'admin_set_group_points', { categoryId: 'plates', points: 10 });
    assert.equal((await products('plates'))[0].effectivePoints, 10);
    await db.ok(admin, 'admin_update_product', { productId: 'P-101', earnsPoints: false, mrp: 120 });
    assert.deepEqual((await products('switches')).map((p: any) => [p.earnsPoints, p.effectivePoints, p.mrp]), [[false, null, 120]]);
    await db.ok(admin, 'admin_update_product', { productId: 'P-1106', active: false });
    assert.deepEqual((await products('mcbs')).map((p: any) => [p.active, p.effectivePoints]), [[false, null]]);
    assert.deepEqual((await db.ok(admin, 'admin_list_products')).groups.map((g: any) => g.earningCount), [0, 0, 1]);

    await db.ok(admin, 'admin_update_product', { productId: 'P-101', earnsPoints: true, mrp: null });
    await db.ok(admin, 'admin_update_product', { productId: 'P-1106', active: true });
    await db.ok(admin, 'admin_set_group_points', { categoryId: 'plates', points: null });
    assert.deepEqual((await products('nope')), []);
  });

  test('QR batches: made by the signed-in admin, listed with codes used, voided', async () => {
    const made = await db.ok(admin, 'admin_generate_qr_batch', { productId: 'P-101', count: 5 });
    check(made, BatchDetail);
    assert.deepEqual([made.productId, made.firstSerial, made.count, made.codes.length, made.voided], ['P-101', 3, 5, 5, false]);
    await db.ok({ uid: el }, 'claim_product_points', { qrId: made.codes[0] });

    const listed = await db.ok(admin, 'admin_list_qr_batches', { productId: 'p-101' });
    check(listed, pageOf(BatchRow));
    const testBatch = (await db.one(`select id from qr.batches where created_by = 'test' and sku_id = 'P-101'`)).id;
    assert.deepEqual(listed, {
      items: [
        { batchId: made.batchId, productId: 'P-101', productName: '6A 1-Way Switch', series: 'Regular', firstSerial: 3, count: 5, createdAt: NOW, createdBy: EMAIL, voided: false, active: true, used: 1, boxUsed: 0, prefix: 'PAN', unitsPerCarton: 1, cartonCount: 5 },
        { batchId: testBatch, productId: 'P-101', productName: '6A 1-Way Switch', series: 'Regular', firstSerial: 0, count: 3, createdAt: '2026-11-19T12:00:00.000Z', createdBy: 'test', voided: false, active: true, used: 2, boxUsed: 0, prefix: 'PAN', unitsPerCarton: 1, cartonCount: 3 },
      ],
      nextCursor: null,
    });
    assert.equal((await db.one(`select created_by from qr.batches where id = $1`, [made.batchId])).created_by, EMAIL);

    const got = await db.ok(admin, 'admin_get_qr_batch', { batchId: made.batchId });
    check(got, BatchDetail);
    assert.deepEqual(got.codes, made.codes);
    const voided = await db.ok(admin, 'admin_void_qr_batch', { batchId: made.batchId });
    check(voided, BatchDetail);
    assert.deepEqual([voided.voided, voided.codes], [true, made.codes]);
    const voidedRow = (await db.ok(admin, 'admin_list_qr_batches')).items.find((b: any) => b.batchId === made.batchId);
    assert.deepEqual([voidedRow.voided, voidedRow.voidedAt, voidedRow.used], [true, NOW, 1]);
    // Voided codes aren't issued any more; the one already scanned still counts as used.
    const p101 = (await db.ok(admin, 'admin_list_products', { groupId: 'switches' })).products[0];
    assert.deepEqual([p101.codesIssued, p101.codesUsed], [3, 3]);

    const log = await db.sql(`select op, args, outcome, admin_email from app.admin_audit where op like '%qr_batch' order by id`);
    assert.deepEqual(log, [
      { op: 'admin_generate_qr_batch', args: { productId: 'P-101', count: 5 }, outcome: 'ok', admin_email: EMAIL },
      { op: 'admin_get_qr_batch', args: { batchId: made.batchId }, outcome: 'ok', admin_email: EMAIL },
      { op: 'admin_void_qr_batch', args: { batchId: made.batchId }, outcome: 'ok', admin_email: EMAIL },
    ]);
  });

  test('activity log: actions are logged with their outcome, reads are not, and a failed action’s writes are undone', async () => {
    // Later than every action in the earlier tests, so this test's rows are the newest.
    const T12 = '2026-11-20T12:00:00.000Z';
    await db.setClock(T12);
    const start = await auditCount();
    for (const op of ['admin_dashboard', 'admin_list_applications', 'admin_list_claims', 'admin_list_disputes', 'admin_list_users',
      'admin_list_products', 'admin_list_qr_batches', 'admin_list_audit']) {
      await db.ok(admin, op);
    }
    await db.ok(admin, 'admin_get_user', { uid: el });
    assert.equal(await auditCount(), start);

    const unpaid = (await db.ok({ uid: dist }, 'create_claim', { points: 100, invoice: invoice(dist) })).id;
    await db.ok(admin, 'admin_set_group_points', { categoryId: 'plates', points: null });
    assert.equal((await db.api(admin, 'admin_update_product', { productId: 'P-999' })).error?.code, 'NOT_FOUND');
    const longNotes = 'x'.repeat(201);
    assert.equal((await db.api(admin, 'admin_pay_claim', { id: unpaid, notes: longNotes })).error?.code, 'VALIDATION'); // notes ≤ 200
    assert.equal((await db.one(`select status from app.claims where id = $1`, [unpaid])).status, 'SUBMITTED');

    const log = await db.ok(admin, 'admin_list_audit');
    check(log, pageOf(AuditRow));
    assert.equal(await auditCount(), start + 3);
    assert.deepEqual(log.items.slice(0, 3).map(({ id, ...a }: any) => a), [
      { at: T12, adminEmail: EMAIL, op: 'admin_pay_claim', args: { id: unpaid, notes: longNotes }, outcome: 'VALIDATION' },
      { at: T12, adminEmail: EMAIL, op: 'admin_update_product', args: { productId: 'P-999' }, outcome: 'NOT_FOUND' },
      // Nulls inside the arguments are kept.
      { at: T12, adminEmail: EMAIL, op: 'admin_set_group_points', args: { categoryId: 'plates', points: null }, outcome: 'ok' },
    ]);
    assert.deepEqual((await db.one(`select admin_uid from app.admin_audit order by id desc limit 1`)).admin_uid, admin.uid);

    // An action that writes, then fails: its write is rolled back, and its log row stays.
    await db.exec(`
      create function app.op_admin_test_write_then_fail(p_user app.profiles, p_args jsonb) returns jsonb
      language plpgsql set search_path = '' as $$
      begin
        update app.product_groups set default_points = 999 where id = 'plates';
        perform app.fail('INVALID_STATE', 'Changed my mind.');
        return null;
      end $$;
      insert into app.api_ops (op, access, per_min, per_day, audit) values ('admin_test_write_then_fail', 'admin', 60, 3000, true);
    `);
    try {
      assert.equal((await db.api(admin, 'admin_test_write_then_fail', { why: 'rollback' })).error?.code, 'INVALID_STATE');
      assert.equal((await db.one(`select default_points from app.product_groups where id = 'plates'`)).default_points, null);
      assert.deepEqual(await db.one(`select op, args, outcome from app.admin_audit order by id desc limit 1`), {
        op: 'admin_test_write_then_fail', args: { why: 'rollback' }, outcome: 'INVALID_STATE',
      });
    } finally {
      await db.exec(`
        delete from app.api_ops where op = 'admin_test_write_then_fail';
        drop function app.op_admin_test_write_then_fail(app.profiles, jsonb);
      `);
    }

    // The daily job keeps a year.
    await db.sql(`insert into app.admin_audit (at, admin_email, op, args, outcome) values
                    (app.clock() - interval '13 months', 'old@pantan.example', 'admin_pay_claim', '{}', 'ok'),
                    (app.clock() - interval '11 months', 'recent@pantan.example', 'admin_pay_claim', '{}', 'ok')`);
    await db.sql(`select app.job_daily()`);
    const kept = (await db.sql(`select admin_email from app.admin_audit where admin_email like '%@pantan.example' and admin_email <> $1`, [EMAIL])).map((r) => r.admin_email);
    assert.deepEqual(kept, ['recent@pantan.example']);
  });

  test('admins can read claim invoices; everyone else still reads only their own files', async () => {
    await db.sql(`insert into storage.objects (bucket_id, name) values ('invoices', $1), ('avatars', $2)`, [`${dist}/inv.pdf`, `${dist}/me.jpg`]);
    assert.deepEqual(await db.readableObjects(admin), [`invoices/${dist}/inv.pdf`]);
    assert.deepEqual(await db.readableObjects({ uid: dist }), [`avatars/${dist}/me.jpg`, `invoices/${dist}/inv.pdf`]);
    assert.deepEqual(await db.readableObjects({ uid: dealer }), []);
  });

  test('paging: 50 a page, and each page carries on exactly where the last one stopped', async () => {
    // Bulk rows for every list, in threes sharing a timestamp, so the cursor's tie-break matters.
    await db.exec(`
      insert into auth.users (id, email) select md5('bulk' || n)::uuid, 'bulk' || n || '@example.com' from generate_series(1, 60) n;
      insert into app.profiles (uid, role, public_id, name, username, email, mobile, city, created_at)
      select md5('bulk' || n)::uuid, 'ELECTRICIAN', 'EL-3' || lpad(n::text, 4, '0'), 'Bulk Person ' || n, 'bulk' || n,
             'bulk' || n || '@example.com', '8' || lpad(n::text, 9, '0'), 'Howrah',
             timestamptz '2026-01-01T00:00:00Z' + make_interval(mins => n / 3)
      from generate_series(1, 60) n;
      insert into app.wallets (uid) select md5('bulk' || n)::uuid from generate_series(1, 60) n;

      insert into auth.users (id, email) select md5('ap' || n)::uuid, 'ap' || n || '@example.com' from generate_series(1, 55) n;
      insert into app.profiles (uid, role, status, public_id, name, business_name, username, email, mobile, city, application_id, created_at)
      select md5('ap' || n)::uuid, 'DISTRIBUTOR', 'PENDING_APPROVAL', 'AP-B' || lpad(n::text, 4, '0'), 'Applicant ' || n, 'Firm ' || n,
             'ap' || n, 'ap' || n || '@example.com', '7' || lpad(n::text, 9, '0'), 'Siliguri', 'AP-B' || lpad(n::text, 4, '0'),
             timestamptz '2026-02-01T00:00:00Z' + make_interval(mins => n / 3)
      from generate_series(1, 55) n;
      insert into app.wallets (uid) select md5('ap' || n)::uuid from generate_series(1, 55) n;
      insert into app.distributor_applications (id, uid, status, submitted_at)
      select 'AP-B' || lpad(n::text, 4, '0'), md5('ap' || n)::uuid, 'PENDING', timestamptz '2026-02-01T00:00:00Z' + make_interval(mins => n / 3)
      from generate_series(1, 55) n;

      insert into app.admin_audit (at, admin_email, op, args, outcome)
      select timestamptz '2026-04-01T00:00:00Z' + make_interval(mins => n / 3), 'bulk@pantan.example', 'admin_update_product',
             jsonb_build_object('n', n), 'ok'
      from generate_series(1, 55) n;
    `);
    await db.sql(
      `insert into app.claims (id, distributor_uid, points, status, created_at)
       select 'CL-B' || lpad(n::text, 3, '0'), $1, 10, 'SUBMITTED', timestamptz '2026-03-01T00:00:00Z' + make_interval(mins => n / 3)
       from generate_series(1, 52) n`,
      [dist],
    );
    await db.sql(
      `insert into app.redemptions (id, kind, redeemer_uid, receiver_uid, points, state, created_at, auto_complete_at, cancelled_at, reported_at)
       select 'RD-B' || lpad(n::text, 3, '0'), 'E2D', $1, $2, 100, 'DISPUTED', t, t, t, t
       from (select n, timestamptz '2026-03-01T00:00:00Z' + make_interval(mins => n / 3) as t from generate_series(1, 51) n) x`,
      [el2, dealer],
    );
    for (let i = 0; i < 55; i++) await db.codes('P-1106', 1);

    const walk = async (op: string, args: object, item: Shape) => {
      const pages: any[][] = [];
      let cursor: string | null = null;
      do {
        const page: any = await db.ok(admin, op, cursor ? { ...args, cursor } : args);
        check(page, pageOf(item));
        pages.push(page.items);
        cursor = page.nextCursor;
      } while (cursor && pages.length < 5);
      return pages;
    };
    // Each list's expected order, as `k` (an alias named like a column would change what ORDER BY sorts on).
    const lists: [string, object, Shape, (i: any) => string, string][] = [
      ['admin_list_users', { search: 'bulk person' }, UserRow, (i) => i.uid,
        `select uid::text as k from app.profiles where name like 'Bulk Person %' order by created_at desc, uid desc`],
      ['admin_list_applications', {}, ApplicationRow, (i) => i.applicationId,
        `select id as k from app.distributor_applications where status = 'PENDING' order by submitted_at, id`],
      ['admin_list_claims', {}, ClaimRow, (i) => i.id,
        `select id as k from app.claims where status in ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED') order by created_at, id`],
      ['admin_list_claims', { status: 'SUBMITTED' }, ClaimRow, (i) => i.id,
        `select id as k from app.claims where status = 'SUBMITTED' order by created_at desc, id desc`],
      ['admin_list_disputes', {}, DisputeRow, (i) => i.id,
        `select id as k from app.redemptions where state = 'DISPUTED' order by created_at, id`],
      ['admin_list_qr_batches', { productId: 'P-1106' }, BatchRow, (i) => i.batchId,
        `select id as k from qr.batches where sku_id = 'P-1106' order by created_at desc, id desc`],
      ['admin_list_audit', {}, AuditRow, (i) => String(i.id),
        `select id::text as k from app.admin_audit order by at desc, id desc`],
    ];
    for (const [op, args, item, key, sql] of lists) {
      const pages = await walk(op, args, item);
      const expected = (await db.sql(sql)).map((r) => r.k);
      assert.ok(expected.length > 50 && expected.length <= 100, `${op}: ${expected.length} rows`);
      assert.deepEqual(pages.map((p) => p.length), [50, expected.length - 50], op);
      // In order, with nothing repeated and nothing skipped.
      assert.deepEqual(pages.flat().map(key), expected, op);
    }

    for (const cursor of ['nope', '2026-13-45T00:00:00.000000Z|x', '2026-01-01T00:00:00.000000Z']) {
      assert.equal((await db.api(admin, 'admin_list_claims', { cursor })).error?.code, 'VALIDATION', cursor);
    }
    assert.equal((await db.api(admin, 'admin_list_users', { cursor: '2026-01-01T00:00:00.000000Z|CL-B001' })).error?.code, 'VALIDATION');
  });
});
