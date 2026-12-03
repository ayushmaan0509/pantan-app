-- The one way in (ADR-0009 §12): public.api(op, args), its usage limits, the scheduled jobs,
-- and the grants that make public.api the only function the API roles can call.

-- ================================================================ limits

insert into app.settings (key, value, note) values
  ('user_per_min',  '120',  'Calls per signed-in user per minute, all operations together'),
  ('user_per_day',  '3000', 'Calls per signed-in user per day (IST), all operations together'),
  ('ip_per_min',    '60',   'Calls per IP address per minute before sign-in'),
  ('ip_per_day',    '600',  'Calls per IP address per day before sign-in'),
  ('anon_per_hour', '1000', 'All signed-out calls together per hour: the ceiling spoofed IPs cannot pass');

-- One row per operation the app can call. app.op_<op>(p_user, p_args) implements it.
create table app.api_ops (
  op            text primary key check (op ~ '^[a-z_]+$'),
  -- anon: anyone; user: an ACTIVE profile (optionally of `roles`); signup: a verified auth user
  -- with no profile yet; account: any signed-in auth user; admin: app_metadata.role = 'admin'.
  access        text not null check (access in ('anon', 'user', 'signup', 'account', 'admin')),
  roles         text[],
  per_min       integer not null check (per_min > 0),
  per_day       integer not null check (per_day > 0),
  -- Business errors that count as failed attempts, capped at fail_per_hour.
  fail_codes    text[],
  fail_per_hour integer check (fail_per_hour > 0)
);

insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour) values
  -- session and sign-up
  ('get_session',                   'anon',    null, 30, 2000, null, null),
  ('is_username_available',         'anon',    null, 30, 300,  null, null),
  ('check_signup',                  'anon',    null, 10, 50,   null, null),
  ('register_electrician',          'signup',  null, 5,  20,   null, null),
  ('register_dealer',               'signup',  null, 5,  20,   '{NOT_FOUND}', 20),
  ('register_distributor',          'signup',  null, 5,  20,   null, null),
  ('lookup_distributor',            'anon',    null, 20, 200,  '{NOT_FOUND,NOT_ACTIVE}', 30),
  ('get_application_status',        'anon',    null, 10, 200,  '{NOT_FOUND}', 30),
  ('activate_approved_distributor', 'account', null, 10, 100,  null, null),
  -- profile, wallet, history
  ('get_me',                        'user', null, 30, 1000, null, null),
  ('update_profile',                'user', null, 10, 100,  null, null),
  ('get_wallet',                    'user', null, 30, 2000, null, null),
  ('get_ledger',                    'user', null, 30, 1000, null, null),
  -- scanning (wrong, used and ineligible codes are capped: this also slows code guessing)
  ('verify_product_code',           'user', '{ELECTRICIAN}', 30, 600, '{INVALID,ALREADY_USED,NOT_ELIGIBLE}', 20),
  ('claim_product_points',          'user', '{ELECTRICIAN}', 20, 500, '{INVALID,ALREADY_USED,NOT_ELIGIBLE}', 20),
  -- redemption
  ('resolve_partner_qr',            'user', '{ELECTRICIAN,DEALER}', 20, 200, '{INVALID}', 20),
  ('create_redemption',             'user', '{ELECTRICIAN,DEALER}', 10, 30,  null, null),
  ('get_redemption',                'user', null, 60, 2000, null, null),
  ('get_active_redemption',         'user', null, 30, 2000, null, null),
  ('confirm_cash_received',         'user', '{ELECTRICIAN,DEALER}', 10, 60, null, null),
  ('cancel_redemption',             'user', '{ELECTRICIAN,DEALER}', 10, 60, null, null),
  ('list_incoming_redemptions',     'user', '{DEALER,DISTRIBUTOR}', 30, 2000, null, null),
  ('report_cash_given',             'user', '{DEALER,DISTRIBUTOR}', 10, 60, null, null),
  ('get_my_qr',                     'user', '{DEALER,DISTRIBUTOR}', 30, 2000, null, null),
  ('set_taking_redemptions',        'user', '{DEALER,DISTRIBUTOR}', 10, 100, null, null),
  ('get_distributor_card',          'user', '{DISTRIBUTOR}', 30, 500, null, null),
  -- claims
  ('create_claim',                  'user', '{DISTRIBUTOR}', 6,  20,   null, null),
  ('list_claims',                   'user', '{DISTRIBUTOR}', 30, 1000, null, null),
  ('get_claim',                     'user', '{DISTRIBUTOR}', 30, 1000, null, null),
  -- content (readable before sign-in too)
  ('get_home_banners',              'anon', null, 30, 1000, null, null),
  ('get_offers',                    'anon', null, 30, 1000, null, null),
  ('get_offer',                     'anon', null, 30, 1000, null, null),
  ('get_categories',                'anon', null, 30, 1000, null, null),
  ('get_document',                  'anon', null, 30, 1000, null, null),
  ('get_brochures',                 'anon', null, 30, 1000, null, null),
  ('get_downloads',                 'anon', null, 30, 1000, null, null),
  ('get_product',                   'anon', null, 60, 2000, null, null),
  ('get_products',                  'anon', null, 30, 1000, null, null),
  ('get_faqs',                      'anon', null, 30, 500,  null, null),
  ('get_content',                   'anon', null, 30, 500,  null, null),
  -- notifications and support
  ('get_notifications',             'user', null, 30, 1000, null, null),
  ('mark_all_notifications_read',   'user', null, 10, 200,  null, null),
  ('mark_notification_read',        'user', null, 60, 1000, null, null),
  ('submit_issue',                  'anon', null, 3,  10,   null, null),
  -- admin portal (ADR-0007)
  ('admin_approve_distributor',     'admin', null, 60, 2000, null, null),
  ('admin_reject_distributor',      'admin', null, 60, 2000, null, null),
  ('admin_resolve_dispute',         'admin', null, 60, 2000, null, null),
  ('admin_review_claim',            'admin', null, 60, 2000, null, null),
  ('admin_approve_claim',           'admin', null, 60, 2000, null, null),
  ('admin_pay_claim',               'admin', null, 60, 2000, null, null),
  ('admin_reject_claim',            'admin', null, 60, 2000, null, null),
  -- catalogue and QR labels (ADR-0010)
  ('admin_set_group_points',        'admin', null, 60, 2000, null, null),
  ('admin_update_product',          'admin', null, 60, 2000, null, null),
  ('admin_generate_qr_batch',       'admin', null, 10, 200,  null, null),
  ('admin_get_qr_batch',            'admin', null, 10, 200,  null, null),
  ('admin_void_qr_batch',           'admin', null, 10, 200,  null, null);

create function app.is_admin() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
$$;

-- ================================================================ the entry point

-- Returns { data } on success, or { error: { code, message, meta } } with an ApiErrorCode.
-- Order: limits (counted first, so even rejected calls count), access, due timers, the op.
create function public.api(op text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_op app.api_ops;
  v_uid uuid := auth.uid();
  v_user app.profiles;
  v_subject text;
  v_wait integer;
  v_result jsonb;
  v_code text;
  v_detail text;
  v_err jsonb;
begin
  select * into v_op from app.api_ops o where o.op = api.op;
  if v_op.op is null then
    return app.err('NOT_FOUND', 'Unknown operation.');
  end if;
  args := coalesce(args, '{}');
  if jsonb_typeof(args) <> 'object' or octet_length(args::text) > 16384 then
    return app.err('VALIDATION', 'Bad request.');
  end if;
  if v_uid is not null then
    v_user := app.profile_by_uid(v_uid);
  end if;

  -- 1. Usage limits (ADR-0009 §12).
  if v_uid is null then
    v_subject := 'ip:' || app.client_ip();
    v_wait := coalesce(
      app.hit('anon:*', app.setting_int('anon_per_hour'), interval '1 hour'),
      app.hit(v_subject || ':m', app.setting_int('ip_per_min'), interval '1 minute'),
      app.hit(v_subject || ':d', app.setting_int('ip_per_day'), interval '1 day'));
  else
    v_subject := 'user:' || v_uid;
    v_wait := coalesce(
      app.hit(v_subject || ':m', app.setting_int('user_per_min'), interval '1 minute'),
      app.hit(v_subject || ':d', app.setting_int('user_per_day'), interval '1 day'));
  end if;
  v_wait := coalesce(v_wait,
    app.hit('op:' || v_op.op || ':' || v_subject || ':m', v_op.per_min, interval '1 minute'),
    app.hit('op:' || v_op.op || ':' || v_subject || ':d', v_op.per_day, interval '1 day'));
  if v_wait is null and v_op.fail_per_hour is not null then
    v_wait := app.limit_reached('fail:' || v_op.op || ':' || v_subject, v_op.fail_per_hour, interval '1 hour');
  end if;
  if v_wait is not null then
    return app.rate_limited(v_wait);
  end if;

  -- 2. Who may call it.
  case v_op.access
    when 'user' then
      if v_user.uid is null or v_user.status <> 'ACTIVE' then
        return app.err('UNAUTHENTICATED', 'Please log in again.');
      end if;
      if v_op.roles is not null and not (v_user.role = any (v_op.roles)) then
        return app.err('WRONG_ROLE', 'Not available for this account.');
      end if;
    when 'signup' then
      if v_uid is null then
        return app.err('UNAUTHENTICATED', 'Verify your email first.');
      end if;
      if v_user.uid is not null then
        return app.err('VALIDATION', 'This account is already registered.', '{"reason":"registered"}');
      end if;
    when 'account' then
      if v_uid is null then
        return app.err('UNAUTHENTICATED', 'Please log in again.');
      end if;
    when 'admin' then
      if not app.is_admin() then
        return app.err('UNAUTHENTICATED', 'Admins only.');
      end if;
    else
      null;
  end case;

  -- 3. Due redemption timers for the caller, as the mock's tick does before every call.
  if v_user.uid is not null then
    perform app.process_due_timers(v_user.uid, 20);
  end if;

  -- 4. Run it. A business error rolls back what the op wrote, but not the counters above.
  begin
    execute format('select app.%I($1, $2)', 'op_' || v_op.op) into v_result using v_user, args;
    return jsonb_build_object('data', v_result);
  exception when sqlstate 'PN400' then
    get stacked diagnostics v_code = message_text, v_detail = pg_exception_detail;
    v_err := v_detail::jsonb;
    if v_code = any (v_op.fail_codes) then
      perform app.hit('fail:' || v_op.op || ':' || v_subject, 2147483647, interval '1 hour');
    end if;
    return app.err(v_code, v_err ->> 'message', v_err -> 'meta');
  end;
end $$;

-- ================================================================ sign-in (ADR-0009 §7)

-- Called only by the sign-in Edge Function, with the service role: resolves a username or email
-- to the account's login email, so the app never sees the mapping. Limited per IP address and
-- per identifier, so passwords can't be guessed quickly (Supabase Auth adds its own limits).
create function public.svc_sign_in_lookup(p_identifier text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id text := lower(trim(coalesce(p_identifier, '')));
  v_wait integer;
  p app.profiles;
  v_email text;
begin
  if v_id = '' or length(v_id) > 254 then
    return jsonb_build_object('data', null);
  end if;
  v_wait := coalesce(
    app.hit('signin:ip:' || coalesce(nullif(p_ip, ''), 'unknown'), 30, interval '1 hour'),
    app.hit('signin:id:' || v_id, 10, interval '15 minutes'));
  if v_wait is not null then
    return app.rate_limited(v_wait);
  end if;
  select * into p from app.profiles where username = v_id or lower(email) = v_id limit 1;
  if p.uid is null then
    return jsonb_build_object('data', null);
  end if;
  select email into v_email from auth.users where id = p.uid;
  return jsonb_build_object('data', jsonb_build_object(
    'email', v_email, 'role', p.role, 'status', p.status,
    'applicationId', coalesce(p.application_id, p.public_id), 'session', app.session_json(p)));
end $$;

-- ================================================================ auth hooks

-- Email is the login identifier and is changed through Supabase Auth, which verifies the new
-- address before it writes it here.
create function app.sync_auth_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update app.profiles set email = lower(new.email) where uid = new.id;
  return new;
end $$;

create trigger pantan_sync_email
  after update of email on auth.users
  for each row when (new.email is distinct from old.email)
  execute function app.sync_auth_email();

-- ================================================================ scheduled jobs

-- Every five minutes: redemption timers for everyone (public.api also runs them per caller).
create function app.job_timers() returns integer
language sql set search_path = '' as $$
  select app.process_due_timers(null, 500)
$$;

-- Daily: keep tables bounded (ADR-0009 §12).
create function app.job_daily() returns void
language plpgsql set search_path = '' as $$
begin
  delete from app.rate_limits where window_start < app.clock() - interval '2 days';
  -- Only the latest N notifications per user are kept.
  delete from app.notifications n
  using (select id, row_number() over (partition by uid order by created_at desc) as rn
         from app.notifications) ranked
  where n.id = ranked.id and ranked.rn > app.setting_int('notifications_kept');
  -- Sign-ups that verified an email but never finished registering.
  delete from auth.users u
  where u.created_at < app.clock() - interval '1 day'
    and not exists (select 1 from app.profiles p where p.uid = u.id)
    and coalesce(u.raw_app_meta_data ->> 'role', '') <> 'admin';
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('pantan-timers', '*/5 * * * *', 'select app.job_timers()');
    -- 02:00 IST.
    perform cron.schedule('pantan-daily', '30 20 * * *', 'select app.job_daily()');
  end if;
end $$;

-- ================================================================ lock everything down

-- No API role can touch a table: the schemas aren't exposed, no role has privileges on them,
-- and RLS with no policies is a third wall in case either changes by mistake.
do $$
declare
  t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('app', 'qr') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
  end loop;
end $$;

revoke all on all tables in schema app, qr from public, anon, authenticated;
revoke all on all functions in schema app, qr, public from public, anon, authenticated;
grant usage on schema public to anon, authenticated;
grant execute on function public.api(text, jsonb) to anon, authenticated;
grant execute on function public.svc_sign_in_lookup(text, text) to service_role;

-- Short statement timeouts for the API roles, so no single request can run long.
alter role anon set statement_timeout = '3s';
alter role authenticated set statement_timeout = '5s';
