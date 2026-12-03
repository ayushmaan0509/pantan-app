-- A dealer approves each new electrician (ADR-0013 §2–3).
--
-- - Sign-up names a dealer (DL-xxxx, or his QR's PANTAN:D: payload). While the
--   electrician_dealer_approval flag is on (the default), the account starts PENDING_APPROVAL with
--   a request to that one dealer; with it off, it's ACTIVE at once, as before ADR-0013.
-- - While pending, the electrician is a guest (20261201000013_flags.sql): he can browse, and see
--   or change his request, but every other signed-in operation answers NOT_ACTIVE.
-- - The dealer approves, or rejects with an optional reason. The admin can do either for him,
--   which the activity log records. Nothing expires. A rejected electrician stays pending until he
--   picks another dealer.
-- - Limits: 3 requests a day per electrician (sign-up included) and 50 pending per dealer.
-- - The request rows keep who approved whom, for Pantan's reports.
-- Existing electricians are ACTIVE and have no request; nothing here changes them.

insert into app.settings (key, value, note) values
  ('electrician_requests_per_day', '3',  'Dealer requests one electrician may send per day, IST (ADR-0013 §2)'),
  ('dealer_pending_requests_max',  '50', 'Electrician requests one dealer may have waiting (ADR-0013 §2)');

create table app.electrician_requests (
  id              text primary key,                 -- ER-123456
  electrician_uid uuid not null references app.profiles (uid) on delete cascade,
  dealer_uid      uuid not null references app.profiles (uid) on delete cascade,
  status          text not null check (status in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  created_at      timestamptz not null,
  decided_at      timestamptz,
  -- 'DEALER' when the dealer decided, else the admin's email.
  decided_by      text check (length(decided_by) <= 254),
  reject_reason   text check (length(reject_reason) <= 300)
);
alter table app.electrician_requests enable row level security;

create unique index electrician_requests_one_pending on app.electrician_requests (electrician_uid)
  where status = 'PENDING';
create index electrician_requests_by_electrician on app.electrician_requests (electrician_uid, created_at desc);
create index electrician_requests_by_dealer on app.electrician_requests (dealer_uid, status, created_at);
create index electrician_requests_by_time on app.electrician_requests (status, created_at, id);

-- ================================================================ shared pieces

-- The active dealer a typed ID or scanned QR names.
create function app.find_dealer(p_raw text) returns app.profiles
language plpgsql stable set search_path = '' as $$
declare
  v_parsed record := app.parse_qr(p_raw);
  d app.profiles;
begin
  if p_raw is null then
    perform app.fail('VALIDATION', 'Enter your dealer''s ID.', '{"field":"dealerId"}');
  end if;
  if v_parsed.kind = 'DEALER' then
    select * into d from app.profiles where public_id = v_parsed.id and role = 'DEALER';
  end if;
  if d.uid is null then
    perform app.fail('NOT_FOUND', 'No dealer found with this ID.');
  end if;
  if d.status <> 'ACTIVE' then
    perform app.fail('NOT_ACTIVE', 'This dealer is not active.');
  end if;
  return d;
end $$;

create function app.ist_midnight() returns timestamptz
language sql stable set search_path = '' as $$
  select app.ist_date(app.clock())::timestamp at time zone 'Asia/Kolkata'
$$;

create function app.requests_left_today(p_uid uuid) returns integer
language sql stable set search_path = '' as $$
  select greatest(0, app.setting_int('electrician_requests_per_day') - count(*)::integer)
  from app.electrician_requests where electrician_uid = p_uid and created_at >= app.ist_midnight()
$$;

-- An electrician's view of his request.
create function app.my_request_json(r app.electrician_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'requestId', r.id, 'status', r.status,
    'dealer', (select app.partner_summary(d) from app.profiles d where d.uid = r.dealer_uid),
    'requestedAt', app.iso(r.created_at), 'decidedAt', app.iso(r.decided_at),
    'rejectReason', r.reject_reason,
    'requestsLeftToday', app.requests_left_today(r.electrician_uid)))
$$;

-- A dealer's view of one request.
create function app.dealer_request_json(r app.electrician_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'requestId', r.id, 'status', r.status,
    'electrician', (select jsonb_build_object('uid', e.uid, 'publicId', e.public_id, 'name', e.name,
                                              'mobile', e.mobile, 'city', e.city, 'state', e.state,
                                              'pincode', e.pincode)
                    from app.profiles e where e.uid = r.electrician_uid),
    'requestedAt', app.iso(r.created_at), 'decidedAt', app.iso(r.decided_at),
    'rejectReason', r.reject_reason))
$$;

-- The admin panel's ElectricianRequestRow.
create function app.admin_request_row(r app.electrician_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'requestId', r.id, 'status', r.status, 'requestedAt', app.iso(r.created_at),
    'decidedAt', app.iso(r.decided_at), 'decidedBy', r.decided_by, 'rejectReason', r.reject_reason,
    'electrician', (select app.admin_party(e) from app.profiles e where e.uid = r.electrician_uid),
    'dealer', (select app.admin_party(d) from app.profiles d where d.uid = r.dealer_uid)))
$$;

-- Sends a new request to a dealer, cancelling the electrician's pending one if any. Checks both
-- limits; the dealer's row is locked so two sign-ups can't both take his 50th place.
create function app.open_electrician_request(p_el app.profiles, p_dealer app.profiles)
returns app.electrician_requests
language plpgsql set search_path = '' as $$
declare
  r app.electrician_requests;
  v_max integer := app.setting_int('dealer_pending_requests_max');
  v_now timestamptz := app.clock();
begin
  if app.requests_left_today(p_el.uid) <= 0 then
    perform app.fail('LIMIT_REACHED', 'You can send ' || app.setting_int('electrician_requests_per_day') ||
                     ' dealer requests a day. Please try again tomorrow.',
                     jsonb_build_object('reason', 'REQUESTS_PER_DAY',
                                        'limit', app.setting_int('electrician_requests_per_day')));
  end if;
  perform 1 from app.profiles where uid = p_dealer.uid for update;
  if (select count(*) from app.electrician_requests
      where dealer_uid = p_dealer.uid and status = 'PENDING' and electrician_uid <> p_el.uid) >= v_max then
    perform app.fail('LIMIT_REACHED', app.display_name(p_dealer) ||
                     ' has too many requests waiting. Choose another dealer or try again later.',
                     jsonb_build_object('reason', 'DEALER_PENDING', 'limit', v_max));
  end if;
  update app.electrician_requests set status = 'CANCELLED', decided_at = v_now
  where electrician_uid = p_el.uid and status = 'PENDING';
  r.id := app.unique_id('ER-', 6, 'app.electrician_requests', 'id');
  r.electrician_uid := p_el.uid;
  r.dealer_uid := p_dealer.uid;
  r.status := 'PENDING';
  r.created_at := v_now;
  insert into app.electrician_requests select (r).*;
  perform app.notify(p_dealer.uid, 'ELECTRICIAN_REQUEST', 'New Electrician',
    p_el.name || ' (' || p_el.public_id || ') wants to join Pantan Rewards as your electrician. Approve or reject.',
    v_now, 'blue', 'user', app.link('DealerElectricians'));
  return r;
end $$;

-- Approve or reject a PENDING request. p_by is 'DEALER' or the admin's email.
create function app.decide_electrician_request(r app.electrician_requests, p_approve boolean,
                                               p_reason text, p_by text)
returns app.electrician_requests
language plpgsql set search_path = '' as $$
declare
  v_now timestamptz := app.clock();
  v_shop text := (select app.display_name(d) from app.profiles d where d.uid = r.dealer_uid);
begin
  if r.status <> 'PENDING' then
    perform app.fail('INVALID_STATE', 'This request is ' || lower(r.status) || '.',
                     jsonb_build_object('state', r.status));
  end if;
  r.status := case when p_approve then 'APPROVED' else 'REJECTED' end;
  r.decided_at := v_now;
  r.decided_by := p_by;
  r.reject_reason := case when p_approve then null else p_reason end;
  update app.electrician_requests
  set status = r.status, decided_at = r.decided_at, decided_by = r.decided_by, reject_reason = r.reject_reason
  where id = r.id;
  if p_approve then
    update app.profiles set status = 'ACTIVE' where uid = r.electrician_uid and status = 'PENDING_APPROVAL';
    perform app.notify(r.electrician_uid, 'ELECTRICIAN_APPROVED', 'You''re approved',
      v_shop || ' approved your account. You can now scan products and earn points.',
      v_now, 'green', 'shieldCheck', app.link('Main'));
  else
    perform app.notify(r.electrician_uid, 'ELECTRICIAN_REJECTED', 'Request Not Approved',
      v_shop || ' didn''t approve your request.' ||
        coalesce(' Reason: ' || p_reason, '') || ' You can choose another dealer.',
      v_now, 'red', 'close', app.link('Main'));
  end if;
  return r;
end $$;

-- ================================================================ ops: sign-up

-- The dealer's shop, to confirm before signing up. Open before sign-in, like lookup_distributor.
create function app.op_lookup_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return app.partner_summary(app.find_dealer(app.arg_text(p_args, 'dealerId', 200, false)));
end $$;

-- As in 20261128000005_accounts.sql, plus the dealer (ADR-0013 §2). With the
-- electrician_dealer_approval flag on, `dealerId` is required and the account starts
-- PENDING_APPROVAL; with it off, `dealerId` is ignored and the account is ACTIVE.
create or replace function app.op_register_electrician(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.signup := app.assert_signup(p_args);
  p app.profiles := app.new_profile('ELECTRICIAN', s);
  v_dealer app.profiles;
begin
  p.public_id := app.unique_id('PAN-1', 4, 'app.profiles', 'public_id');
  p.city := app.arg_text(p_args, 'city', 60);
  p.state := app.arg_text(p_args, 'state', 60);
  p.pincode := app.arg_pincode(p_args);
  p.language := coalesce(nullif(p_args ->> 'language', ''), 'en');
  if p.language not in ('en', 'bn', 'hi') then
    perform app.fail('VALIDATION', 'Choose a language.', '{"field":"language"}');
  end if;
  if app.flag_on('electrician_dealer_approval') then
    v_dealer := app.find_dealer(app.arg_text(p_args, 'dealerId', 200, false));
    p.status := 'PENDING_APPROVAL';
  end if;
  p := app.create_profile(p);
  if v_dealer.uid is not null then
    perform app.open_electrician_request(p, v_dealer);
  end if;
  return app.session_json(p);
end $$;

-- getSession: the caller's session, or null when signed out, unregistered or not active. An
-- electrician awaiting his dealer gets his session (status PENDING_APPROVAL): he browses as a guest.
create or replace function app.op_get_session(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select case when p_user.status = 'ACTIVE' or app.is_guest(p_user) then app.session_json(p_user)
              else 'null'::jsonb end
$$;

-- ================================================================ ops: the electrician

-- His pending request, else his newest one, or null (an electrician who signed up with no dealer
-- approval).
create function app.op_get_my_dealer_request(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce((select app.my_request_json(r) from app.electrician_requests r
                   where r.electrician_uid = p_user.uid
                   order by r.status = 'PENDING' desc, r.created_at desc, r.decided_at desc nulls last, r.id desc
                   limit 1), 'null'::jsonb)
$$;

-- Sends his request to another dealer instead (or again, after a rejection). Only while pending.
create function app.op_change_dealer(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_dealer app.profiles;
  r app.electrician_requests;
begin
  if p_user.status <> 'PENDING_APPROVAL' then
    perform app.fail('INVALID_STATE', 'Your account is already active.', '{"state":"ACTIVE"}');
  end if;
  v_dealer := app.find_dealer(app.arg_text(p_args, 'dealerId', 200, false));
  if exists (select 1 from app.electrician_requests
             where electrician_uid = p_user.uid and dealer_uid = v_dealer.uid and status = 'PENDING') then
    perform app.fail('INVALID_STATE', 'You''re already waiting for this dealer.', '{"state":"PENDING"}');
  end if;
  -- Two statements, so the JSON (a stable function) sees the new request in its count.
  r := app.open_electrician_request(p_user, v_dealer);
  return app.my_request_json(r);
end $$;

-- ================================================================ ops: the dealer

-- PENDING (the default): every waiting request, oldest first. DECIDED: the newest 50 approved or
-- rejected. Cancelled requests aren't shown.
create function app.op_list_electrician_requests(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_status text := coalesce(nullif(p_args ->> 'status', ''), 'PENDING');
begin
  if v_status not in ('PENDING', 'DECIDED') then
    perform app.fail('VALIDATION', 'Unknown status.', '{"field":"status"}');
  end if;
  if v_status = 'PENDING' then
    return (select coalesce(jsonb_agg(x.j order by x.created_at, x.id), '[]')
            from (select app.dealer_request_json(r) as j, r.created_at, r.id
                  from app.electrician_requests r
                  where r.dealer_uid = p_user.uid and r.status = 'PENDING'
                  order by r.created_at, r.id limit 100) x);
  end if;
  return (select coalesce(jsonb_agg(x.j order by x.decided_at desc, x.id desc), '[]')
          from (select app.dealer_request_json(r) as j, r.decided_at, r.id
                from app.electrician_requests r
                where r.dealer_uid = p_user.uid and r.status in ('APPROVED', 'REJECTED')
                order by r.decided_at desc, r.id desc limit 50) x);
end $$;

create function app.dealer_request(p_user app.profiles, p_args jsonb) returns app.electrician_requests
language plpgsql set search_path = '' as $$
declare
  r app.electrician_requests;
begin
  select * into r from app.electrician_requests
  where id = upper(trim(coalesce(p_args ->> 'requestId', ''))) and dealer_uid = p_user.uid
  for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Request not found.');
  end if;
  return r;
end $$;

create function app.op_approve_electrician(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.dealer_request_json(app.decide_electrician_request(app.dealer_request(p_user, p_args), true, null, 'DEALER'))
$$;

create function app.op_reject_electrician(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.dealer_request_json(app.decide_electrician_request(
    app.dealer_request(p_user, p_args), false, app.arg_text(p_args, 'reason', 300, false), 'DEALER'))
$$;

-- ================================================================ ops: the admin

-- PENDING (the default) is a queue, oldest first; APPROVED, REJECTED and CANCELLED newest first.
-- `dealerId` (DL-xxxx) narrows it to one dealer.
create function app.op_admin_list_electrician_requests(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_status text := coalesce(nullif(p_args ->> 'status', ''), 'PENDING');
  v_asc boolean := v_status = 'PENDING';
  v_dealer_id text := nullif(app.normalise_code(app.arg_text(p_args, 'dealerId', 20, false)), '');
  v_dealer uuid;
  cur record;
  v_rows app.page_row[];
begin
  if v_status not in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') then
    perform app.fail('VALIDATION', 'Unknown status.', '{"field":"status"}');
  end if;
  if v_dealer_id is not null then
    select uid into v_dealer from app.profiles where public_id = v_dealer_id and role = 'DEALER';
    if v_dealer is null then
      return jsonb_build_object('items', '[]'::jsonb, 'nextCursor', null);
    end if;
  end if;
  select * into cur from app.arg_cursor(p_args, 'ER-[0-9]{6}');
  select array_agg(row(app.admin_request_row(x.r), (x.r).created_at, (x.r).id)::app.page_row order by x.rn)
  into v_rows
  from (select r, row_number() over (order by case when v_asc then r.created_at end,
                                              case when v_asc then r.id end,
                                              r.created_at desc, r.id desc) as rn
        from app.electrician_requests r
        where r.status = v_status
          and (v_dealer is null or r.dealer_uid = v_dealer)
          and (cur.c_at is null
               or (v_asc and (r.created_at, r.id) > (cur.c_at, cur.c_id))
               or (not v_asc and (r.created_at, r.id) < (cur.c_at, cur.c_id)))
        order by rn
        limit 51) x;
  return app.page_json(v_rows);
end $$;

create function app.admin_request(p_args jsonb) returns app.electrician_requests
language plpgsql set search_path = '' as $$
declare
  r app.electrician_requests;
begin
  select * into r from app.electrician_requests
  where id = upper(trim(coalesce(p_args ->> 'requestId', ''))) for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Request not found.');
  end if;
  return r;
end $$;

-- For an unresponsive dealer. The activity log records the admin's call.
create function app.op_admin_approve_electrician(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.admin_request_row(app.decide_electrician_request(
    app.admin_request(p_args), true, null, left(coalesce(auth.jwt() ->> 'email', 'admin'), 254)))
$$;

create function app.op_admin_reject_electrician(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.admin_request_row(app.decide_electrician_request(
    app.admin_request(p_args), false, app.arg_text(p_args, 'reason', 300, false),
    left(coalesce(auth.jwt() ->> 'email', 'admin'), 254)))
$$;

-- ================================================================ the dashboard

-- As in 20261129000011_admin.sql, plus:
-- - `creditedTotal` adds dealers' box-scan credits (their SCAN_CREDIT rows from a QR code) to
--   electricians' lifetime earnings. Points received in redemptions still aren't counted, so
--   nothing is counted twice. `creditedToday` already counts every SCAN_CREDIT row.
-- - `electricianRequestsPending`: electricians waiting for their dealer.
create or replace function app.op_admin_dashboard(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_midnight timestamptz := app.ist_midnight();
begin
  return jsonb_build_object(
    'generatedAt', app.iso(app.clock()),
    'pointValueInr', app.setting_int('point_value_inr'),
    'users', (select coalesce(jsonb_agg(jsonb_build_object('role', x.role, 'status', x.status, 'count', x.n)
                                        order by array_position(array['ELECTRICIAN', 'DEALER', 'DISTRIBUTOR'], x.role),
                                                 array_position(array['ACTIVE', 'PENDING_APPROVAL', 'BLOCKED'], x.status)), '[]')
              from (select p.role, p.status, count(*) as n from app.profiles p
                    where not exists (select 1 from app.distributor_applications a
                                      where a.uid = p.uid and a.status = 'REJECTED')
                    group by p.role, p.status) x),
    'applicationsPending', (select count(*) from app.distributor_applications a where a.status = 'PENDING'),
    'electricianRequestsPending', (select count(*) from app.electrician_requests r where r.status = 'PENDING'),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('status', x.status, 'count', x.n, 'points', x.pts)
                                         order by array_position(array['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PAID', 'REJECTED'], x.status)), '[]')
               from (select c.status, count(*) as n, sum(c.points) as pts from app.claims c group by c.status) x),
    'disputesOpen', (select count(*) from app.redemptions r where r.state = 'DISPUTED'),
    'redemptionsHeld', (select jsonb_build_object('count', count(*), 'points', coalesce(sum(r.points), 0))
                        from app.redemptions r where r.state = 'HELD'),
    'points', (select jsonb_build_object(
                 'creditedToday', (select coalesce(sum(l.points), 0) from app.ledger l
                                   where l.type in ('SCAN_CREDIT', 'BONUS') and l.created_at >= v_midnight),
                 'creditedTotal', coalesce(sum(w.lifetime_earned) filter (where pr.role = 'ELECTRICIAN'), 0)
                                  + (select coalesce(sum(l.points), 0) from app.ledger l
                                     join app.profiles d on d.uid = l.uid
                                     where d.role = 'DEALER' and l.type = 'SCAN_CREDIT' and l.ref_type = 'QR'),
                 'available', coalesce(sum(w.available), 0),
                 'onHold', coalesce(sum(w.on_hold), 0),
                 'inClaims', coalesce(sum(w.in_claims), 0))
               from app.wallets w join app.profiles pr on pr.uid = w.uid),
    'codesUsedToday', qr.codes_used_since(v_midnight));
end $$;

-- ================================================================ limits

update app.api_ops set fail_codes = '{NOT_FOUND,NOT_ACTIVE}', fail_per_hour = 20 where op = 'register_electrician';

insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('lookup_dealer',                   'anon',  null,           20, 200,  '{NOT_FOUND,NOT_ACTIVE}', 30, false),
  ('get_my_dealer_request',           'guest', '{ELECTRICIAN}', 30, 1000, null, null, false),
  ('change_dealer',                   'guest', '{ELECTRICIAN}', 5,  20,   '{NOT_FOUND,NOT_ACTIVE}', 20, false),
  ('list_electrician_requests',       'user',  '{DEALER}',      30, 1000, null, null, false),
  ('approve_electrician',             'user',  '{DEALER}',      30, 300,  null, null, false),
  ('reject_electrician',              'user',  '{DEALER}',      30, 300,  null, null, false),
  ('admin_list_electrician_requests', 'admin', null,            60, 3000, null, null, false),
  ('admin_approve_electrician',       'admin', null,            60, 2000, null, null, true),
  ('admin_reject_electrician',        'admin', null,            60, 2000, null, null, true);
