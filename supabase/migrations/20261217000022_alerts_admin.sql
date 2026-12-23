-- ADR-0014 §3–§7: live in-app alerts, the sign-up details check, and the admin panel's changes
-- (pause/terminate, notes on paid claims, the alarm feed, transactions, dealers under a
-- distributor, and the QR batch On/Off switch with label data).
--
-- Every admin shape here is in supabase/CONTRACT-0014.md. As in 20261129000011_admin.sql: optional
-- fields are left out when empty, fields documented `| null` are always present, and lists are
-- keyset-paged 50 rows at a time.

-- ================================================================ limits

-- The app polls get_alerts_since every 15 seconds while it's in the foreground (ADR-0014 §4):
-- 240 calls an hour, up to 4,000 a day for that one operation. The per-user ceiling across all
-- operations rises to make room for it.
update app.settings set value = '8000',
  note = 'Calls per signed-in user per day (IST), all operations together; leaves room for the 15-second alerts poll (ADR-0014 §4)'
where key = 'user_per_day';

-- ================================================================ §4 live in-app alerts

-- New notifications for the banner: { items: Notification[] (newest first, at most 20),
-- serverTime, unreadCount }. `since` is the previous answer's serverTime; without it, items is
-- empty, so the first call only fetches the server's time. Rows from the 10 seconds before `since`
-- are included again (a request that started before the last poll may commit after it), so the
-- app keeps the ids it has shown and skips them. `since` older than a day counts as a day ago.
create function app.op_get_alerts_since(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_now timestamptz := app.clock();
  v_since timestamptz := app.arg_time(p_args, 'since');
begin
  return jsonb_build_object(
    'items', case when v_since is null then '[]'::jsonb else (
               select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]')
               from (select app.notification_json(n) as j, n.created_at, n.id
                     from app.notifications n
                     where n.uid = p_user.uid
                       and n.created_at > greatest(v_since, v_now - interval '1 day') - interval '10 seconds'
                       and n.created_at <= v_now
                     order by n.created_at desc, n.id desc
                     limit 20) x) end,
    'serverTime', app.iso(v_now),
    'unreadCount', (select count(*) from app.notifications n where n.uid = p_user.uid and not n.read));
end $$;

-- ================================================================ §5 sign-up details check

create function app.field_bad(p_reason text, p_message text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'reason', p_reason, 'message', p_message)
$$;

-- The details step's check, before any code is sent (ADR-0014 §5). Each field given is checked
-- with the register operations' own rules (app.assert_signup, app.arg_gstin):
--   { role?, mobile?, username?, email?, gstin? } →
--   { ok, fields: { <field>: { ok: true, value } | { ok: false, reason: INVALID | TAKEN, message } } }
-- Only the fields given are in `fields`. GSTIN is required for a distributor, optional otherwise.
-- Passwords never come here: Supabase Auth enforces at least 8 characters with a letter and a
-- digit (config.toml), and the app checks the same before sending.
create function app.op_check_signup_details(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_role text := nullif(upper(trim(coalesce(p_args ->> 'role', ''))), '');
  v_fields jsonb := '{}';
  v text;
begin
  if v_role is not null and v_role not in ('ELECTRICIAN', 'DEALER', 'DISTRIBUTOR') then
    perform app.fail('VALIDATION', 'Unknown role.', '{"field":"role"}');
  end if;
  if p_args ? 'mobile' then
    v := app.normalise_mobile(left(p_args ->> 'mobile', 40));
    v_fields := v_fields || jsonb_build_object('mobile', case
      when v !~ '^[6-9]\d{9}$' then app.field_bad('INVALID', 'Enter a valid 10-digit mobile number.')
      when exists (select 1 from app.profiles p where p.mobile = v)
        then app.field_bad('TAKEN', 'This mobile number is already registered.')
      else jsonb_build_object('ok', true, 'value', v) end);
  end if;
  if p_args ? 'username' then
    v := lower(trim(coalesce(left(p_args ->> 'username', 40), '')));
    v_fields := v_fields || jsonb_build_object('username', case
      when v !~ '^[a-z0-9._]{3,20}$'
        then app.field_bad('INVALID', 'Use 3–20 lower-case letters, numbers, dots or underscores.')
      when app.username_taken(v) then app.field_bad('TAKEN', 'This username is taken.')
      else jsonb_build_object('ok', true, 'value', v) end);
  end if;
  if p_args ? 'email' then
    v := lower(trim(coalesce(left(p_args ->> 'email', 300), '')));
    v_fields := v_fields || jsonb_build_object('email', case
      when not app.is_valid_email(v) then app.field_bad('INVALID', 'Enter a valid email.')
      when app.email_taken(v) then app.field_bad('TAKEN', 'This email is already registered.')
      else jsonb_build_object('ok', true, 'value', v) end);
  end if;
  if p_args ? 'gstin' then
    v := nullif(upper(trim(coalesce(left(p_args ->> 'gstin', 40), ''))), '');
    v_fields := v_fields || jsonb_build_object('gstin', case
      when v is null and v_role = 'DISTRIBUTOR' then app.field_bad('INVALID', 'Enter your GSTIN.')
      when v is null then jsonb_build_object('ok', true)
      when v !~ '^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
        then app.field_bad('INVALID', 'Enter a valid 15-character GSTIN.')
      else jsonb_build_object('ok', true, 'value', v) end);
  end if;
  return jsonb_build_object(
    'ok', not exists (select 1 from jsonb_each(v_fields) f where not (f.value ->> 'ok')::boolean),
    'fields', v_fields);
end $$;

-- ================================================================ §6 claims: optional notes

-- "Notes (optional)", up to 200 characters, replaces the required UTR. payment_ref stays for the
-- UTRs already recorded, and for a caller that still sends one.
alter table app.claims add column payment_notes text check (length(payment_notes) <= 200);

-- The alarm feed reads new claims by time.
create index claims_open_by_time on app.claims (created_at) where status in ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED');

-- As in 20261128000003_core.sql, plus `notes`.
create or replace function app.claim_json(c app.claims) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', c.id, 'points', c.points, 'amount', c.points * app.setting_int('point_value_inr'),
    'invoice', case when c.invoice_name is not null
                    then jsonb_build_object('name', c.invoice_name, 'mimeType', c.invoice_mime) end,
    'status', c.status, 'createdAt', app.iso(c.created_at),
    'reviewedAt', app.iso(c.reviewed_at), 'paidAt', app.iso(c.paid_at),
    'paymentRef', c.payment_ref, 'notes', c.payment_notes, 'rejectReason', c.reject_reason))
$$;

-- As in 20261129000011_admin.sql, plus `notes`.
create or replace function app.admin_claim_row(c app.claims) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', c.id, 'status', c.status, 'points', c.points,
    'amountInr', c.points * app.setting_int('point_value_inr'),
    'createdAt', app.iso(c.created_at), 'reviewedAt', app.iso(c.reviewed_at),
    'paidAt', app.iso(c.paid_at), 'paymentRef', nullif(c.payment_ref, ''),
    'notes', nullif(c.payment_notes, ''),
    'rejectReason', nullif(c.reject_reason, ''),
    'invoice', case when c.invoice_name is not null and c.invoice_mime is not null
                         and c.invoice_path is not null
                    then jsonb_build_object('name', c.invoice_name, 'mime', c.invoice_mime,
                                            'path', regexp_replace(c.invoice_path, '^invoices/', '')) end,
    'distributor', (select app.admin_party(p) || jsonb_build_object('gstin', p.gstin, 'bankLast4', p.bank_last4)
                    from app.profiles p where p.uid = c.distributor_uid)))
$$;

-- { id, notes?, paymentRef? }: both optional now. Notes up to 200 characters, a UTR up to 60.
create or replace function app.op_admin_pay_claim(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_notes text := app.arg_text(p_args, 'notes', 200, false);
  v_ref text := app.arg_text(p_args, 'paymentRef', 60, false);
  c app.claims;
begin
  c := app.transition_claim(app.admin_claim(p_args), 'PAY', app.clock(), p_payment_ref => v_ref);
  update app.claims set payment_notes = v_notes where id = c.id;
  c.payment_notes := v_notes;
  return app.claim_json(c);
end $$;

-- ================================================================ §6 the admin alarm

-- New items that need the admin, for the panel's 20-second alarm (ADR-0014 §6):
--   { items: AlertItem[] (newest first, at most 50), counts, serverTime }
-- Only items still waiting: claims SUBMITTED, applications and approval requests PENDING, disputes
-- DISPUTED. `since` works as in get_alerts_since: without it items is empty; the 10 seconds before
-- it are included again, so the panel skips ids it has shown; older than 7 days counts as 7 days.
create function app.op_admin_alerts_since(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_now timestamptz := app.clock();
  v_since timestamptz := app.arg_time(p_args, 'since');
  v_from timestamptz;
begin
  v_from := greatest(v_since, v_now - interval '7 days') - interval '10 seconds';
  return jsonb_build_object(
    'items', case when v_since is null then '[]'::jsonb else (
      select coalesce(jsonb_agg(x.j order by x.at desc, x.id desc), '[]')
      from (select u.id, u.at, jsonb_strip_nulls(jsonb_build_object(
                     'id', u.id, 'type', u.type, 'title', u.title, 'who', u.who, 'uid', u.uid,
                     'detail', u.detail, 'points', u.points, 'createdAt', app.iso(u.at))) as j
            from (select c.id, c.created_at as at, 'CLAIM' as type, 'New claim' as title,
                         app.display_name(p) || ' (' || p.public_id || ')' as who, p.uid,
                         app.inr(c.points) || ' to pay' as detail, c.points
                  from app.claims c join app.profiles p on p.uid = c.distributor_uid
                  where c.status = 'SUBMITTED' and c.created_at > v_from and c.created_at <= v_now
                  union all
                  select a.id, a.submitted_at, 'APPLICATION', 'New distributor application',
                         app.display_name(p) || ' (' || a.id || ')', p.uid,
                         nullif(p.city, ''), null::bigint
                  from app.distributor_applications a join app.profiles p on p.uid = a.uid
                  where a.status = 'PENDING' and a.submitted_at > v_from and a.submitted_at <= v_now
                  union all
                  select r.id, r.created_at, 'DEALER_REQUEST', 'Dealer awaiting approval',
                         app.display_name(d) || ' (' || d.public_id || ')', d.uid,
                         'Distributor: ' || app.display_name(s) || ' (' || s.public_id || ')', null::bigint
                  from app.dealer_requests r
                  join app.profiles d on d.uid = r.dealer_uid
                  join app.profiles s on s.uid = r.distributor_uid
                  where r.status = 'PENDING' and r.created_at > v_from and r.created_at <= v_now
                  union all
                  select r.id, r.created_at, 'ELECTRICIAN_REQUEST', 'Electrician awaiting approval',
                         e.name || ' (' || e.public_id || ')', e.uid,
                         'Dealer: ' || app.display_name(d) || ' (' || d.public_id || ')', null::bigint
                  from app.electrician_requests r
                  join app.profiles e on e.uid = r.electrician_uid
                  join app.profiles d on d.uid = r.dealer_uid
                  where r.status = 'PENDING' and r.created_at > v_from and r.created_at <= v_now
                  union all
                  select r.id, r.reported_at, 'DISPUTE', 'New dispute',
                         app.display_name(a) || ' (' || a.public_id || ')', a.uid,
                         'With ' || app.display_name(b) || ' (' || b.public_id || ') · ' || app.inr(r.points),
                         r.points
                  from app.redemptions r
                  join app.profiles a on a.uid = r.redeemer_uid
                  join app.profiles b on b.uid = r.receiver_uid
                  where r.state = 'DISPUTED' and r.reported_at > v_from and r.reported_at <= v_now) u
            order by u.at desc, u.id desc
            limit 50) x) end,
    'counts', jsonb_build_object(
      'claims', (select count(*) from app.claims c where c.status in ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED')),
      'applications', (select count(*) from app.distributor_applications a where a.status = 'PENDING'),
      'dealerRequests', (select count(*) from app.dealer_requests r where r.status = 'PENDING'),
      'electricianRequests', (select count(*) from app.electrician_requests r where r.status = 'PENDING'),
      'disputes', (select count(*) from app.redemptions r where r.state = 'DISPUTED')),
    'serverTime', app.iso(v_now));
end $$;

-- ================================================================ §6 transactions

create index ledger_by_time on app.ledger (created_at desc, id desc);

-- Every points movement, newest first, 50 a page (ADR-0014 §6). The ledger's rows, each with its
-- user and a `kind`:
--   PRODUCT_SCAN        an electrician's product-code credit (SCAN_CREDIT)
--   BOX_SCAN            a dealer's box-code credit (SCAN_CREDIT from a box code)
--   CASH_REDEMPTION     either side of a redemption (REDEEM_DEBIT, REDEEM_CREDIT, RETURN)
--   DISPUTE_RESOLUTION  either side of a redemption Pantan resolved (RESOLVED_*)
--   CLAIM               a distributor's claim to Pantan (CLAIM_DEBIT, CLAIM_RETURN)
--   BONUS               a campaign bonus
-- A receiver's struck memo of a cancelled request (REDEEM_CANCELLED) moves nothing, so it's left
-- out. Filters: type (a kind), role, from ≤ createdAt < to (ISO date-times), and search (up to 60
-- characters: the user's name, business name, username, public ID or mobile, or the reference,
-- e.g. RD-12345, CL-0937 or a PAN- code; % and _ match only themselves).
create function app.op_admin_list_transactions(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_kind text := nullif(upper(trim(coalesce(p_args ->> 'type', ''))), '');
  v_role text := nullif(upper(trim(coalesce(p_args ->> 'role', ''))), '');
  v_from timestamptz := app.arg_time(p_args, 'from');
  v_to timestamptz := app.arg_time(p_args, 'to');
  v_search text := app.arg_text(p_args, 'search', 60, false);
  v_like text;
  v_types text[];
  cur record;
  v_rows app.page_row[];
begin
  if v_kind is not null
     and v_kind not in ('PRODUCT_SCAN', 'BOX_SCAN', 'CASH_REDEMPTION', 'DISPUTE_RESOLUTION', 'CLAIM', 'BONUS') then
    perform app.fail('VALIDATION', 'Unknown type.', '{"field":"type"}');
  end if;
  if v_role is not null and v_role not in ('ELECTRICIAN', 'DEALER', 'DISTRIBUTOR') then
    perform app.fail('VALIDATION', 'Unknown role.', '{"field":"role"}');
  end if;
  v_types := case
    when v_kind in ('PRODUCT_SCAN', 'BOX_SCAN') then array['SCAN_CREDIT']
    when v_kind in ('CASH_REDEMPTION', 'DISPUTE_RESOLUTION') then array['REDEEM_DEBIT', 'REDEEM_CREDIT', 'RETURN']
    when v_kind = 'CLAIM' then array['CLAIM_DEBIT', 'CLAIM_RETURN']
    when v_kind = 'BONUS' then array['BONUS']
    else array['SCAN_CREDIT', 'BONUS', 'REDEEM_DEBIT', 'REDEEM_CREDIT', 'RETURN', 'CLAIM_DEBIT', 'CLAIM_RETURN'] end;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  select * into cur from app.arg_cursor(p_args, '[A-Za-z0-9_.-]{1,120}');
  select array_agg(row(x.j, x.created_at, x.id)::app.page_row order by x.created_at desc, x.id desc)
  into v_rows
  from (select t.created_at, t.id,
               jsonb_strip_nulls(jsonb_build_object(
                 'id', t.id, 'kind', t.kind, 'type', t.type, 'points', t.points, 'title', t.title,
                 'subtitle', t.subtitle, 'status', t.status, 'struck', t.struck,
                 'createdAt', app.iso(t.created_at), 'refType', t.ref_type, 'refId', t.ref_id))
               || jsonb_build_object('user', app.admin_party(t.who)) as j
        from (select l.id, l.type, l.points, l.title, l.subtitle, l.status, l.struck, l.ref_type,
                     l.ref_id, l.created_at, p as who,
                     case
                       when l.type = 'SCAN_CREDIT' and left(l.id, 8) = 'led_box_' then 'BOX_SCAN'
                       when l.type = 'SCAN_CREDIT' then 'PRODUCT_SCAN'
                       when l.type = 'BONUS' then 'BONUS'
                       when l.type in ('CLAIM_DEBIT', 'CLAIM_RETURN') then 'CLAIM'
                       when r.state in ('RESOLVED_RECEIVER', 'RESOLVED_REDEEMER') then 'DISPUTE_RESOLUTION'
                       else 'CASH_REDEMPTION' end as kind
              from app.ledger l
              join app.profiles p on p.uid = l.uid
              left join app.redemptions r on l.ref_type = 'REDEMPTION' and r.id = l.ref_id
              where l.type = any (v_types)
                and (v_role is null or p.role = v_role)
                and (v_from is null or l.created_at >= v_from)
                and (v_to is null or l.created_at < v_to)
                and (v_like is null or p.name ilike v_like or p.business_name ilike v_like
                     or p.username ilike v_like or p.public_id ilike v_like or p.mobile ilike v_like
                     or l.ref_id ilike v_like)
                and (cur.c_at is null or (l.created_at, l.id) < (cur.c_at, cur.c_id))) t
        where v_kind is null or t.kind = v_kind
        order by t.created_at desc, t.id desc
        limit 51) x;
  return app.page_json(v_rows);
end $$;

-- ================================================================ §3, §6 users

-- A distributor's dealers, for the Users list's count and his page.
create index profiles_by_distributor on app.profiles (linked_distributor_uid) where linked_distributor_uid is not null;

-- UserRow, as in 20261129000011_admin.sql, plus `pausedFrom` (while paused), `statusChangedAt`
-- (when an admin last paused, resumed or closed the account) and, for a distributor,
-- `dealerCount`: his approved dealers (ACTIVE or paused; not those awaiting him, nor closed ones).
create or replace function app.admin_user_row(p app.profiles) returns jsonb
language sql stable set search_path = '' as $$
  select app.admin_party(p) || jsonb_strip_nulls(jsonb_build_object(
    'status', p.status, 'username', p.username, 'email', nullif(p.email, ''), 'state', p.state,
    'createdAt', app.iso(p.created_at), 'wallet', app.admin_wallet(p.uid),
    'pausedFrom', case when p.status = 'BLOCKED' then coalesce(p.paused_from, 'ACTIVE') end,
    'statusChangedAt', app.iso(p.status_changed_at),
    'dealerCount', case when p.role = 'DISTRIBUTOR'
                        then (select count(*) from app.profiles d
                              where d.linked_distributor_uid = p.uid and d.role = 'DEALER'
                                and d.status in ('ACTIVE', 'BLOCKED')) end))
$$;

-- As in 20261129000011_admin.sql; `status` may now also be TERMINATED.
create or replace function app.op_admin_list_users(p_user app.profiles, p_args jsonb) returns jsonb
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
  if v_status is not null and v_status not in ('ACTIVE', 'PENDING_APPROVAL', 'BLOCKED', 'TERMINATED') then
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

-- UserDetail, as in 20261129000011_admin.sql, plus:
-- - `openItems`: what carries on under its own rules if he's paused or closed (ADR-0014 §3);
-- - `statusHistory`: the latest 20 pauses, resumes and closures, newest first;
-- - `dealers` (distributors only): every dealer linked to him, any status, by shop name (up to 200);
-- - `notes` on claims.
create or replace function app.op_admin_get_user(p_user app.profiles, p_args jsonb) returns jsonb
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
    'openItems', jsonb_build_object(
      'redemptionsAsRedeemer', (select count(*) from app.redemptions r where r.redeemer_uid = p.uid
                                and r.state in ('HELD', 'CASH_GIVEN', 'CANCELLED_RETURNING')),
      'redemptionsAsReceiver', (select count(*) from app.redemptions r where r.receiver_uid = p.uid
                                and r.state in ('HELD', 'CASH_GIVEN', 'CANCELLED_RETURNING')),
      'claims', (select count(*) from app.claims c where c.distributor_uid = p.uid
                 and c.status in ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED')),
      'disputes', (select count(*) from app.redemptions r where p.uid in (r.redeemer_uid, r.receiver_uid)
                   and r.state = 'DISPUTED'),
      'requests', (select count(*) from app.electrician_requests r where p.uid in (r.electrician_uid, r.dealer_uid)
                   and r.status = 'PENDING')
                  + (select count(*) from app.dealer_requests r where p.uid in (r.dealer_uid, r.distributor_uid)
                     and r.status = 'PENDING')),
    'statusHistory', (select coalesce(jsonb_agg(x.j order by x.at desc, x.id desc), '[]')
                      from (select jsonb_strip_nulls(jsonb_build_object(
                                     'at', app.iso(e.at), 'action', e.action, 'fromStatus', e.from_status,
                                     'toStatus', e.to_status, 'reason', e.reason,
                                     'by', coalesce(e.admin_email, 'admin'))) as j, e.at, e.id
                            from app.user_status_events e where e.uid = p.uid
                            order by e.at desc, e.id desc limit 20) x),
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
                              'paymentRef', nullif(c.payment_ref, ''),
                              'notes', nullif(c.payment_notes, ''))) as j, c.created_at, c.id
                     from app.claims c where c.distributor_uid = p.uid
                     order by c.created_at desc, c.id desc limit 20) x),
    'scans', qr.codes_scanned_by(p.uid))
    || case when p.role = 'DISTRIBUTOR' then jsonb_build_object(
         'dealers', (select coalesce(jsonb_agg(x.j order by x.shop, x.uid), '[]')
                     from (select jsonb_strip_nulls(jsonb_build_object(
                                    'uid', d.uid, 'publicId', d.public_id, 'name', d.name,
                                    'businessName', nullif(d.business_name, ''), 'mobile', d.mobile,
                                    'city', d.city, 'status', d.status,
                                    'available', coalesce(w.available, 0))) as j,
                                  lower(coalesce(d.business_name, d.name)) as shop, d.uid
                           from app.profiles d left join app.wallets w on w.uid = d.uid
                           where d.linked_distributor_uid = p.uid and d.role = 'DEALER'
                           order by lower(coalesce(d.business_name, d.name)), d.uid
                           limit 200) x))
       else '{}'::jsonb end;
end $$;

-- ================================================================ §3 pause, resume, terminate

-- { uid, action: PAUSE | RESUME | TERMINATE, reason, confirm } → UserDetail (as admin_get_user).
-- - PAUSE (reason required): ACTIVE or PENDING_APPROVAL → BLOCKED, remembering which.
-- - RESUME (reason optional): BLOCKED → what he was before.
-- - TERMINATE (reason required; `confirm` must be his public ID, as typed in the panel): any
--   status → TERMINATED, for good. His own pending approval requests are cancelled, requests
--   waiting on him are rejected (so those people can choose someone else, and are told), and a
--   pending distributor application is rejected.
-- Repeating the action he's already in is harmless. A closed account can't be paused or resumed,
-- and admin accounts are refused. Open redemptions, claims and disputes carry on under their own
-- rules. Every change is kept in app.user_status_events; the call itself is in app.admin_audit.
create function app.op_admin_set_user_status(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_uid text := lower(trim(coalesce(p_args ->> 'uid', '')));
  v_action text := upper(trim(coalesce(p_args ->> 'action', '')));
  v_reason text := app.arg_text(p_args, 'reason', 300, false);
  v_by text := left(coalesce(auth.jwt() ->> 'email', 'admin'), 254);
  v_now timestamptz := app.clock();
  p app.profiles;
  v_to text;
  er app.electrician_requests;
  dr app.dealer_requests;
begin
  if v_action not in ('PAUSE', 'RESUME', 'TERMINATE') then
    perform app.fail('VALIDATION', 'Pause, resume or terminate?', '{"field":"action"}');
  end if;
  if v_uid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into p from app.profiles where uid = v_uid::uuid for update;
  end if;
  if p.uid is null then
    perform app.fail('NOT_FOUND', 'User not found.');
  end if;
  if exists (select 1 from auth.users u
             where u.id = p.uid and coalesce(u.raw_app_meta_data ->> 'role', '') = 'admin') then
    perform app.fail('INVALID_STATE', 'Admin accounts can''t be paused or closed here.', '{"reason":"ADMIN"}');
  end if;
  if v_action <> 'RESUME' and v_reason is null then
    perform app.fail('VALIDATION', 'Give a reason.', '{"field":"reason"}');
  end if;
  if p.status = 'TERMINATED' and v_action <> 'TERMINATE' then
    perform app.fail('INVALID_STATE', 'This account is closed, and that can''t be undone.',
                     '{"state":"TERMINATED"}');
  end if;
  if (v_action = 'PAUSE' and p.status = 'BLOCKED') or (v_action = 'RESUME' and p.status <> 'BLOCKED')
     or (v_action = 'TERMINATE' and p.status = 'TERMINATED') then
    return app.op_admin_get_user(p_user, jsonb_build_object('uid', p.uid));
  end if;

  case v_action
    when 'PAUSE' then
      v_to := 'BLOCKED';
      update app.profiles set status = 'BLOCKED', paused_from = p.status, status_changed_at = v_now
      where uid = p.uid;
    when 'RESUME' then
      v_to := coalesce(p.paused_from, 'ACTIVE');
      update app.profiles set status = v_to, paused_from = null, status_changed_at = v_now
      where uid = p.uid;
    else
      if upper(trim(coalesce(p_args ->> 'confirm', ''))) is distinct from upper(p.public_id) then
        perform app.fail('VALIDATION', 'Type ' || p.public_id || ' to confirm.', '{"field":"confirm"}');
      end if;
      v_to := 'TERMINATED';
      update app.profiles set status = 'TERMINATED', paused_from = null, status_changed_at = v_now
      where uid = p.uid;
      -- What he was waiting for.
      update app.electrician_requests set status = 'CANCELLED', decided_at = v_now, decided_by = v_by
      where electrician_uid = p.uid and status = 'PENDING';
      update app.dealer_requests set status = 'CANCELLED', decided_at = v_now, decided_by = v_by
      where dealer_uid = p.uid and status = 'PENDING';
      update app.distributor_applications
      set status = 'REJECTED', reviewed_at = v_now, reviewed_by = v_by, reject_reason = 'Account closed.'
      where uid = p.uid and status = 'PENDING';
      -- Who was waiting for him.
      for er in select * from app.electrician_requests where dealer_uid = p.uid and status = 'PENDING' for update loop
        perform app.decide_electrician_request(er, false, 'This dealer''s account was closed.', v_by);
      end loop;
      for dr in select * from app.dealer_requests where distributor_uid = p.uid and status = 'PENDING' for update loop
        perform app.decide_dealer_request(dr, false, 'This distributor''s account was closed.', v_by);
      end loop;
  end case;
  insert into app.user_status_events (uid, at, action, from_status, to_status, reason, admin_email)
  values (p.uid, v_now, v_action, p.status, v_to, v_reason, v_by);
  -- A separate statement, so the stable function sees the changes above.
  return app.op_admin_get_user(p_user, jsonb_build_object('uid', p.uid));
end $$;

-- ================================================================ the dashboard

-- As in 20261201000016_dealer_approval.sql, plus:
-- - `dealerRequestsPending`: dealers waiting for their distributor;
-- - TERMINATED in `users` (after BLOCKED);
-- - `redemptionsHeld` counts CASH_GIVEN too: those points are still on hold.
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
                                                 array_position(array['ACTIVE', 'PENDING_APPROVAL', 'BLOCKED', 'TERMINATED'], x.status)), '[]')
              from (select p.role, p.status, count(*) as n from app.profiles p
                    where not exists (select 1 from app.distributor_applications a
                                      where a.uid = p.uid and a.status = 'REJECTED')
                    group by p.role, p.status) x),
    'applicationsPending', (select count(*) from app.distributor_applications a where a.status = 'PENDING'),
    'electricianRequestsPending', (select count(*) from app.electrician_requests r where r.status = 'PENDING'),
    'dealerRequestsPending', (select count(*) from app.dealer_requests r where r.status = 'PENDING'),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('status', x.status, 'count', x.n, 'points', x.pts)
                                         order by array_position(array['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PAID', 'REJECTED'], x.status)), '[]')
               from (select c.status, count(*) as n, sum(c.points) as pts from app.claims c group by c.status) x),
    'disputesOpen', (select count(*) from app.redemptions r where r.state = 'DISPUTED'),
    'redemptionsHeld', (select jsonb_build_object('count', count(*), 'points', coalesce(sum(r.points), 0))
                        from app.redemptions r where r.state in ('HELD', 'CASH_GIVEN')),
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

-- ================================================================ §7 QR batches

-- What a printed label shows for one kind of code (ADR-0014 §7): who scans it and the points it
-- earns now. `points` is null when that kind doesn't earn (not set, 0, or the product is out of the
-- programme or inactive); `caption` is then just the audience.
create function app.label_kind(p_kind text, p_points integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'kind', p_kind,
    'audience', case when p_kind = 'BOX' then 'DEALER' else 'ELECTRICIAN' end,
    'audienceLabel', case when p_kind = 'BOX' then 'Dealer' else 'Electrician' end,
    'points', case when p_points > 0 then p_points end,
    'caption', case when p_kind = 'BOX' then 'Dealer' else 'Electrician' end
               || case when p_points > 0 then ' / ' || p_points || ' pts' else '' end)
$$;

-- BatchDetail: the QR module's batch (batchId, productId, firstSerial, count, voided, codes,
-- boxCodes) plus `active` (= not voided: the On/Off switch), the product's name and series, and
-- `label`: per kind of code, what its printed label shows under the QR. Each label reads, top to
-- bottom: label.productCode (P-101), the QR, label.product.caption ("Electrician / 25 pts") or
-- label.box.caption ("Dealer / 10 pts"), and the code itself (PAN-…).
create function app.batch_detail(v jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select v || jsonb_build_object('active', not (v ->> 'voided')::boolean, 'productName', s.name)
           || jsonb_strip_nulls(jsonb_build_object('series', nullif(s.series, '')))
           || jsonb_build_object('label', jsonb_build_object(
                'productCode', s.id,
                'product', app.label_kind('PRODUCT', case when s.active then app.sku_points(s) end),
                'box', app.label_kind('BOX', case when s.active then app.sku_dealer_points(s) end)))
  from app.skus s where s.id = v ->> 'productId'
$$;

create or replace function app.op_admin_generate_qr_batch(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  return app.batch_detail(qr.issue_batch(upper(trim(coalesce(p_args ->> 'productId', ''))),
                                         app.arg_int(p_args, 'count', 1, 2000)::integer,
                                         coalesce(auth.jwt() ->> 'email', 'admin')));
end $$;

create or replace function app.op_admin_get_qr_batch(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v jsonb := qr.batch_json(upper(trim(coalesce(p_args ->> 'batchId', ''))));
begin
  if v is null then
    perform app.fail('NOT_FOUND', 'Batch not found.');
  end if;
  return app.batch_detail(v);
end $$;

-- Kept as "Off" for the panel already deployed.
create or replace function app.op_admin_void_qr_batch(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v jsonb := qr.void_batch(coalesce(p_args ->> 'batchId', ''));
begin
  return app.batch_detail(qr.batch_json(v ->> 'batchId'));
end $$;

-- { batchId, active } → BatchDetail. Off: the batch's codes don't scan; On: they scan again. Codes
-- already scanned stay scanned.
create function app.op_admin_set_qr_batch_active(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_active boolean := app.arg_bool(p_args, 'active');
begin
  return app.batch_detail(qr.set_batch_active(coalesce(p_args ->> 'batchId', ''), v_active));
end $$;

-- As in 20261201000017_customisation.sql, plus `active` (= not voided).
create or replace function app.op_admin_list_qr_batches(p_user app.profiles, p_args jsonb) returns jsonb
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
             'voided', b.voided_at is not null, 'voidedAt', app.iso(b.voided_at),
             'active', b.voided_at is null, 'used', b.used, 'boxUsed', b.box_used)),
           b.created_at, b.batch_id)::app.page_row
         order by b.created_at desc, b.batch_id desc)
  into v_rows
  from qr.list_batches(v_sku, cur.c_at, cur.c_id, 51) b
  join app.skus s on s.id = b.product_id;
  return app.page_json(v_rows);
end $$;

-- ================================================================ limits

insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  -- Any signed-in user, guests included: polled every 15 seconds in the foreground.
  ('get_alerts_since',          'guest', null, 8,  4000, null, null, false),
  -- Before sign-in: tight, because it tells whether a mobile, username or email is registered.
  ('check_signup_details',      'anon',  null, 10, 60,   null, null, false),
  -- Polled every 20 seconds by the panel.
  ('admin_alerts_since',        'admin', null, 6,  5000, null, null, false),
  ('admin_list_transactions',   'admin', null, 60, 3000, null, null, false),
  ('admin_set_user_status',     'admin', null, 30, 500,  null, null, true),
  ('admin_set_qr_batch_active', 'admin', null, 10, 200,  null, null, true);

-- ================================================================ lock everything down

-- As in 20261201000017_customisation.sql: no API role can touch a table or call anything but
-- public.api, except the two checks Storage's policies call.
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

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;
  grant usage on schema app to authenticated;
  grant execute on function app.storage_upload_allowed(text) to authenticated;
  grant execute on function app.is_admin() to authenticated;
end $$;
