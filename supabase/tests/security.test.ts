/**
 * ADR-0009 §12: public.api is the only way in, and every request passes a usage limit.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { migrationFiles, TestDb } from './harness.ts';

describe('only public.api is reachable', () => {
  let db: TestDb;
  before(async () => {
    db = await TestDb.create();
  });
  after(() => db.close());

  test('API roles cannot read or write any table', async () => {
    const queries = [
      'select * from app.wallets',
      'select * from app.profiles',
      'select * from app.ledger',
      'select * from app.rate_limits',
      'select * from app.api_ops',
      'select * from qr.keys',
      'select * from qr.used',
      'update app.wallets set available = 1000000',
      `insert into app.settings values ('x', '1', null)`,
    ];
    for (const role of ['anon', 'authenticated'] as const) {
      for (const q of queries) {
        await assert.rejects(db.asRole(role, q), /permission denied/, `${role}: ${q}`);
      }
    }
  });

  test('API roles cannot call internal functions', async () => {
    const calls = [
      `select app.wallet_add('00000000-0000-0000-0000-000000000000', 5)`,
      `select app.op_get_wallet(null, '{}')`,
      `select app.hit('x', 1, '1 minute')`,
      `select app.job_daily()`,
      `select qr.code_for(1, 1)`,
    ];
    for (const role of ['anon', 'authenticated'] as const) {
      for (const q of calls) {
        await assert.rejects(db.asRole(role, q), /permission denied/, `${role}: ${q}`);
      }
    }
  });

  test('public.api is the only function the API roles can execute', async () => {
    const executable = async (role: string) =>
      (await db.sql<{ fn: string }>(`
        select p.oid::regprocedure::text as fn
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'app', 'qr') and has_function_privilege($1, p.oid, 'execute')
        order by 1`, [role])).map((r) => r.fn);
    assert.deepEqual(await executable('anon'), ['api(text,jsonb)']);
    // Plus the two checks Storage's policies call (the upload caps, and admins reading invoices,
    // ADR-0011); the app schema isn't exposed over HTTP.
    assert.deepEqual(await executable('authenticated'), [
      'api(text,jsonb)',
      'app.is_admin()',
      'app.storage_upload_allowed(text)',
    ]);
  });

  test('uploads: only active users, only their own folder, capped per day and in total', async () => {
    const el = await db.user('ELECTRICIAN', { publicId: 'PAN-10077', username: 'uploader' });
    assert.equal(await db.upload(el, 'avatars', `${el}/a.jpg`), true);
    assert.equal(await db.upload(el, 'avatars', `someone-else/a.jpg`), false);
    assert.equal(await db.upload(el, 'avatars', `${el}/nested/a.jpg`), false);
    assert.equal(await db.upload(el, 'invoices', `${el}/inv.pdf`), false);       // distributors only
    assert.equal(await db.upload(el, 'catalogue', `${el}/x.pdf`), false);        // admin only
    assert.equal(await db.upload(el, 'avatars', `${el}/b.jpg`), true);
    assert.equal(await db.upload(el, 'avatars', `${el}/c.jpg`), true);
    assert.equal(await db.upload(el, 'avatars', `${el}/d.jpg`), false);          // 3 a day
    const unregistered = await db.authUser('otp-only@example.com');
    assert.equal(await db.upload(unregistered, 'avatars', `${unregistered}/a.jpg`), false);
  });

  test('every operation has a limit and an implementation', async () => {
    const missing = await db.sql(`
      select o.op from app.api_ops o
      where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                        where n.nspname = 'app' and p.proname = 'op_' || o.op)`);
    assert.deepEqual(missing, []);
    const unlisted = await db.sql(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'app' and p.proname like 'op\\_%'
        and not exists (select 1 from app.api_ops o where 'op_' || o.op = p.proname)`);
    assert.deepEqual(unlisted, []);
  });

  test('unknown operations and oversized or malformed requests are refused', async () => {
    assert.equal((await db.api({}, 'drop_everything')).error?.code, 'NOT_FOUND');
    assert.equal((await db.api({}, 'get_faqs', { pad: 'x'.repeat(20_000) })).error?.code, 'VALIDATION');
    assert.equal((await db.api({}, 'get_faqs', [1, 2, 3])).error?.code, 'VALIDATION');
  });

  test('signed-in operations need an active profile', async () => {
    assert.equal((await db.api({}, 'get_wallet')).error?.code, 'UNAUTHENTICATED');
    const blocked = await db.user('ELECTRICIAN', { publicId: 'PAN-10001', username: 'blocked', status: 'BLOCKED' });
    assert.equal((await db.api({ uid: blocked }, 'get_wallet')).error?.code, 'UNAUTHENTICATED');
  });

  test('role-restricted operations check the role', async () => {
    const dealer = await db.user('DEALER', { publicId: 'DL-1001', username: 'roledealer' });
    const r = await db.api({ uid: dealer }, 'verify_product_code', { code: 'PAN-0000-0000-0000' });
    assert.equal(r.error?.code, 'WRONG_ROLE');
  });

  test('the sign-in lookup is for the Edge Function only, and limited per username', async () => {
    const uid = await db.user('DEALER', { publicId: 'DL-1050', username: 'signin.dealer', business: 'ABC Electricals' });
    for (const role of ['anon', 'authenticated'] as const) {
      await assert.rejects(db.asRole(role, `select public.svc_sign_in_lookup('x', '1.2.3.4')`), /permission denied/);
    }
    const look = async (id: string, ip = '198.51.100.20') =>
      (await db.asService(`select public.svc_sign_in_lookup($1, $2) as r`, [id, ip]))[0].r;
    const found = await look('Signin.Dealer');
    assert.deepEqual(
      { email: found.data.email, role: found.data.role, status: found.data.status, uid: found.data.session.uid },
      { email: 'signin.dealer@example.com', role: 'DEALER', status: 'ACTIVE', uid },
    );
    assert.equal((await look('signin.dealer@example.com')).data.role, 'DEALER');
    assert.deepEqual(await look('nobody'), { data: null });
    // 10 tries per username per 15 minutes, whichever IP they come from.
    for (let i = 0; i < 9; i++) await look('signin.dealer', `198.51.100.${30 + i}`);
    assert.equal((await look('signin.dealer', '198.51.100.99')).error.code, 'RATE_LIMITED');
  });

  test('admin operations need the admin role', async () => {
    const someone = await db.user('DISTRIBUTOR', { publicId: 'DS-1001', username: 'notadmin' });
    const r = await db.api({ uid: someone }, 'admin_pay_claim', { id: 'CL-0001', paymentRef: 'X' });
    assert.equal(r.error?.code, 'UNAUTHENTICATED');
  });

  test('only the QR module touches the qr tables (ADR-0006)', () => {
    for (const m of migrationFiles()) {
      if (m.name.endsWith('_qr.sql')) continue;
      assert.ok(!/qr\.(keys|batches|used)/.test(m.sql), `${m.name} touches the qr tables`);
    }
  });
});
