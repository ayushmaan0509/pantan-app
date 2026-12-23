-- The distributor approves each new dealer (ADR-0014 §2): ADR-0013's dealer approval of
-- electricians, one level up. Also public.api's answers for the new guest (a dealer awaiting his
-- distributor) and for paused or closed accounts (ADR-0014 §3).
--
-- - Sign-up names a distributor (DS-xxxx, his QR's PANTAN:S: payload, or an approved AP- application
--   ID). While the dealer_distributor_approval flag is on (the default), the dealer starts
--   PENDING_APPROVAL with a request to that one distributor; with it off, he's ACTIVE at once.
-- - While pending, the dealer is a guest, like a pending electrician: he can browse, and see or
--   change his request, but every other signed-in operation answers NOT_ACTIVE (meta.reason
--   AWAITING_DISTRIBUTOR_APPROVAL). So he can't scan box codes, redeem, or approve electricians,
--   and assert_partner already refuses cash requests to him and find_dealer refuses him at an
--   electrician's sign-up.
-- - The distributor approves, or rejects with an optional reason. The admin can do either for him,
--   which the activity log records. Nothing expires. A rejected dealer stays pending until he picks
--   another distributor; his linked distributor follows his latest request.
-- - Limits: 3 requests a day per dealer (sign-up included) and 100 pending per distributor.
-- Existing dealers are ACTIVE and have no request; nothing here changes them.

insert into app.settings (key, value, note) values
  ('dealer_requests_per_day',          '3',   'Distributor requests one dealer may send per day, IST (ADR-0014 §2)'),
  ('distributor_pending_requests_max', '100', 'Dealer requests one distributor may have waiting (ADR-0014 §2)');

-- Starts on, as ADR-0014 §2 says. Unlike electrician_dealer_approval (20261201000013_flags.sql), it
-- isn't switched off for the released app: the cash handshake (20261217000018) already needs the
-- new app, so this backend ships with it.
insert into app.feature_flags (key, label, description, sort_order) values
  ('dealer_distributor_approval', 'Distributor approves dealers',
   'Off: new dealers are active at once, with no distributor approval.', 12);

create table app.dealer_requests (
  id              text primary key,                 -- DR-123456
  dealer_uid      uuid not null references app.profiles (uid) on delete cascade,
  distributor_uid uuid not null references app.profiles (uid) on delete cascade,
  status          text not null check (status in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  created_at      timestamptz not null,
  decided_at      timestamptz,
  -- 'DISTRIBUTOR' when the distributor decided, else the admin's email.
  decided_by      text check (length(decided_by) <= 254),
  reject_reason   text check (length(reject_reason) <= 300)
);
alter table app.dealer_requests enable row level security;

create unique index dealer_requests_one_pending on app.dealer_requests (dealer_uid) where status = 'PENDING';
create index dealer_requests_by_dealer on app.dealer_requests (dealer_uid, created_at desc);
create index dealer_requests_by_distributor on app.dealer_requests (distributor_uid, status, created_at);
create index dealer_requests_by_time on app.dealer_requests (status, created_at, id);

-- ================================================================ shared pieces

-- An electrician awaiting his dealer, or a dealer awaiting his distributor (or rejected, until he
-- picks another).
create or replace function app.is_guest(p app.profiles) returns boolean
language sql immutable set search_path = '' as $$
  select p.role in ('ELECTRICIAN', 'DEALER') and p.status = 'PENDING_APPROVAL'
$$;

-- The active distributor a typed ID, scanned QR or approved application ID names.
create function app.find_distributor(p_raw text) returns app.profiles
language plpgsql stable set search_path = '' as $$
declare
  v_parsed record := app.parse_qr(p_raw);
  v_app app.distributor_applications;
  d app.profiles;
begin
  if p_raw is null then
    perform app.fail('VALIDATION', 'Enter your distributor''s ID.', '{"field":"distributorId"}');
  end if;
  if v_parsed.kind = 'DISTRIBUTOR' then
    select * into d from app.profiles where public_id = v_parsed.id and role = 'DISTRIBUTOR';
  else
    select * into v_app from app.distributor_applications where id = app.normalise_code(p_raw);
    if v_app.id is not null then
      if v_app.status <> 'APPROVED' or v_app.distributor_id is null then
        perform app.fail('NOT_ACTIVE', 'This distributor is not active yet.', '{"reason":"PENDING_APPROVAL"}');
      end if;
      select * into d from app.profiles where public_id = v_app.distributor_id and role = 'DISTRIBUTOR';
    end if;
  end if;
  if d.uid is null then
    perform app.fail('NOT_FOUND', 'No distributor found with this ID.');
  end if;
  if d.status <> 'ACTIVE' then
    perform app.fail('NOT_ACTIVE',
      case when d.status = 'PENDING_APPROVAL' then 'This distributor is not active yet.'
           else app.not_active_message('This distributor', app.status_reason(d)) || ' Choose another distributor.' end,
      jsonb_build_object('reason', app.status_reason(d)));
  end if;
  return d;
end $$;

create function app.dealer_requests_left_today(p_uid uuid) returns integer
language sql stable set search_path = '' as $$
  select greatest(0, app.setting_int('dealer_requests_per_day') - count(*)::integer)
  from app.dealer_requests where dealer_uid = p_uid and created_at >= app.ist_midnight()
$$;

-- A dealer's view of his request.
create function app.my_dealer_request_json(r app.dealer_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'requestId', r.id, 'status', r.status,
    'distributor', (select app.partner_summary(d) from app.profiles d where d.uid = r.distributor_uid),
    'requestedAt', app.iso(r.created_at), 'decidedAt', app.iso(r.decided_at),
    'rejectReason', r.reject_reason,
    'requestsLeftToday', app.dealer_requests_left_today(r.dealer_uid)))
$$;

-- A distributor's view of one request.
create function app.distributor_request_json(r app.dealer_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'requestId', r.id, 'status', r.status,
    'dealer', (select jsonb_strip_nulls(jsonb_build_object(
                        'uid', d.uid, 'publicId', d.public_id, 'name', d.name,
                        'shopName', coalesce(d.business_name, d.name), 'mobile', d.mobile,
                        'address', d.address, 'city', d.city, 'state', d.state, 'pincode', d.pincode,
                        'gstin', d.gstin))
               from app.profiles d where d.uid = r.dealer_uid),
    'requestedAt', app.iso(r.created_at), 'decidedAt', app.iso(r.decided_at),
    'rejectReason', r.reject_reason))
$$;

-- The admin panel's DealerRequestRow.
create function app.admin_dealer_request_row(r app.dealer_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'requestId', r.id, 'status', r.status, 'requestedAt', app.iso(r.created_at),
    'decidedAt', app.iso(r.decided_at), 'decidedBy', r.decided_by, 'rejectReason', r.reject_reason,
    'dealer', (select app.admin_party(d) from app.profiles d where d.uid = r.dealer_uid),
    'distributor', (select app.admin_party(s) from app.profiles s where s.uid = r.distributor_uid)))
$$;

-- Sends a new request to a distributor, cancelling the dealer's pending one if any, and links the
-- dealer to that distributor. Checks both limits; the distributor's row is locked so two sign-ups
-- can't both take his 100th place.
create function app.open_dealer_request(p_dealer app.profiles, p_dist app.profiles)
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
  perform app.notify(p_dist.uid, 'DEALER_REQUEST', 'New Dealer',
    app.display_name(p_dealer) || ' (' || p_dealer.public_id || coalesce(', ' || nullif(p_dealer.city, ''), '') ||
      ') wants to join Pantan Rewards as your dealer. Approve or reject.',
    v_now, 'blue', 'store', app.link('DistDealers'));
  return r;
end $$;

-- Approve or reject a PENDING request. p_by is 'DISTRIBUTOR' or the admin's email. Approving a
-- dealer who was paused while he waited keeps him paused: Resume will then make him ACTIVE.
create function app.decide_dealer_request(r app.dealer_requests, p_approve boolean, p_reason text, p_by text)
returns app.dealer_requests
language plpgsql set search_path = '' as $$
declare
  v_now timestamptz := app.clock();
  v_dist text := (select app.display_name(d) from app.profiles d where d.uid = r.distributor_uid);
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
      v_dist || ' approved your dealer account. You can now scan box codes, take cash requests and redeem points.',
      v_now, 'green', 'shieldCheck', app.link('Main'));
  else
    perform app.notify(r.dealer_uid, 'DEALER_REJECTED', 'Request Not Approved',
      v_dist || ' didn''t approve your request.' ||
        coalesce(' Reason: ' || p_reason, '') || ' You can choose another distributor.',
      v_now, 'red', 'close', app.link('Main'));
  end if;
  return r;
end $$;

-- ================================================================ ops: sign-up

-- The distributor's company, to confirm before signing up. As in 20261128000005_accounts.sql, but
-- through find_distributor: a paused or closed distributor answers NOT_ACTIVE with meta.reason.
create or replace function app.op_lookup_distributor(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return app.partner_summary(app.find_distributor(app.arg_text(p_args, 'distributorId', 200, false)));
end $$;

-- As in 20261128000005_accounts.sql, plus the distributor's approval. With the
-- dealer_distributor_approval flag on, the account starts PENDING_APPROVAL with a request to the
-- distributor; with it off, it's ACTIVE, as before. Either way he's linked to that distributor.
create or replace function app.op_register_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.signup := app.assert_signup(p_args);
  p app.profiles := app.new_profile('DEALER', s);
  v_dist app.profiles;
begin
  p.business_name := app.arg_text(p_args, 'shopName', 100, false);
  if p.business_name is null then
    perform app.fail('VALIDATION', 'Enter your shop name.', '{"field":"shopName"}');
  end if;
  p.gstin := app.arg_gstin(p_args, false);
  v_dist := app.find_distributor(app.arg_text(p_args, 'distributorId', 200, false));
  p.public_id := app.unique_id('DL-', 4, 'app.profiles', 'public_id');
  p.address := app.arg_text(p_args, 'address', 200);
  p.city := app.arg_text(p_args, 'city', 60);
  p.locality := p.city;
  p.state := app.arg_text(p_args, 'state', 60);
  p.pincode := app.arg_pincode(p_args);
  p.linked_distributor_uid := v_dist.uid;
  p.taking_redemptions := true;
  if app.flag_on('dealer_distributor_approval') then
    p.status := 'PENDING_APPROVAL';
  end if;
  p := app.create_profile(p);
  if p.status = 'PENDING_APPROVAL' then
    perform app.open_dealer_request(p, v_dist);
  end if;
  return app.session_json(p);
end $$;

-- ================================================================ ops: the dealer

-- His pending request, else his newest one, or null (a dealer who signed up with no approval).
create function app.op_get_my_distributor_request(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce((select app.my_dealer_request_json(r) from app.dealer_requests r
                   where r.dealer_uid = p_user.uid
                   order by r.status = 'PENDING' desc, r.created_at desc, r.decided_at desc nulls last, r.id desc
                   limit 1), 'null'::jsonb)
$$;

-- Sends his request to another distributor instead (or again, after a rejection). Only while
-- pending.
create function app.op_change_distributor(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_dist app.profiles;
  r app.dealer_requests;
begin
  if p_user.status <> 'PENDING_APPROVAL' then
    perform app.fail('INVALID_STATE', 'Your account is already active.', '{"state":"ACTIVE"}');
  end if;
  v_dist := app.find_distributor(app.arg_text(p_args, 'distributorId', 200, false));
  if exists (select 1 from app.dealer_requests
             where dealer_uid = p_user.uid and distributor_uid = v_dist.uid and status = 'PENDING') then
    perform app.fail('INVALID_STATE', 'You''re already waiting for this distributor.', '{"state":"PENDING"}');
  end if;
  -- Two statements, so the JSON (a stable function) sees the new request in its count.
  r := app.open_dealer_request(p_user, v_dist);
  return app.my_dealer_request_json(r);
end $$;

-- ================================================================ ops: the distributor

-- PENDING (the default): every waiting request, oldest first (up to 100). DECIDED: the newest 50
-- approved or rejected. Cancelled requests aren't shown.
create function app.op_list_dealer_requests(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_status text := coalesce(nullif(p_args ->> 'status', ''), 'PENDING');
begin
  if v_status not in ('PENDING', 'DECIDED') then
    perform app.fail('VALIDATION', 'Unknown status.', '{"field":"status"}');
  end if;
  if v_status = 'PENDING' then
    return (select coalesce(jsonb_agg(x.j order by x.created_at, x.id), '[]')
            from (select app.distributor_request_json(r) as j, r.created_at, r.id
                  from app.dealer_requests r
                  where r.distributor_uid = p_user.uid and r.status = 'PENDING'
                  order by r.created_at, r.id limit 100) x);
  end if;
  return (select coalesce(jsonb_agg(x.j order by x.decided_at desc, x.id desc), '[]')
          from (select app.distributor_request_json(r) as j, r.decided_at, r.id
                from app.dealer_requests r
                where r.distributor_uid = p_user.uid and r.status in ('APPROVED', 'REJECTED')
                order by r.decided_at desc, r.id desc limit 50) x);
end $$;

create function app.distributor_request(p_user app.profiles, p_args jsonb) returns app.dealer_requests
language plpgsql set search_path = '' as $$
declare
  r app.dealer_requests;
begin
  select * into r from app.dealer_requests
  where id = upper(trim(coalesce(p_args ->> 'requestId', ''))) and distributor_uid = p_user.uid
  for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Request not found.');
  end if;
  return r;
end $$;

create function app.op_approve_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.distributor_request_json(
    app.decide_dealer_request(app.distributor_request(p_user, p_args), true, null, 'DISTRIBUTOR'))
$$;

create function app.op_reject_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.distributor_request_json(app.decide_dealer_request(
    app.distributor_request(p_user, p_args), false, app.arg_text(p_args, 'reason', 300, false), 'DISTRIBUTOR'))
$$;

-- ================================================================ ops: the admin

-- Parallel to admin_list_electrician_requests (the panel's "Approval requests" page shows both).
-- PENDING (the default) is a queue, oldest first; APPROVED, REJECTED and CANCELLED newest first.
-- `distributorId` (DS-xxxx) narrows it to one distributor.
create function app.op_admin_list_dealer_requests(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_status text := coalesce(nullif(p_args ->> 'status', ''), 'PENDING');
  v_asc boolean := v_status = 'PENDING';
  v_dist_id text := nullif(app.normalise_code(app.arg_text(p_args, 'distributorId', 20, false)), '');
  v_dist uuid;
  cur record;
  v_rows app.page_row[];
begin
  if v_status not in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') then
    perform app.fail('VALIDATION', 'Unknown status.', '{"field":"status"}');
  end if;
  if v_dist_id is not null then
    select uid into v_dist from app.profiles where public_id = v_dist_id and role = 'DISTRIBUTOR';
    if v_dist is null then
      return jsonb_build_object('items', '[]'::jsonb, 'nextCursor', null);
    end if;
  end if;
  select * into cur from app.arg_cursor(p_args, 'DR-[0-9]{6}');
  select array_agg(row(app.admin_dealer_request_row(x.r), (x.r).created_at, (x.r).id)::app.page_row order by x.rn)
  into v_rows
  from (select r, row_number() over (order by case when v_asc then r.created_at end,
                                              case when v_asc then r.id end,
                                              r.created_at desc, r.id desc) as rn
        from app.dealer_requests r
        where r.status = v_status
          and (v_dist is null or r.distributor_uid = v_dist)
          and (cur.c_at is null
               or (v_asc and (r.created_at, r.id) > (cur.c_at, cur.c_id))
               or (not v_asc and (r.created_at, r.id) < (cur.c_at, cur.c_id)))
        order by rn
        limit 51) x;
  return app.page_json(v_rows);
end $$;

create function app.admin_dealer_request(p_args jsonb) returns app.dealer_requests
language plpgsql set search_path = '' as $$
declare
  r app.dealer_requests;
begin
  select * into r from app.dealer_requests
  where id = upper(trim(coalesce(p_args ->> 'requestId', ''))) for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Request not found.');
  end if;
  return r;
end $$;

-- For an unresponsive distributor. The activity log records the admin's call.
create function app.op_admin_approve_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.admin_dealer_request_row(app.decide_dealer_request(
    app.admin_dealer_request(p_args), true, null, left(coalesce(auth.jwt() ->> 'email', 'admin'), 254)))
$$;

create function app.op_admin_reject_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.admin_dealer_request_row(app.decide_dealer_request(
    app.admin_dealer_request(p_args), false, app.arg_text(p_args, 'reason', 300, false),
    left(coalesce(auth.jwt() ->> 'email', 'admin'), 254)))
$$;

-- ================================================================ limits

update app.api_ops set fail_codes = '{NOT_FOUND,NOT_ACTIVE}', fail_per_hour = 20 where op = 'register_dealer';

insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('get_my_distributor_request', 'guest', '{DEALER}',      30, 1000, null, null, false),
  ('change_distributor',         'guest', '{DEALER}',      5,  20,   '{NOT_FOUND,NOT_ACTIVE}', 20, false),
  ('list_dealer_requests',       'user',  '{DISTRIBUTOR}', 30, 1000, null, null, false),
  ('approve_dealer',             'user',  '{DISTRIBUTOR}', 30, 300,  null, null, false),
  ('reject_dealer',              'user',  '{DISTRIBUTOR}', 30, 300,  null, null, false),
  ('admin_list_dealer_requests', 'admin', null,            60, 3000, null, null, false),
  ('admin_approve_dealer',       'admin', null,            60, 2000, null, null, true),
  ('admin_reject_dealer',        'admin', null,            60, 2000, null, null, true);

-- ================================================================ the entry point

-- As in 20261201000013_flags.sql, except who may call it (step 2):
-- - A paused account (BLOCKED) gets UNAUTHENTICATED "Your account is paused. Contact Pantan."
--   (meta.reason PAUSED), and a closed one (TERMINATED) UNAUTHENTICATED "This account has been
--   closed." (meta.reason TERMINATED), for every signed-in operation, 'account' ones included. The
--   app signs out; sign-in then says the same.
-- - A guest dealer calling a 'user' operation gets NOT_ACTIVE "Your distributor hasn't approved your
--   account yet." (meta.reason AWAITING_DISTRIBUTOR_APPROVAL), as a guest electrician gets
--   AWAITING_DEALER_APPROVAL.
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
          return app.err('NOT_ACTIVE', 'Your distributor hasn''t approved your account yet.',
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

-- The grants are re-applied once, at the end of 20261217000022_alerts_admin.sql.
