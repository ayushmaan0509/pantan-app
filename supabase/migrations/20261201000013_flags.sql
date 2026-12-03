-- Feature flags (ADR-0012 §4) and guest access for electricians awaiting their dealer (ADR-0013 §3),
-- both enforced by public.api.
--
-- - app.feature_flags holds the switches. Every flag starts on, except electrician_dealer_approval
--   (see below). Flipping one is an audited admin action (admin_set_flag).
-- - app.api_ops.flags names the flag that gates an operation: {"*": "scanning"} for everyone, or
--   one flag per role, e.g. create_redemption's {"ELECTRICIAN": "redeem_electrician", "DEALER":
--   "redeem_dealer"}. A gated operation whose flag is off gets FEATURE_OFF. Only operations that
--   start something are gated: confirming, cancelling or timing out a redemption, and paying a
--   claim, always run.
-- - A new access value, 'guest': an ACTIVE profile, or an electrician whose account is
--   PENDING_APPROVAL because his dealer hasn't approved it yet. Every other signed-in operation
--   ('user') answers such an electrician with NOT_ACTIVE.

-- ================================================================ flags

create table app.feature_flags (
  key         text primary key check (key ~ '^[a-z_]{2,40}$'),
  enabled     boolean not null default true,
  label       text not null check (length(label) <= 60),
  description text not null check (length(description) <= 200),
  sort_order  integer not null,
  updated_at  timestamptz not null default now(),
  -- The admin's email; null until an admin first flips it.
  updated_by  text check (length(updated_by) <= 254)
);
alter table app.feature_flags enable row level security;

insert into app.feature_flags (key, label, description, sort_order) values
  ('signup_electrician',          'Electrician sign-up',        'Off: new electricians can''t sign up.', 1),
  ('signup_dealer',               'Dealer sign-up',             'Off: new dealers can''t sign up.', 2),
  ('signup_distributor',          'Distributor applications',   'Off: no new distributor applications.', 3),
  ('scanning',                    'Product scanning',           'Off: electricians'' product scanning is paused, so nobody earns.', 4),
  ('redeem_electrician',          'Electrician redemptions',    'Off: electricians can''t start a cash redemption at a dealer.', 5),
  ('redeem_dealer',               'Dealer redemptions',         'Off: dealers can''t start a redemption at their distributor.', 6),
  ('distributor_claims',          'Distributor claims',         'Off: distributors can''t submit new claims to Pantan.', 7),
  ('offers',                      'Offers and banners',         'Off: the Offers tab and Home banners are hidden.', 8),
  ('catalogue',                   'Products and PDFs',          'Off: the Products tab and PDFs are hidden.', 9),
  ('dealer_box_scanning',         'Dealer box scanning',        'Off: box codes don''t earn.', 10),
  ('electrician_dealer_approval', 'Dealer approves electricians', 'Off: new electricians are active at once, with no dealer approval.', 11);

-- The one exception to "every flag starts on": dealer approval starts OFF, so applying these
-- migrations to the live database doesn't change sign-up for the app already on people's phones.
-- That app has no dealer step: with approval on, its register_electrician (no dealerId) would be
-- refused, and it couldn't show a pending electrician around as a guest. Pantan's admin switches it
-- on from the panel once the app with the dealer step is released (ADR-0013 §4: off = sign-up as
-- before ADR-0013).
update app.feature_flags set enabled = false where key = 'electrician_dealer_approval';

-- Unknown flags count as on, so a typo can't switch a feature off.
create function app.flag_on(p_key text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select enabled from app.feature_flags where key = p_key), true)
$$;

create function app.flag_json(f app.feature_flags) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('key', f.key, 'enabled', f.enabled, 'label', f.label,
                            'description', f.description, 'updatedAt', app.iso(f.updated_at),
                            'updatedBy', f.updated_by)
$$;

-- ================================================================ api_ops: guest access and flags

alter table app.api_ops drop constraint api_ops_access_check;
alter table app.api_ops add constraint api_ops_access_check
  check (access in ('anon', 'user', 'guest', 'signup', 'account', 'admin'));

alter table app.api_ops add column flags jsonb check (flags is null or jsonb_typeof(flags) = 'object');

update app.api_ops set flags = '{"*": "signup_electrician"}' where op = 'register_electrician';
update app.api_ops set flags = '{"*": "signup_dealer"}' where op = 'register_dealer';
update app.api_ops set flags = '{"*": "signup_distributor"}' where op = 'register_distributor';
update app.api_ops set flags = '{"*": "scanning"}' where op in ('verify_product_code', 'claim_product_points');
-- Scanning the partner's QR is the first step of a new redemption, so it's gated with it.
update app.api_ops set flags = '{"ELECTRICIAN": "redeem_electrician", "DEALER": "redeem_dealer"}'
where op in ('resolve_partner_qr', 'create_redemption');
update app.api_ops set flags = '{"*": "distributor_claims"}' where op = 'create_claim';
update app.api_ops set flags = '{"*": "offers"}' where op in ('get_home_banners', 'get_offers', 'get_offer');
update app.api_ops set flags = '{"*": "catalogue"}'
where op in ('get_categories', 'get_products', 'get_product', 'get_document', 'get_brochures', 'get_downloads');

-- What an electrician awaiting his dealer may still do (ADR-0013 §3): his profile, settings and
-- notifications. The content reads are 'anon', open to everyone already.
update app.api_ops set access = 'guest'
where op in ('get_me', 'update_profile', 'get_notifications', 'mark_all_notifications_read',
             'mark_notification_read');

-- An electrician whose dealer hasn't approved him yet (or rejected him, until he picks another).
create function app.is_guest(p app.profiles) returns boolean
language sql immutable set search_path = '' as $$
  select p.role = 'ELECTRICIAN' and p.status = 'PENDING_APPROVAL'
$$;

-- ================================================================ ops

-- Open before sign-in, because the sign-up screens need it. { flags: { key: boolean } }.
create function app.op_get_app_config(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('flags', coalesce(jsonb_object_agg(f.key, f.enabled), '{}'))
  from app.feature_flags f
$$;

create function app.op_admin_list_flags(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(app.flag_json(f) order by f.sort_order, f.key), '[]') from app.feature_flags f
$$;

create function app.op_admin_set_flag(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  f app.feature_flags;
begin
  if jsonb_typeof(p_args -> 'enabled') is distinct from 'boolean' then
    perform app.fail('VALIDATION', 'On or off?', '{"field":"enabled"}');
  end if;
  update app.feature_flags
  set enabled = (p_args ->> 'enabled')::boolean, updated_at = app.clock(),
      updated_by = left(coalesce(auth.jwt() ->> 'email', 'admin'), 254)
  where key = p_args ->> 'key'
  returning * into f;
  if f.key is null then
    perform app.fail('NOT_FOUND', 'Unknown switch.', '{"field":"key"}');
  end if;
  return app.flag_json(f);
end $$;

insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('get_app_config',    'anon',  null, 30, 500,  null, null, false),
  ('admin_list_flags',  'admin', null, 60, 3000, null, null, false),
  ('admin_set_flag',    'admin', null, 30, 500,  null, null, true);

-- ================================================================ the entry point

-- As in 20261129000011_admin.sql, plus:
-- - 'guest' access, and NOT_ACTIVE (not UNAUTHENTICATED) for an electrician awaiting his dealer
--   who calls any other signed-in operation;
-- - FEATURE_OFF when the operation's flag for the caller's role is off.
create or replace function public.api(op text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_op app.api_ops;
  v_uid uuid := auth.uid();
  v_user app.profiles;
  v_subject text;
  v_wait integer;
  v_flag text;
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
    when 'user', 'guest' then
      if v_user.uid is null then
        return app.err('UNAUTHENTICATED', 'Please log in again.');
      end if;
      if v_user.status <> 'ACTIVE' and not (v_op.access = 'guest' and app.is_guest(v_user)) then
        if app.is_guest(v_user) then
          return app.err('NOT_ACTIVE', 'Your dealer hasn''t approved your account yet.',
                         '{"reason":"AWAITING_DEALER_APPROVAL"}');
        end if;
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

  -- 3. Feature flags (ADR-0012 §4): the caller's role's flag, else the one for everyone.
  v_flag := coalesce(v_op.flags ->> v_user.role, v_op.flags ->> '*');
  if v_flag is not null and not app.flag_on(v_flag) then
    return app.err('FEATURE_OFF', 'This is paused for now. Please try again later.',
                   jsonb_build_object('flag', v_flag));
  end if;

  -- 4. Due redemption timers for the caller, as the mock's tick does before every call.
  if v_user.uid is not null then
    perform app.process_due_timers(v_user.uid, 20);
  end if;

  -- 5. Run it. A business error rolls back what the op wrote, but not the counters above.
  begin
    execute format('select app.%I($1, $2)', 'op_' || v_op.op) into v_result using v_user, args;
    if v_op.audit then
      insert into app.admin_audit (at, admin_uid, admin_email, op, args, outcome)
      values (app.clock(), v_uid, left(auth.jwt() ->> 'email', 254), v_op.op, args, 'ok');
    end if;
    return jsonb_build_object('data', v_result);
  exception when sqlstate 'PN400' then
    get stacked diagnostics v_code = message_text, v_detail = pg_exception_detail;
    v_err := v_detail::jsonb;
    if v_code = any (v_op.fail_codes) then
      perform app.hit('fail:' || v_op.op || ':' || v_subject, 2147483647, interval '1 hour');
    end if;
    if v_op.audit then
      insert into app.admin_audit (at, admin_uid, admin_email, op, args, outcome)
      values (app.clock(), v_uid, left(auth.jwt() ->> 'email', 254), v_op.op, args, left(v_code, 40));
    end if;
    return app.err(v_code, v_err ->> 'message', v_err -> 'meta');
  end;
end $$;

-- The grants are re-applied once, at the end of 20261201000017_customisation.sql.
