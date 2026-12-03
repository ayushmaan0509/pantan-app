-- The basic admin panel (ADR-0011): the activity log, the read operations the panel lists from,
-- and the small changes to the existing admin actions that it needs.
--
-- Every operation here returns exactly the shapes in apps/admin-panel/src/api/types.ts:
-- - Optional fields are left out when empty.
-- - Fields typed `| null` are always present, so those are never passed through jsonb_strip_nulls.
-- - Lists are keyset-paged, 50 rows at a time, with an opaque cursor like get_ledger's.
-- Counts of product codes come from the QR module's read-only helpers (*_admin_qr.sql), so this
-- file never reads the module's tables (ADR-0006).

-- ================================================================ activity log

-- One row per admin action through public.api (ADR-0011 §5). Reads aren't logged.
create table app.admin_audit (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  admin_uid   uuid,
  admin_email text check (length(admin_email) <= 254),
  op          text not null,
  args        jsonb not null,
  -- 'ok', or the error code the action returned.
  outcome     text not null check (length(outcome) <= 40)
);

create index admin_audit_by_time on app.admin_audit (at desc, id desc);
alter table app.admin_audit enable row level security;

-- Which operations public.api logs.
alter table app.api_ops add column audit boolean not null default false;

update app.api_ops set audit = true
where op in ('admin_approve_distributor', 'admin_reject_distributor', 'admin_review_claim',
             'admin_approve_claim', 'admin_pay_claim', 'admin_reject_claim', 'admin_resolve_dispute',
             'admin_set_group_points', 'admin_update_product', 'admin_generate_qr_batch',
             'admin_void_qr_batch',
             -- A read, but it hands out printable codes.
             'admin_get_qr_batch');

insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('admin_dashboard',          'admin', null, 60, 3000, null, null, false),
  ('admin_list_applications',  'admin', null, 60, 3000, null, null, false),
  ('admin_list_claims',        'admin', null, 60, 3000, null, null, false),
  ('admin_list_disputes',      'admin', null, 60, 3000, null, null, false),
  ('admin_list_users',         'admin', null, 60, 3000, null, null, false),
  ('admin_get_user',           'admin', null, 60, 3000, null, null, false),
  ('admin_list_products',      'admin', null, 60, 3000, null, null, false),
  ('admin_list_qr_batches',    'admin', null, 60, 3000, null, null, false),
  ('admin_list_audit',         'admin', null, 60, 3000, null, null, false);

-- ================================================================ the entry point, now logging

-- Unchanged from 20261128000009_api.sql, except that an operation marked `audit` writes one row
-- to app.admin_audit: 'ok' after it succeeds, or its error code. The error row is written after
-- the inner block rolled back the operation's own writes, so it stays.
create or replace function public.api(op text, args jsonb default '{}') returns jsonb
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

-- ================================================================ changes to existing admin actions

alter table app.distributor_applications
  add column reject_reason text check (length(reject_reason) <= 300);

-- Now takes an optional `reason` (up to 300 characters), shown in the panel.
create or replace function app.op_admin_reject_distributor(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_reason text := app.arg_text(p_args, 'reason', 300, false);
  v_app app.distributor_applications;
begin
  select * into v_app from app.distributor_applications
  where id = upper(trim(coalesce(p_args ->> 'applicationId', ''))) for update;
  if v_app.id is null then
    perform app.fail('NOT_FOUND', 'No application found with this ID.');
  end if;
  if v_app.status <> 'PENDING' then
    perform app.fail('INVALID_STATE', 'Application ' || v_app.id || ' is ' || v_app.status || '.',
                     jsonb_build_object('state', v_app.status));
  end if;
  update app.distributor_applications
  set status = 'REJECTED', reviewed_at = app.clock(),
      reviewed_by = coalesce(auth.jwt() ->> 'email', 'admin'), reject_reason = v_reason
  where id = v_app.id;
  return app.application_status(v_app.id);
end $$;

-- Now takes an optional `note` (up to 300 characters) explaining the decision. Only the activity
-- log keeps it, as part of the call's arguments.
create or replace function app.op_admin_resolve_dispute(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions;
  v_to text := p_args ->> 'to';
begin
  if v_to is null or v_to not in ('RECEIVER', 'REDEEMER') then
    perform app.fail('VALIDATION', 'Resolve to RECEIVER or REDEEMER.', '{"field":"to"}');
  end if;
  perform app.arg_text(p_args, 'note', 300, false);
  select * into r from app.redemptions where id = upper(trim(coalesce(p_args ->> 'id', ''))) for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Redemption not found.');
  end if;
  return app.redemption_json(app.transition_redemption(r, 'RESOLVE_' || v_to, app.clock()));
end $$;

-- Returns the whole BatchDetail, codes included, like generate and get.
create or replace function app.op_admin_void_qr_batch(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v jsonb := qr.void_batch(coalesce(p_args ->> 'batchId', ''));
begin
  return qr.batch_json(v ->> 'batchId');
end $$;

-- admin_approve_distributor and admin_generate_qr_batch already record the admin's email
-- (reviewed_by, created_by), so they're unchanged.

-- ================================================================ shared pieces

-- The disputes list sorts these by time; disputes are rare, so this index stays small.
create index redemptions_disputes on app.redemptions (created_at, id)
  where state in ('DISPUTED', 'RESOLVED_RECEIVER', 'RESOLVED_REDEEMER');

-- The users list, newest first.
create index profiles_by_created on app.profiles (created_at desc, uid desc);

-- The dashboard's points credited today, without reading the whole ledger.
create index ledger_credits_by_time on app.ledger (created_at) where type in ('SCAN_CREDIT', 'BONUS');

-- Reads `cursor`: "<timestamp in UTC, microseconds>Z|<id of the last row on the previous page>",
-- as made by app.page_cursor. Both parts are null on the first page.
create function app.arg_cursor(p_args jsonb, p_id_pattern text, out c_at timestamptz, out c_id text)
language plpgsql stable set search_path = '' as $$
declare
  v text := nullif(p_args ->> 'cursor', '');
begin
  if v is null then
    return;
  end if;
  if v !~ ('^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\|' || p_id_pattern || '$') then
    perform app.fail('VALIDATION', 'Bad page cursor.', '{"field":"cursor"}');
  end if;
  begin
    c_at := split_part(v, '|', 1)::timestamptz;
  exception when others then
    perform app.fail('VALIDATION', 'Bad page cursor.', '{"field":"cursor"}');
  end;
  c_id := split_part(v, '|', 2);
end $$;

-- Microseconds, so the cursor matches the stored timestamp exactly.
create function app.page_cursor(p_at timestamptz, p_id text) returns text
language sql immutable set search_path = '' as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || p_id
$$;

-- One list row: its JSON, and its sort key for the cursor.
create type app.page_row as (item jsonb, k_at timestamptz, k_id text);

-- { items, nextCursor } from up to 51 rows in list order. A 51st row means there's another page,
-- which starts after the 50th.
create function app.page_json(p_rows app.page_row[]) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg((p_rows[i]).item order by i)
                       from generate_subscripts(p_rows, 1) i where i <= 50), '[]'),
    'nextCursor', case when cardinality(p_rows) > 50
                       then app.page_cursor((p_rows[50]).k_at, (p_rows[50]).k_id) end)
$$;

-- Party: a person as the panel refers to them.
create function app.admin_party(p app.profiles) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'uid', p.uid, 'role', p.role, 'publicId', p.public_id, 'name', p.name,
    'businessName', nullif(p.business_name, ''), 'mobile', p.mobile, 'city', p.city))
$$;

-- Wallet.
create function app.admin_wallet(p_uid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'available', coalesce(w.available, 0), 'onHold', coalesce(w.on_hold, 0),
    'frozen', coalesce(w.frozen, 0), 'inClaims', coalesce(w.in_claims, 0),
    'lifetimeEarned', coalesce(w.lifetime_earned, 0))
  from (select 1) one left join app.wallets w on w.uid = p_uid
$$;

-- UserRow.
create function app.admin_user_row(p app.profiles) returns jsonb
language sql stable set search_path = '' as $$
  select app.admin_party(p) || jsonb_strip_nulls(jsonb_build_object(
    'status', p.status, 'username', p.username, 'email', nullif(p.email, ''), 'state', p.state,
    'createdAt', app.iso(p.created_at), 'wallet', app.admin_wallet(p.uid)))
$$;

-- ApplicationRow.
create function app.admin_application_row(a app.distributor_applications) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'applicationId', a.id, 'status', a.status, 'submittedAt', app.iso(a.submitted_at),
    'reviewedAt', app.iso(a.reviewed_at), 'reviewedBy', nullif(a.reviewed_by, ''),
    'distributorId', nullif(a.distributor_id, ''), 'rejectReason', nullif(a.reject_reason, ''),
    'applicant', (select jsonb_build_object(
                    'uid', p.uid, 'name', p.name, 'businessName', nullif(p.business_name, ''),
                    'username', p.username, 'email', nullif(p.email, ''), 'mobile', p.mobile,
                    'address', nullif(p.address, ''), 'city', p.city, 'state', p.state,
                    'pincode', p.pincode, 'gstin', p.gstin,
                    'serviceAreas', case when cardinality(p.service_areas) > 0
                                         then to_jsonb(p.service_areas) end)
                  from app.profiles p where p.uid = a.uid)))
$$;

-- ClaimRow. The stored invoice path is "invoices/<uid>/<file>"; the panel wants the object's path
-- inside the invoices bucket, "<uid>/<file>".
create function app.admin_claim_row(c app.claims) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', c.id, 'status', c.status, 'points', c.points,
    'amountInr', c.points * app.setting_int('point_value_inr'),
    'createdAt', app.iso(c.created_at), 'reviewedAt', app.iso(c.reviewed_at),
    'paidAt', app.iso(c.paid_at), 'paymentRef', nullif(c.payment_ref, ''),
    'rejectReason', nullif(c.reject_reason, ''),
    'invoice', case when c.invoice_name is not null and c.invoice_mime is not null
                         and c.invoice_path is not null
                    then jsonb_build_object('name', c.invoice_name, 'mime', c.invoice_mime,
                                            'path', regexp_replace(c.invoice_path, '^invoices/', '')) end,
    'distributor', (select app.admin_party(p) || jsonb_build_object('gstin', p.gstin, 'bankLast4', p.bank_last4)
                    from app.profiles p where p.uid = c.distributor_uid)))
$$;

-- DisputeRow.
create function app.admin_dispute_row(r app.redemptions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'kind', r.kind, 'state', r.state, 'points', r.points,
    'amountInr', r.points * app.setting_int('point_value_inr'),
    'createdAt', app.iso(r.created_at), 'cancelledAt', app.iso(r.cancelled_at),
    'reportedAt', app.iso(r.reported_at), 'resolvedAt', app.iso(r.resolved_at),
    'resolution', r.resolution,
    'redeemer', (select app.admin_party(p) || jsonb_build_object(
                          'reportedCancels', coalesce((select f.reported_cancels from app.fraud_flags f
                                                       where f.uid = p.uid), 0))
                 from app.profiles p where p.uid = r.redeemer_uid),
    'receiver', (select app.admin_party(p) from app.profiles p where p.uid = r.receiver_uid)))
$$;

-- ================================================================ ops: dashboard

-- `users` leaves out distributors whose application was rejected: their profile stays
-- PENDING_APPROVAL (the app reads the rejection from the application), but they aren't waiting.
-- `creditedTotal` sums electricians' lifetime earnings, which only scans and bonuses add to. A
-- dealer's or distributor's lifetime earnings are points received in redemptions, the same points
-- again on their way up, so counting them would add each point up to three times.
create function app.op_admin_dashboard(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_midnight timestamptz := app.ist_date(app.clock())::timestamp at time zone 'Asia/Kolkata';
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
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('status', x.status, 'count', x.n, 'points', x.pts)
                                         order by array_position(array['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PAID', 'REJECTED'], x.status)), '[]')
               from (select c.status, count(*) as n, sum(c.points) as pts from app.claims c group by c.status) x),
    'disputesOpen', (select count(*) from app.redemptions r where r.state = 'DISPUTED'),
    'redemptionsHeld', (select jsonb_build_object('count', count(*), 'points', coalesce(sum(r.points), 0))
                        from app.redemptions r where r.state = 'HELD'),
    'points', (select jsonb_build_object(
                 'creditedToday', (select coalesce(sum(l.points), 0) from app.ledger l
                                   where l.type in ('SCAN_CREDIT', 'BONUS') and l.created_at >= v_midnight),
                 'creditedTotal', coalesce(sum(w.lifetime_earned)
                                             filter (where pr.role = 'ELECTRICIAN'), 0),
                 'available', coalesce(sum(w.available), 0),
                 'onHold', coalesce(sum(w.on_hold), 0),
                 'inClaims', coalesce(sum(w.in_claims), 0))
               from app.wallets w join app.profiles pr on pr.uid = w.uid),
    'codesUsedToday', qr.codes_used_since(v_midnight));
end $$;

-- ================================================================ ops: lists

-- PENDING is a queue, oldest first; APPROVED and REJECTED are newest first.
create function app.op_admin_list_applications(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_status text := coalesce(nullif(p_args ->> 'status', ''), 'PENDING');
  v_asc boolean := v_status = 'PENDING';
  cur record;
  v_rows app.page_row[];
begin
  if v_status not in ('PENDING', 'APPROVED', 'REJECTED') then
    perform app.fail('VALIDATION', 'Unknown status.', '{"field":"status"}');
  end if;
  select * into cur from app.arg_cursor(p_args, '[A-Za-z0-9_.-]{1,80}');
  select array_agg(row(app.admin_application_row(x.a), (x.a).submitted_at, (x.a).id)::app.page_row
                   order by x.rn)
  into v_rows
  from (select a, row_number() over (order by case when v_asc then a.submitted_at end,
                                              case when v_asc then a.id end,
                                              a.submitted_at desc, a.id desc) as rn
        from app.distributor_applications a
        where a.status = v_status
          and (cur.c_at is null
               or (v_asc and (a.submitted_at, a.id) > (cur.c_at, cur.c_id))
               or (not v_asc and (a.submitted_at, a.id) < (cur.c_at, cur.c_id)))
        order by rn
        limit 51) x;
  return app.page_json(v_rows);
end $$;

-- OPEN (the default) = SUBMITTED, UNDER_REVIEW and APPROVED, oldest first. One status is
-- newest first.
create function app.op_admin_list_claims(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_status text := coalesce(nullif(p_args ->> 'status', ''), 'OPEN');
  v_asc boolean := v_status = 'OPEN';
  v_statuses text[];
  cur record;
  v_rows app.page_row[];
begin
  if v_status not in ('OPEN', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PAID', 'REJECTED') then
    perform app.fail('VALIDATION', 'Unknown status.', '{"field":"status"}');
  end if;
  v_statuses := case when v_asc then array['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] else array[v_status] end;
  select * into cur from app.arg_cursor(p_args, '[A-Za-z0-9_.-]{1,80}');
  select array_agg(row(app.admin_claim_row(x.c), (x.c).created_at, (x.c).id)::app.page_row
                   order by x.rn)
  into v_rows
  from (select c, row_number() over (order by case when v_asc then c.created_at end,
                                              case when v_asc then c.id end,
                                              c.created_at desc, c.id desc) as rn
        from app.claims c
        where c.status = any (v_statuses)
          and (cur.c_at is null
               or (v_asc and (c.created_at, c.id) > (cur.c_at, cur.c_id))
               or (not v_asc and (c.created_at, c.id) < (cur.c_at, cur.c_id)))
        order by rn
        limit 51) x;
  return app.page_json(v_rows);
end $$;

-- DISPUTED (the default) oldest first; RESOLVED = RESOLVED_RECEIVER or RESOLVED_REDEEMER, newest
-- first. Both by when the redemption was made.
create function app.op_admin_list_disputes(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_state text := coalesce(nullif(p_args ->> 'state', ''), 'DISPUTED');
  v_asc boolean := v_state = 'DISPUTED';
  v_states text[];
  cur record;
  v_rows app.page_row[];
begin
  if v_state not in ('DISPUTED', 'RESOLVED') then
    perform app.fail('VALIDATION', 'Unknown state.', '{"field":"state"}');
  end if;
  v_states := case when v_asc then array['DISPUTED'] else array['RESOLVED_RECEIVER', 'RESOLVED_REDEEMER'] end;
  select * into cur from app.arg_cursor(p_args, '[A-Za-z0-9_.-]{1,80}');
  select array_agg(row(app.admin_dispute_row(x.r), (x.r).created_at, (x.r).id)::app.page_row
                   order by x.rn)
  into v_rows
  from (select r, row_number() over (order by case when v_asc then r.created_at end,
                                              case when v_asc then r.id end,
                                              r.created_at desc, r.id desc) as rn
        from app.redemptions r
        where r.state = any (v_states)
          and (cur.c_at is null
               or (v_asc and (r.created_at, r.id) > (cur.c_at, cur.c_id))
               or (not v_asc and (r.created_at, r.id) < (cur.c_at, cur.c_id)))
        order by rn
        limit 51) x;
  return app.page_json(v_rows);
end $$;

-- Newest first. `search` (up to 60 characters) matches name, business name, username, public ID,
-- mobile or email, case-insensitively, anywhere in the text; % and _ match only themselves.
create function app.op_admin_list_users(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_role text := nullif(p_args ->> 'role', '');
  v_status text := nullif(p_args ->> 'status', '');
  v_search text := app.arg_text(p_args, 'search', 60, false);
  v_like text;
  cur record;
  v_after uuid;
  v_rows app.page_row[];
begin
  if v_role is not null and v_role not in ('ELECTRICIAN', 'DEALER', 'DISTRIBUTOR') then
    perform app.fail('VALIDATION', 'Unknown role.', '{"field":"role"}');
  end if;
  if v_status is not null and v_status not in ('ACTIVE', 'PENDING_APPROVAL', 'BLOCKED') then
    perform app.fail('VALIDATION', 'Unknown status.', '{"field":"status"}');
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  select * into cur from app.arg_cursor(p_args, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}');
  v_after := cur.c_id::uuid;
  select array_agg(row(app.admin_user_row(x.p), (x.p).created_at, (x.p).uid::text)::app.page_row
                   order by (x.p).created_at desc, (x.p).uid desc)
  into v_rows
  from (select p from app.profiles p
        where (v_role is null or p.role = v_role)
          and (v_status is null or p.status = v_status)
          and (v_like is null or p.name ilike v_like or p.business_name ilike v_like
               or p.username ilike v_like or p.public_id ilike v_like or p.mobile ilike v_like
               or p.email ilike v_like)
          and (cur.c_at is null or (p.created_at, p.uid) < (cur.c_at, v_after))
        order by p.created_at desc, p.uid desc
        limit 51) x;
  return app.page_json(v_rows);
end $$;

-- Newest first, optionally for one product.
create function app.op_admin_list_qr_batches(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_sku text := nullif(upper(trim(coalesce(p_args ->> 'productId', ''))), '');
  cur record;
  v_rows app.page_row[];
begin
  select * into cur from app.arg_cursor(p_args, '[A-Za-z0-9_.-]{1,80}');
  select array_agg(row(
           jsonb_strip_nulls(jsonb_build_object(
             'batchId', b.batch_id, 'productId', b.product_id, 'productName', s.name,
             'series', nullif(s.series, ''), 'firstSerial', b.first_serial, 'count', b.code_count,
             'createdAt', app.iso(b.created_at), 'createdBy', nullif(b.created_by, ''),
             'voided', b.voided_at is not null, 'voidedAt', app.iso(b.voided_at), 'used', b.used)),
           b.created_at, b.batch_id)::app.page_row
         order by b.created_at desc, b.batch_id desc)
  into v_rows
  from qr.list_batches(v_sku, cur.c_at, cur.c_id, 51) b
  join app.skus s on s.id = b.product_id;
  return app.page_json(v_rows);
end $$;

-- Newest first.
create function app.op_admin_list_audit(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  cur record;
  v_rows app.page_row[];
begin
  select * into cur from app.arg_cursor(p_args, '[0-9]{1,18}');
  -- No jsonb_strip_nulls here: it would also strip nulls inside `args`, e.g. "points": null.
  select array_agg(row(
           jsonb_build_object('id', a.id, 'at', app.iso(a.at),
                              'adminEmail', coalesce(a.admin_email, 'admin'),
                              'op', a.op, 'args', a.args, 'outcome', a.outcome),
           a.at, a.id::text)::app.page_row
         order by a.at desc, a.id desc)
  into v_rows
  from (select x.id, x.at, x.admin_email, x.op, x.args, x.outcome from app.admin_audit x
        where cur.c_at is null or (x.at, x.id) < (cur.c_at, cur.c_id::bigint)
        order by x.at desc, x.id desc
        limit 51) a;
  return app.page_json(v_rows);
end $$;

-- ================================================================ ops: one user

-- UserDetail: the profile, the newest 50 ledger rows, 20 redemptions on either side, 20 claims,
-- and how many product codes they've scanned. Read-only.
create function app.op_admin_get_user(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_uid text := lower(trim(coalesce(p_args ->> 'uid', '')));
  p app.profiles;
begin
  if v_uid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    p := app.profile_by_uid(v_uid::uuid);
  end if;
  if p.uid is null then
    perform app.fail('NOT_FOUND', 'User not found.');
  end if;
  return jsonb_build_object(
    'user', app.admin_user_row(p) || jsonb_strip_nulls(jsonb_build_object(
              'address', nullif(p.address, ''), 'locality', nullif(p.locality, ''),
              'pincode', p.pincode, 'gstin', p.gstin,
              'serviceAreas', case when cardinality(p.service_areas) > 0 then to_jsonb(p.service_areas) end,
              'linkedDistributor', (select app.admin_party(d) from app.profiles d
                                    where d.uid = p.linked_distributor_uid),
              'applicationId', nullif(p.application_id, ''),
              'mobileVerified', p.mobile_verified_at is not null)),
    'ledger', (select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]')
               from (select jsonb_build_object(
                              'id', l.id, 'type', l.type, 'points', l.points, 'title', l.title,
                              'subtitle', l.subtitle, 'status', l.status, 'struck', l.struck,
                              'createdAt', app.iso(l.created_at)) as j, l.created_at, l.id
                     from app.ledger l where l.uid = p.uid
                     order by l.created_at desc, l.id desc limit 50) x),
    'redemptions', (select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]')
                    from (select jsonb_build_object(
                                   'id', r.id, 'kind', r.kind, 'state', r.state, 'points', r.points,
                                   'createdAt', app.iso(r.created_at),
                                   'asRedeemer', r.redeemer_uid = p.uid,
                                   'counterparty', (select app.admin_party(o) from app.profiles o
                                                    where o.uid = case when r.redeemer_uid = p.uid
                                                                       then r.receiver_uid else r.redeemer_uid end)
                                 ) as j, r.created_at, r.id
                          from app.redemptions r where r.redeemer_uid = p.uid or r.receiver_uid = p.uid
                          order by r.created_at desc, r.id desc limit 20) x),
    'claims', (select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]')
               from (select jsonb_strip_nulls(jsonb_build_object(
                              'id', c.id, 'status', c.status, 'points', c.points,
                              'createdAt', app.iso(c.created_at), 'paidAt', app.iso(c.paid_at),
                              'paymentRef', nullif(c.payment_ref, ''))) as j, c.created_at, c.id
                     from app.claims c where c.distributor_uid = p.uid
                     order by c.created_at desc, c.id desc limit 20) x),
    'scans', qr.codes_scanned_by(p.uid));
end $$;

-- ================================================================ ops: points and products

-- Every group, and one group's products in display order (all of them: a group can hold more
-- than 50, and the catalogue is bounded at 1,024 products by the QR numbering).
create function app.op_admin_list_products(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_group text := nullif(trim(coalesce(p_args ->> 'groupId', '')), '');
begin
  return jsonb_build_object(
    'groups', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', g.id, 'name', g.name, 'kind', g.kind, 'sortOrder', g.sort_order,
                 'defaultPoints', g.default_points,
                 'productCount', (select count(*) from app.skus s where s.group_id = g.id),
                 'earningCount', (select count(*) from app.skus s
                                  where s.group_id = g.id and s.active and app.sku_points(s) > 0),
                 'updatedAt', app.iso(g.updated_at)) order by g.sort_order, g.id), '[]')
               from app.product_groups g),
    'products', (select coalesce(jsonb_agg(
                   jsonb_strip_nulls(jsonb_build_object(
                     'id', s.id, 'groupId', s.group_id, 'series', nullif(s.series, ''),
                     'name', s.name, 'fullName', s.full_name, 'earnsPoints', s.earns_points,
                     'active', s.active, 'codesIssued', k.issued, 'codesUsed', k.used))
                   -- Present even when null.
                   || jsonb_build_object(
                     'points', s.points,
                     'effectivePoints', case when s.active and app.sku_points(s) > 0 then app.sku_points(s) end,
                     'mrp', s.mrp)
                   order by s.sort_order, s.id), '[]')
                 from app.skus s cross join lateral qr.code_counts(s.id) k
                 where s.group_id = v_group));
end $$;

-- ================================================================ housekeeping

-- Daily: keep tables bounded (ADR-0009 §12). As before, plus a year of the activity log.
create or replace function app.job_daily() returns void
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
  -- A year of admin actions (ADR-0011 §5).
  delete from app.admin_audit where at < app.clock() - interval '1 year';
end $$;

-- ================================================================ lock everything down

-- As in 20261128000009_api.sql: no API role can touch a table or call anything but public.api.
revoke all on all tables in schema app, qr from public, anon, authenticated;
revoke all on all functions in schema app, qr from public, anon, authenticated;
revoke all on function public.api(text, jsonb) from public, anon, authenticated;
grant execute on function public.api(text, jsonb) to anon, authenticated;

-- ================================================================ invoices for admins

-- Admins read claim invoices from the private invoices bucket through short-lived signed links
-- (ADR-0011 §3). Storage's policies run as the API role, so it may execute the two app functions
-- they call; the HTTP API still can't reach them, because the app schema isn't exposed.
-- Skipped where there is no Storage, like 20261128000010_storage.sql.
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;

  grant usage on schema app to authenticated;
  grant execute on function app.storage_upload_allowed(text) to authenticated;
  grant execute on function app.is_admin() to authenticated;

  create policy "pantan: admins read invoices" on storage.objects
    for select to authenticated
    using (bucket_id = 'invoices' and (select app.is_admin()));
end $$;
