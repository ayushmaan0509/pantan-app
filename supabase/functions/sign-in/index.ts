/**
 * Username-or-email login (ADR-0009 §7). Supabase Auth only signs in by email, and the app must
 * never see the username → email mapping, so the mapping happens here, server-side.
 *
 * POST { role, identifier, password } →
 *   { data: { session: { access_token, refresh_token }, user: Session } }  (also for an electrician
 *     awaiting his dealer, ADR-0013, or a dealer awaiting his distributor, ADR-0014: user.status
 *     is PENDING_APPROVAL)
 *   { error: { code, message, meta? } }  with INVALID_CREDENTIALS, ROLE_MISMATCH,
 *     PENDING_APPROVAL (a distributor's application; also returns the session, so DistApproved
 *     can activate later),
 *     NOT_ACTIVE (meta.reason PAUSED or TERMINATED for an account the admin paused or closed,
 *     ADR-0014 §3) or RATE_LIMITED, the same codes as PantanApi.login.
 *
 * The password is checked before the role, so a wrong guess can't reveal an account's role.
 * Attempts are limited per IP and per identifier in svc_sign_in_lookup, on top of Supabase
 * Auth's own sign-in limits.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (code: string, message: string, meta?: Record<string, unknown>) =>
  reply({ error: meta ? { code, message, meta } : { code, message } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: { code: 'NOT_FOUND', message: 'Use POST.' } }, 405);
  const body = await req.json().catch(() => null);
  const role = typeof body?.role === 'string' ? body.role : '';
  const identifier = typeof body?.identifier === 'string' ? body.identifier.trim().slice(0, 254) : '';
  const password = typeof body?.password === 'string' ? body.password.slice(0, 200) : '';
  if (!['ELECTRICIAN', 'DEALER', 'DISTRIBUTOR'].includes(role) || !identifier || !password) {
    return fail('INVALID_CREDENTIALS', 'Incorrect username or password.');
  }

  const service = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  const { data: lookup, error } = await service.rpc('svc_sign_in_lookup', { p_identifier: identifier, p_ip: ip });
  if (error) return reply({ error: { code: 'NETWORK', message: 'Please try again.' } }, 502);
  if (lookup?.error) return reply(lookup);
  const account = lookup?.data;
  if (!account?.email) return fail('INVALID_CREDENTIALS', 'Incorrect username or password.');

  const auth = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { data, error: signInError } = await auth.auth.signInWithPassword({ email: account.email, password });
  if (signInError || !data.session) return fail('INVALID_CREDENTIALS', 'Incorrect username or password.');
  const session = { access_token: data.session.access_token, refresh_token: data.session.refresh_token };

  const role_ = account.role as string;
  if (role_ !== role) {
    await auth.auth.signOut();
    return fail('ROLE_MISMATCH', `This account is registered as a ${role_.charAt(0)}${role_.slice(1).toLowerCase()}.`, {
      actualRole: role_,
    });
  }
  // An electrician awaiting his dealer's approval (ADR-0013 §3), or a dealer awaiting his
  // distributor's (ADR-0014 §2), signs in normally: his session's status is PENDING_APPROVAL and
  // the app shows him around as a guest; the server locks the rest.
  if (account.status === 'PENDING_APPROVAL' && (role_ === 'ELECTRICIAN' || role_ === 'DEALER')) {
    return reply({ data: { session, user: account.session } });
  }
  if (account.status === 'PENDING_APPROVAL') {
    return reply({
      error: { code: 'PENDING_APPROVAL', message: 'Your account is waiting for approval.', meta: { applicationId: account.applicationId } },
      data: { session },
    });
  }
  // Paused or closed by the admin (ADR-0014 §3).
  if (account.status === 'BLOCKED') {
    await auth.auth.signOut();
    return fail('NOT_ACTIVE', 'Your account is paused. Contact Pantan.', { reason: 'PAUSED' });
  }
  if (account.status === 'TERMINATED') {
    await auth.auth.signOut();
    return fail('NOT_ACTIVE', 'This account has been closed.', { reason: 'TERMINATED' });
  }
  if (account.status !== 'ACTIVE') {
    await auth.auth.signOut();
    return fail('NOT_ACTIVE', 'This account is blocked. Call Pantan support.');
  }
  return reply({ data: { session, user: account.session } });
});
