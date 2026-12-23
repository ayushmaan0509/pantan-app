-- ADR-0021: an electrician's ID starts with EL-, like a dealer's DL- and a distributor's DS-.
--
--   - Sign-up generates EL-1xxxx (was PAN-1xxxx).
--   - Every existing electrician keeps his digits: PAN-10245 becomes EL-10245. The ID inside the
--     notifications he and his dealer already have ("Nabil (PAN-10245) wants to join…"), and in
--     any push still waiting to be sent, changes with it. app.admin_audit keeps what was true then.
--   - app.normalise_code reads EL-12345, and an old PAN-12345 (five digits, never a product
--     code, which is PAN-XXXX-XXXX-XXXX), as EL-12345.
--   - The admin's user and transaction searches find EL-10245 from "PAN-10245" too, so old notes
--     and screenshots still work.
--
-- Product and box codes (PAN-XXXX-XXXX-XXXX) don't change. No new operation, so no new
-- app.api_ops row; public.api is unchanged.

-- ================================================================ reading an ID

-- As in 20261128000001_foundation.sql, plus electrician IDs. A product code is checked first: it
-- has twelve characters after PAN-, an electrician's ID has five digits.
create or replace function app.normalise_code(p_raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  s text := upper(regexp_replace(coalesce(p_raw, ''), '\s+', '', 'g'));
  m text[];
begin
  m := regexp_match(s, '^PAN-?([0-9A-Z]{4})-?([0-9A-Z]{4})-?([0-9A-Z]{4})$');
  if m is not null then
    return 'PAN-' || translate(m[1] || '-' || m[2] || '-' || m[3], 'ILO', '110');
  end if;
  m := regexp_match(s, '^(DL|DS)-?(\d{4})$');
  if m is not null then
    return m[1] || '-' || m[2];
  end if;
  m := regexp_match(s, '^(EL|PAN)-?(\d{5})$');
  if m is not null then
    return 'EL-' || m[2];
  end if;
  return s;
end $$;

-- For a search typed as an old electrician ID, "PAN-10245" or the start of one ("pan-102"): a
-- pattern for the EL- IDs it means, else null. Only digits after PAN-, so a product code's start
-- ("PAN-7100-…") never becomes an electrician search; callers still search the text as typed too.
create function app.electrician_id_like(p_search text) returns text
language sql immutable set search_path = '' as $$
  select '%EL-' || (regexp_match(upper(trim(coalesce(p_search, ''))), '^PAN-?(\d{1,5})$'))[1] || '%'
$$;

-- ================================================================ sign-up

-- As in 20261201000016_dealer_approval.sql, except that the ID is EL-1xxxx.
create or replace function app.op_register_electrician(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.signup := app.assert_signup(p_args);
  p app.profiles := app.new_profile('ELECTRICIAN', s);
  v_dealer app.profiles;
begin
  p.public_id := app.unique_id('EL-1', 4, 'app.profiles', 'public_id');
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

-- ================================================================ existing electricians

-- Same digits, new prefix. EL- IDs didn't exist before this migration, so none can collide.
update app.profiles
set public_id = 'EL-' || substr(public_id, 5)
where role = 'ELECTRICIAN' and public_id like 'PAN-%';

-- The ID as already written into notification text. Five digits then a word end: a product code
-- (PAN- then four characters and a dash) never matches.
update app.notifications
set body = regexp_replace(body, '\mPAN-(\d{5})\M', 'EL-\1', 'g')
where body ~ '\mPAN-\d{5}\M';

update app.push_outbox
set body = regexp_replace(body, '\mPAN-(\d{5})\M', 'EL-\1', 'g')
where body ~ '\mPAN-\d{5}\M';

-- ================================================================ admin searches

-- As in 20261217000022_alerts_admin.sql, except that a search for an old ID ("PAN-10245") also
-- finds the electrician's EL- ID.
create or replace function app.op_admin_list_transactions(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_kind text := nullif(upper(trim(coalesce(p_args ->> 'type', ''))), '');
  v_role text := nullif(upper(trim(coalesce(p_args ->> 'role', ''))), '');
  v_from timestamptz := app.arg_time(p_args, 'from');
  v_to timestamptz := app.arg_time(p_args, 'to');
  v_search text := app.arg_text(p_args, 'search', 60, false);
  v_like text;
  v_el_like text := app.electrician_id_like(v_search);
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
                     or l.ref_id ilike v_like
                     or (v_el_like is not null and p.role = 'ELECTRICIAN' and p.public_id ilike v_el_like))
                and (cur.c_at is null or (l.created_at, l.id) < (cur.c_at, cur.c_id))) t
        where v_kind is null or t.kind = v_kind
        order by t.created_at desc, t.id desc
        limit 51) x;
  return app.page_json(v_rows);
end $$;

-- As in 20261217000022_alerts_admin.sql, except that a search for an old ID ("PAN-10245") also
-- finds the electrician's EL- ID.
create or replace function app.op_admin_list_users(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_role text := nullif(p_args ->> 'role', '');
  v_status text := nullif(p_args ->> 'status', '');
  v_search text := app.arg_text(p_args, 'search', 60, false);
  v_like text;
  v_el_like text := app.electrician_id_like(v_search);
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
               or p.email ilike v_like
               or (v_el_like is not null and p.role = 'ELECTRICIAN' and p.public_id ilike v_el_like))
          and (cur.c_at is null or (p.created_at, p.uid) < (cur.c_at, v_after))
        order by p.created_at desc, p.uid desc
        limit 51) x;
  return app.page_json(v_rows);
end $$;

-- ================================================================ lock everything down

-- As in 20261223000028_banner_roles.sql: no API role can touch a table or call anything but
-- public.api, except the two checks Storage's policies call. The two svc_push_* functions are for
-- the Edge Function (service role) only.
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
