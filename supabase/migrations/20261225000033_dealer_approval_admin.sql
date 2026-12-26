-- Pantan approves each new dealer, not his distributor (ADR-0025, superseding ADR-0014 §2 on who
-- decides). A new dealer still names one distributor at sign-up and is linked to him; his request
-- (DR-xxxxxx, app.dealer_requests) now waits for the admin panel's Dealer requests page.
--
-- - Sign-up and change_distributor (both app.open_dealer_request) no longer notify the distributor.
-- - Only the admin decides: admin_approve_dealer / admin_reject_dealer (audited, unchanged ops).
--   Approving tells the dealer, and the distributor gets an informational "New Dealer Linked";
--   rejecting tells the dealer only (app.decide_dealer_request).
-- - The distributor's operations stay for apps already installed: list_dealer_requests has nothing
--   waiting (DECIDED keeps his own past decisions), and approve_dealer / reject_dealer refuse with
--   INVALID_STATE (meta.reason PANTAN_APPROVES).
-- - list_my_dealers (new): the distributor's read-only "My Dealers".
-- - admin_list_dealer_requests' rows carry the dealer's email, address, state, PIN and GSTIN.
-- - A guest dealer's lock now says "Pantan hasn't approved your account yet." (public.api). Its
--   meta.reason stays AWAITING_DISTRIBUTOR_APPROVAL, which the installed apps recognise.
-- - Requests already waiting need no move: the admin's queue is every PENDING request, oldest
--   first. The distributor's still-relevant "Approve or reject." notifications are reworded.
-- The feature switch keeps its key (dealer_distributor_approval) and is relabelled.

update app.feature_flags
set label = 'Pantan approves new dealers',
    description = 'Off: new dealers are active at once, with no approval.'
where key = 'dealer_distributor_approval';

-- ================================================================ shared pieces

-- As in 20261217000020_distributor_approval.sql, without the distributor's "New Dealer … Approve or
-- reject." notification: the request waits for Pantan. Both limits stay; the 100-per-distributor
-- cap now bounds Pantan's queue against sign-ups that all name one distributor.
create or replace function app.open_dealer_request(p_dealer app.profiles, p_dist app.profiles)
returns app.dealer_requests
language plpgsql set search_path = '' as $$
declare
  r app.dealer_requests;
  v_max integer := app.setting_int('distributor_pending_requests_max');
  v_now timestamptz := app.clock();
begin
  if app.dealer_requests_left_today(p_dealer.uid) <= 0 then
    perform app.fail('LIMIT_REACHED', 'You can send ' || app.setting_int('dealer_requests_per_day') ||
                     ' distributor requests a day. Please try again tomorrow.',
                     jsonb_build_object('reason', 'REQUESTS_PER_DAY',
                                        'limit', app.setting_int('dealer_requests_per_day')));
  end if;
  perform 1 from app.profiles where uid = p_dist.uid for update;
  if (select count(*) from app.dealer_requests
      where distributor_uid = p_dist.uid and status = 'PENDING' and dealer_uid <> p_dealer.uid) >= v_max then
    perform app.fail('LIMIT_REACHED', app.display_name(p_dist) ||
                     ' has too many requests waiting. Choose another distributor or try again later.',
                     jsonb_build_object('reason', 'DISTRIBUTOR_PENDING', 'limit', v_max));
  end if;
  update app.dealer_requests set status = 'CANCELLED', decided_at = v_now
  where dealer_uid = p_dealer.uid and status = 'PENDING';
  r.id := app.unique_id('DR-', 6, 'app.dealer_requests', 'id');
  r.dealer_uid := p_dealer.uid;
  r.distributor_uid := p_dist.uid;
  r.status := 'PENDING';
  r.created_at := v_now;
  insert into app.dealer_requests select (r).*;
  update app.profiles set linked_distributor_uid = p_dist.uid where uid = p_dealer.uid;
  return r;
end $$;

-- As in 20261217000020_distributor_approval.sql, with Pantan's words (ADR-0025 §3). p_by is the
-- admin's email ('DISTRIBUTOR' only on requests decided before ADR-0025). Approving tells the dealer
-- and, for information, his distributor; rejecting tells the dealer only. Approving a dealer who was
-- paused while he waited keeps him paused: Resume will then make him ACTIVE.
create or replace function app.decide_dealer_request(r app.dealer_requests, p_approve boolean, p_reason text, p_by text)
returns app.dealer_requests
language plpgsql set search_path = '' as $$
declare
  v_now timestamptz := app.clock();
  v_dealer app.profiles := app.profile_by_uid(r.dealer_uid);
  v_dist app.profiles := app.profile_by_uid(r.distributor_uid);
begin
  if r.status <> 'PENDING' then
    perform app.fail('INVALID_STATE', 'This request is ' || lower(r.status) || '.',
                     jsonb_build_object('state', r.status));
  end if;
  r.status := case when p_approve then 'APPROVED' else 'REJECTED' end;
  r.decided_at := v_now;
  r.decided_by := p_by;
  r.reject_reason := case when p_approve then null else p_reason end;
  update app.dealer_requests
  set status = r.status, decided_at = r.decided_at, decided_by = r.decided_by, reject_reason = r.reject_reason
  where id = r.id;
  if p_approve then
    update app.profiles set status = 'ACTIVE', linked_distributor_uid = r.distributor_uid
    where uid = r.dealer_uid and status = 'PENDING_APPROVAL';
    update app.profiles set paused_from = 'ACTIVE', linked_distributor_uid = r.distributor_uid
    where uid = r.dealer_uid and status = 'BLOCKED' and paused_from = 'PENDING_APPROVAL';
    perform app.notify(r.dealer_uid, 'DEALER_APPROVED', 'You''re approved',
      'Pantan approved your dealer account. Your distributor is ' || app.display_name(v_dist) ||
        '. You can now scan box codes, take cash requests and redeem points.',
      v_now, 'green', 'shieldCheck', app.link('Main'));
    perform app.notify(r.distributor_uid, 'DEALER_LINKED', 'New Dealer Linked',
      app.display_name(v_dealer) || ' (' || v_dealer.public_id || coalesce(', ' || nullif(v_dealer.city, ''), '') ||
        ') is now your dealer. Pantan approved his account.',
      v_now, 'blue', 'store', app.link('DistDealers'));
  else
    perform app.notify(r.dealer_uid, 'DEALER_REJECTED', 'Request Not Approved',
      'Pantan didn''t approve your dealer account.' || coalesce(' Reason: ' || p_reason, '') ||
        ' You can choose a distributor and send a new request.',
      v_now, 'red', 'close', app.link('Main'));
  end if;
  return r;
end $$;

-- The admin panel's DealerRequestRow. As in 20261217000020_distributor_approval.sql, plus what the
-- admin needs to vet a new dealer: his email, address, state, PIN code and GSTIN (each left out
-- when empty).
create or replace function app.admin_dealer_request_row(r app.dealer_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'requestId', r.id, 'status', r.status, 'requestedAt', app.iso(r.created_at),
    'decidedAt', app.iso(r.decided_at), 'decidedBy', r.decided_by, 'rejectReason', r.reject_reason,
    'dealer', (select app.admin_party(d) || jsonb_strip_nulls(jsonb_build_object(
                        'email', nullif(d.email, ''), 'address', nullif(d.address, ''),
                        'state', nullif(d.state, ''), 'pincode', nullif(d.pincode, ''), 'gstin', d.gstin))
               from app.profiles d where d.uid = r.dealer_uid),
    'distributor', (select app.admin_party(s) from app.profiles s where s.uid = r.distributor_uid)))
$$;

-- ================================================================ ops: the distributor

-- Kept for apps already installed (their "New dealers" screen). PENDING: nothing waits for him
-- any more, so always []. DECIDED: his own decisions from before ADR-0025, newest 50.
create or replace function app.op_list_dealer_requests(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_status text := coalesce(nullif(p_args ->> 'status', ''), 'PENDING');
begin
  if v_status not in ('PENDING', 'DECIDED') then
    perform app.fail('VALIDATION', 'Unknown status.', '{"field":"status"}');
  end if;
  if v_status = 'PENDING' then
    return '[]'::jsonb;
  end if;
  return (select coalesce(jsonb_agg(x.j order by x.decided_at desc, x.id desc), '[]')
          from (select app.distributor_request_json(r) as j, r.decided_at, r.id
                from app.dealer_requests r
                where r.distributor_uid = p_user.uid and r.status in ('APPROVED', 'REJECTED')
                  and r.decided_by = 'DISTRIBUTOR'
                order by r.decided_at desc, r.id desc limit 50) x);
end $$;

-- Pantan decides now. An installed app's "already handled" path catches INVALID_STATE and refreshes
-- its (now empty) list.
create or replace function app.op_approve_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform app.fail('INVALID_STATE', 'Pantan approves new dealers now.', '{"reason":"PANTAN_APPROVES"}');
  return null;
end $$;

create or replace function app.op_reject_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform app.fail('INVALID_STATE', 'Pantan approves new dealers now.', '{"reason":"PANTAN_APPROVES"}');
  return null;
end $$;

-- "My Dealers" (ADR-0025 §4): the dealers linked to him, active or paused, by shop name, at most 200.
-- A dealer paused while still waiting for approval isn't his dealer yet, so he's left out.
-- linkedAt: when his request naming this distributor was approved, else when he signed up (dealers
-- from before ADR-0014, or signed up with the switch off).
create function app.op_list_my_dealers(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(x.j order by x.shop, x.uid), '[]')
  from (select jsonb_strip_nulls(jsonb_build_object(
                 'uid', d.uid, 'publicId', d.public_id, 'name', d.name, 'shopName', app.display_name(d),
                 'mobile', d.mobile, 'city', d.city, 'state', nullif(d.state, ''), 'status', d.status,
                 'linkedAt', app.iso(coalesce(
                   (select max(r.decided_at) from app.dealer_requests r
                    where r.dealer_uid = d.uid and r.distributor_uid = p_user.uid and r.status = 'APPROVED'),
                   d.created_at)))) as j,
               lower(app.display_name(d)) as shop, d.uid
        from app.profiles d
        where d.linked_distributor_uid = p_user.uid and d.role = 'DEALER'
          and (d.status = 'ACTIVE' or (d.status = 'BLOCKED' and d.paused_from is distinct from 'PENDING_APPROVAL'))
        order by lower(app.display_name(d)), d.uid
        limit 200) x
$$;

-- ================================================================ requests already waiting

-- They're already in the admin's queue (every PENDING row). What the distributor was told about
-- them asked him to act: say Pantan will, on those still waiting. Decided ones keep their words.
update app.notifications n
set body = replace(n.body, ' Approve or reject.', ' Pantan will approve or reject the request.')
from app.dealer_requests r
join app.profiles d on d.uid = r.dealer_uid
where n.type = 'DEALER_REQUEST'
  and n.uid = r.distributor_uid
  and r.status = 'PENDING'
  and n.body like ('%(' || d.public_id || '%')
  and n.body like '% Approve or reject.';

-- ================================================================ limits

-- Read only and cheap (one indexed read, ≤200 rows); not behind a switch, like list_dealer_requests.
insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('list_my_dealers', 'user', '{DISTRIBUTOR}', 30, 1000, null, null, false);

-- ================================================================ the entry point

-- As in 20261221000027_admin_content.sql, except the guest dealer's message: Pantan, not his
-- distributor, approves him now (ADR-0025 §5). meta.reason is unchanged.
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
  if jsonb_typeof(args) <> 'object'
     or octet_length(args::text) > (case when v_op.max_args_bytes is not null and app.is_admin()
                                         then v_op.max_args_bytes else 16384 end) then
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
  if v_op.access in ('user', 'guest', 'account') and v_user.status in ('BLOCKED', 'TERMINATED') then
    if v_user.status = 'BLOCKED' then
      return app.err('UNAUTHENTICATED', 'Your account is paused. Contact Pantan.', '{"reason":"PAUSED"}');
    end if;
    return app.err('UNAUTHENTICATED', 'This account has been closed.', '{"reason":"TERMINATED"}');
  end if;
  case v_op.access
    when 'user', 'guest' then
      if v_user.uid is null then
        return app.err('UNAUTHENTICATED', 'Please log in again.');
      end if;
      if v_user.status <> 'ACTIVE' and not (v_op.access = 'guest' and app.is_guest(v_user)) then
        if app.is_guest(v_user) and v_user.role = 'DEALER' then
          return app.err('NOT_ACTIVE', 'Pantan hasn''t approved your account yet.',
                         '{"reason":"AWAITING_DISTRIBUTOR_APPROVAL"}');
        end if;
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

-- ================================================================ lock everything down

-- As in 20261223000031_dispute_messages.sql: no API role can touch a table or call anything but
-- public.api, except the two checks Storage's policies call. The two svc_push_* functions are for
-- the Edge Function (service role) only.
do $$
declare
  t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('app', 'qr') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
  end loop;
end $$;

revoke all on all tables in schema app, qr from public, anon, authenticated;
revoke all on all functions in schema app, qr from public, anon, authenticated;
revoke all on function public.api(text, jsonb) from public, anon, authenticated;
grant execute on function public.api(text, jsonb) to anon, authenticated;
revoke all on function public.svc_push_claim(bigint[]) from public, anon, authenticated;
revoke all on function public.svc_push_result(bigint, integer, text, text[]) from public, anon, authenticated;
grant execute on function public.svc_push_claim(bigint[]) to service_role;
grant execute on function public.svc_push_result(bigint, integer, text, text[]) to service_role;

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;
  grant usage on schema app to authenticated;
  grant execute on function app.storage_upload_allowed(text) to authenticated;
  grant execute on function app.is_admin() to authenticated;
end $$;
