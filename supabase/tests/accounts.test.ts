/**
 * Accounts (build spec §10.4, ADR-0009 §5): email-verified sign-up for each role, distributor
 * approval, profile edits.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { TestDb } from './harness.ts';

describe('accounts', () => {
  let db: TestDb;
  let n = 0;
  const signup = (role = 'electrician') => ({
    name: 'New Person',
    mobile: `+91 98${String(++n).padStart(8, '0')}`,
    username: `${role}.${n}`,
    city: 'Kolkata',
    state: 'West Bengal',
    pincode: '700001',
    language: 'en',
  });
  /** What Supabase Auth leaves behind after the email code is verified. */
  const verified = () => db.authUser(`new${++n}@example.com`);

  before(async () => {
    db = await TestDb.create();
    // Sign-up as before ADR-0013: electricians are active at once (the flag also starts off). Their
    // dealer's approval is tested in dealer_approval.test.ts.
    await db.sql(`update app.feature_flags set enabled = false where key = 'electrician_dealer_approval'`);
    await db.user('DISTRIBUTOR',{ publicId: 'DS-0417', username: 'pqr', name: 'Sanjay Bose', business: 'PQR Distributors', mobile: '9831044556' });
  });
  after(() => db.close());

  test('check_signup reports a bad or taken mobile and a taken email before any code is sent', async () => {
    assert.equal((await db.api({}, 'check_signup', { mobile: '12345' })).error?.code, 'VALIDATION');
    assert.equal((await db.api({}, 'check_signup', { mobile: '98310 44556' })).error?.code, 'MOBILE_TAKEN');
    const taken = await db.api({}, 'check_signup', { email: 'PQR@example.com' });
    assert.equal(taken.error?.meta.reason, 'taken');
    assert.deepEqual(await db.ok({}, 'check_signup', { mobile: '9000000001', email: 'free@example.com' }), { resendInSec: 60 });
  });

  test('an electrician registers after verifying their email', async () => {
    const uid = await verified();
    const email = `new${n}@example.com`;
    const form = signup();
    const s = await db.ok({ uid }, 'register_electrician', form);
    assert.equal(s.role, 'ELECTRICIAN');
    assert.equal(s.status, 'ACTIVE');
    assert.match(s.publicId, /^PAN-1\d{4}$/);
    const me = await db.ok({ uid }, 'get_me');
    assert.equal(me.email, email);
    assert.equal(me.mobile, form.mobile.replace(/\D/g, '').slice(2));
    assert.equal(me.mobileVerified, false);
    assert.equal((await db.ok({ uid }, 'get_wallet')).available, 0);
    assert.deepEqual(await db.ok({ uid }, 'get_session'), s);
    // Registering twice is refused.
    assert.equal((await db.api({ uid }, 'register_electrician', signup())).error?.meta.reason, 'registered');
  });

  test('sign-up refuses unverified email, taken usernames and anonymous callers', async () => {
    const unverified = await db.authUser(`unverified${++n}@example.com`, { confirmed: false });
    assert.equal((await db.api({ uid: unverified }, 'register_electrician', signup())).error?.meta.field, 'verificationToken');
    assert.equal((await db.api({}, 'register_electrician', signup())).error?.code, 'UNAUTHENTICATED');
    const taken = { ...signup(), username: 'pqr' };
    assert.equal((await db.api({ uid: await verified() }, 'register_electrician', taken)).error?.code, 'USERNAME_TAKEN');
    const bad = { ...signup(), username: 'No Spaces!' };
    assert.equal((await db.api({ uid: await verified() }, 'register_electrician', bad)).error?.meta.field, 'username');
    assert.equal(await db.ok({}, 'is_username_available', { username: 'PQR' }), false);
    assert.equal(await db.ok({}, 'is_username_available', { username: 'someone.new' }), true);
  });

  test('a dealer registers with an approved distributor ID, typed any way', async () => {
    const uid = await verified();
    const s = await db.ok({ uid }, 'register_dealer', { ...signup('dealer'), shopName: 'ABC Electricals', address: 'Burrabazar', distributorId: 'ds0417' });
    assert.match(s.publicId, /^DL-\d{4}$/);
    assert.equal(s.displayName, 'ABC Electricals');
    const me = await db.ok({ uid }, 'get_me');
    assert.equal(me.linkedDistributor.publicId, 'DS-0417');
    assert.equal(me.takingRedemptions, true);
    const none = await db.api({ uid: await verified() }, 'register_dealer', { ...signup('dealer'), shopName: 'X', address: 'Y', distributorId: 'DS-0001' });
    assert.equal(none.error?.code, 'NOT_FOUND');
  });

  test('a distributor waits for approval, then gets a DS- ID', async () => {
    const uid = await verified();
    const { applicationId } = await db.ok({ uid }, 'register_distributor', {
      ...signup('dist'), companyName: 'New Distributors', gstin: '19AAFCP0417K1Z3', address: 'Strand Road', serviceAreas: ['Kolkata', ' Howrah ', ''],
    });
    assert.match(applicationId, /^AP-\d{5}$/);
    assert.equal(await db.ok({ uid }, 'get_session'), null);
    assert.equal((await db.ok({}, 'get_application_status', { applicationId })).status, 'PENDING');
    assert.equal((await db.api({}, 'lookup_distributor', { distributorId: applicationId })).error?.code, 'NOT_ACTIVE');
    assert.equal((await db.api({ uid }, 'activate_approved_distributor', { applicationId })).error?.code, 'PENDING_APPROVAL');
    assert.equal((await db.api({ uid }, 'get_wallet')).error?.code, 'UNAUTHENTICATED');

    const admin = await db.authUser('admin2@pantan.example', { admin: true });
    const st = await db.ok({ uid: admin, admin: true }, 'admin_approve_distributor', { applicationId });
    assert.equal(st.status, 'APPROVED');
    assert.match(st.distributorId, /^DS-\d{4}$/);
    assert.deepEqual(st.serviceAreas, ['Kolkata', 'Howrah']);
    const s = await db.ok({ uid }, 'activate_approved_distributor', { applicationId });
    assert.equal(s.status, 'ACTIVE');
    assert.equal(s.publicId, st.distributorId);
    assert.equal((await db.ok({}, 'lookup_distributor', { distributorId: st.distributorId })).name, 'New Distributors');
    const note = (await db.ok({ uid }, 'get_notifications'))[0];
    assert.equal(note.title, "You're approved");
    // Someone else can't use this application to sign in.
    const other = await verified();
    assert.equal((await db.api({ uid: other }, 'activate_approved_distributor', { applicationId })).error?.code, 'NOT_FOUND');
  });

  test('profile edits: allowed fields only; email changes go through Supabase Auth', async () => {
    const uid = await verified();
    await db.ok({ uid }, 'register_electrician', signup());
    const me = await db.ok({ uid }, 'update_profile', { name: 'Nabil Ahmed', city: 'Howrah', language: 'hi' });
    assert.equal(me.name, 'Nabil Ahmed');
    assert.equal(me.language, 'hi');
    assert.equal((await db.api({ uid }, 'update_profile', { email: 'other@example.com' })).error?.meta.reason, 'verify');
    assert.equal((await db.api({ uid }, 'update_profile', { photoUri: 'avatars/someone-else/x.jpg' })).error?.meta.field, 'photoUri');
    assert.equal((await db.ok({ uid }, 'update_profile', { photoUri: `avatars/${uid}/me.jpg` })).photoUri, `avatars/${uid}/me.jpg`);
    assert.equal((await db.api({ uid }, 'update_profile', { pincode: '12' })).error?.meta.field, 'pincode');
    // A verified email change in Supabase Auth is copied to the profile.
    await db.sql(`update auth.users set email = 'Changed@Example.com' where id = $1`, [uid]);
    assert.equal((await db.ok({ uid }, 'get_me')).email, 'changed@example.com');
  });
});
