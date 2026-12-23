-- ADR-0019: the admin edits Terms & Conditions, the Privacy Policy, the FAQs and the Help & Support
-- contact details from the panel's Content page. Same pattern as banners and PDFs (ADR-0012).
--
-- Everything stays in app.content, which the app already reads:
--   - block 'terms' / 'privacy': get_content. The admin's text is kept as `body` (the simple format:
--     blank lines between paragraphs, "# " headings, "- " bullets) and also split into the
--     { heading, body } `sections` that app versions before ADR-0019 render.
--   - block 'support': get_content('support') gains `support: { phone, hours, email, whatsapp }`
--     (null hides that row). Apps before ADR-0019 don't read it and keep their bundled number.
--   - kind 'faq': get_faqs, unchanged.
--
-- Shapes and errors are in supabase/CONTRACT-0019.md.

-- ================================================================ starting support details

-- The app's current placeholders (apps/mobile/src/config/app.ts), only where nothing is there yet.
-- They stay marked as sample text until the admin saves real ones.
insert into app.content (kind, id, sort_order, data) values
  ('block', 'support', 5, jsonb_build_object(
     'key', 'support', 'title', 'Help & Support', 'isSample', true,
     'support', jsonb_build_object('phone', '1800-XXX-XXXX', 'hours', 'Mon–Sat, 9 AM – 7 PM', 'email', null, 'whatsapp', null),
     'sections', jsonb_build_array(
       jsonb_build_object('heading', 'Call Support', 'body', '1800-XXX-XXXX · Toll free', 'url', 'tel:1800-XXX-XXXX'),
       jsonb_build_object('heading', 'Support hours', 'body', 'Support hours: Mon–Sat, 9 AM – 7 PM'))))
on conflict (kind, id) do nothing;

update app.content
set data = data || jsonb_build_object('support', jsonb_build_object(
  'phone', '1800-XXX-XXXX', 'hours', 'Mon–Sat, 9 AM – 7 PM', 'email', null, 'whatsapp', null))
where kind = 'block' and id = 'support' and not data ? 'support';

-- ================================================================ shared pieces

-- One { heading?, body } section, or none when both are empty.
create function app.text_section(p_heading text, p_lines text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_heading is null and b = '' then '[]'::jsonb
              else jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('heading', p_heading, 'body', b))) end
  from (select regexp_replace(coalesce(array_to_string(p_lines, E'\n'), ''), '^\s+|\s+$', '', 'g') as b) t
$$;

-- The admin's text split into the sections older apps render: a line "# X" starts a section headed
-- X; every other line (paragraphs, "- " bullets) is that section's body, as written.
create function app.text_sections(p_body text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_line text;
  v_heading text;
  v_lines text[] := '{}';
  v_out jsonb := '[]';
begin
  foreach v_line in array string_to_array(coalesce(p_body, ''), E'\n') loop
    if v_line like '# %' then
      v_out := v_out || app.text_section(v_heading, v_lines);
      v_heading := nullif(trim(substr(v_line, 2)), '');
      v_lines := '{}';
    else
      v_lines := v_lines || v_line;
    end if;
  end loop;
  return v_out || app.text_section(v_heading, v_lines);
end $$;

-- The reverse, for text saved before ADR-0019 (sections only): "# heading", a blank line, the body.
create function app.sections_text(p_sections jsonb) returns text
language sql immutable set search_path = '' as $$
  select string_agg(
           case when coalesce(s ->> 'heading', '') <> '' then '# ' || (s ->> 'heading') ||
                  case when coalesce(s ->> 'body', '') <> '' then E'\n\n' else '' end
                else '' end || coalesce(s ->> 'body', ''),
           E'\n\n' order by n)
  from jsonb_array_elements(case when jsonb_typeof(p_sections) = 'array' then p_sections else '[]' end)
       with ordinality as e(s, n)
$$;

-- Line breaks as \n only.
create function app.unix_lines(p_text text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(p_text, '\r\n?', E'\n', 'g')
$$;

-- Today's date as the app shows "Last updated", e.g. "21 Dec 2026" (India time).
create function app.legal_date(p_at timestamptz) returns text
language sql stable set search_path = '' as $$
  select to_char(p_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY')
$$;

-- The panel's LegalText for 'terms' or 'privacy'. Text saved before ADR-0019 is rebuilt from its
-- sections; with no row at all, the app shows its bundled sample, so isSample is true.
create function app.admin_legal_json(p_key text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'body', coalesce(d ->> 'body', app.sections_text(d -> 'sections'), ''),
    'lastUpdated', d ->> 'lastUpdated',
    'updatedAt', d ->> 'updatedAt',
    'isSample', coalesce((d ->> 'isSample')::boolean, d is null))
  from (select (select data from app.content where kind = 'block' and id = p_key) as d) t
$$;

-- The panel's SupportDetails.
create function app.admin_support_json() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'phone', d #>> '{support,phone}', 'hours', d #>> '{support,hours}',
    'email', d #>> '{support,email}', 'whatsapp', d #>> '{support,whatsapp}',
    'isSample', coalesce((d ->> 'isSample')::boolean, d is null))
  from (select (select data from app.content where kind = 'block' and id = 'support') as d) t
$$;

-- The FAQs as the panel's FaqItem[], in the app's order.
create function app.admin_faqs_json() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'question', data ->> 'q', 'answer', data ->> 'a')
                            order by sort_order, id), '[]')
  from app.content where kind = 'faq'
$$;

-- One optional contact field: missing, null or blank is null (the app hides that row).
-- p_kind: 'phone' (also WhatsApp), 'email' or 'hours'.
create function app.arg_contact(p_args jsonb, p_key text, p_kind text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text;
begin
  if jsonb_typeof(p_args -> p_key) is null or jsonb_typeof(p_args -> p_key) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_args -> p_key) <> 'string' then
    v := p_args ->> p_key;
  else
    v := nullif(trim(p_args ->> p_key), '');
    if v is null then
      return null;
    end if;
  end if;
  if p_kind = 'phone' then
    if jsonb_typeof(p_args -> p_key) <> 'string' or v !~ '^[0-9 +-]{6,20}$' then
      perform app.fail('VALIDATION', 'Use 6 to 20 characters: digits, spaces, + and - only.',
                       jsonb_build_object('field', p_key, 'min', 6, 'max', 20));
    end if;
  elsif p_kind = 'email' then
    if jsonb_typeof(p_args -> p_key) <> 'string' or length(v) > 254 or v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      perform app.fail('VALIDATION', 'Enter a valid email address.', jsonb_build_object('field', p_key));
    end if;
  else
    if jsonb_typeof(p_args -> p_key) <> 'string' or length(v) > 60 then
      perform app.fail('VALIDATION', 'Use at most 60 characters.', jsonb_build_object('field', p_key, 'max', 60));
    end if;
  end if;
  return v;
end $$;

-- A wa.me link: the number's digits, with India's 91 in front of a 10-digit number.
create function app.whatsapp_url(p_number text) returns text
language sql immutable set search_path = '' as $$
  select 'https://wa.me/' || case when length(d) = 10 then '91' || d else d end
  from (select regexp_replace(p_number, '[^0-9]', '', 'g') as d) t
$$;

-- ================================================================ admin ops

-- Args: none. Returns { terms: LegalText, privacy: LegalText, support: SupportDetails }.
create function app.op_admin_get_content(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'terms', app.admin_legal_json('terms'),
    'privacy', app.admin_legal_json('privacy'),
    'support', app.admin_support_json())
$$;

-- { key: 'terms' | 'privacy', body } replaces that text (1–50,000 characters after trimming) and
-- sets "Last updated" to today. Returns the LegalText.
create function app.op_admin_set_content(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_key text := lower(trim(coalesce(p_args ->> 'key', '')));
  v_body text;
  v_old jsonb;
  v_now timestamptz := app.clock();
begin
  if v_key not in ('terms', 'privacy') then
    perform app.fail('VALIDATION', 'Choose Terms & Conditions or Privacy Policy.', '{"field":"key"}');
  end if;
  if jsonb_typeof(p_args -> 'body') is distinct from 'string' then
    perform app.fail('VALIDATION', 'Enter the text.', '{"field":"body"}');
  end if;
  v_body := regexp_replace(app.unix_lines(p_args ->> 'body'), '^\s+|\s+$', '', 'g');
  if v_body = '' then
    perform app.fail('VALIDATION', 'Enter the text.', '{"field":"body"}');
  end if;
  if length(v_body) > 50000 then
    perform app.fail('VALIDATION', 'Use at most 50,000 characters.', '{"field":"body","max":50000}');
  end if;

  select data into v_old from app.content where kind = 'block' and id = v_key for update;
  insert into app.content (kind, id, sort_order, data)
  values ('block', v_key, case v_key when 'privacy' then 2 else 3 end, jsonb_build_object(
    'key', v_key,
    'title', coalesce(v_old ->> 'title', case v_key when 'terms' then 'Terms & Conditions' else 'Privacy Policy' end),
    'lastUpdated', app.legal_date(v_now),
    'updatedAt', app.iso(v_now),
    'isSample', false,
    'body', v_body,
    'sections', app.text_sections(v_body)))
  on conflict (kind, id) do update set data = excluded.data;
  return app.admin_legal_json(v_key);
end $$;

-- { phone?, hours?, email?, whatsapp? }: replaces all four; a missing, null or blank field is
-- cleared, which hides that row in the app. Returns SupportDetails.
create function app.op_admin_set_support(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_phone text := app.arg_contact(p_args, 'phone', 'phone');
  v_hours text := app.arg_contact(p_args, 'hours', 'hours');
  v_email text := app.arg_contact(p_args, 'email', 'email');
  v_whatsapp text := app.arg_contact(p_args, 'whatsapp', 'phone');
  v_title text;
  v_sections jsonb := '[]';
begin
  select data ->> 'title' into v_title from app.content where kind = 'block' and id = 'support' for update;
  -- The same details as sections, for anything that reads them (apps before ADR-0019 don't).
  if v_phone is not null then
    v_sections := v_sections || jsonb_build_array(jsonb_build_object(
      'heading', 'Call Support', 'body', v_phone, 'url', 'tel:' || regexp_replace(v_phone, '[^0-9+]', '', 'g')));
  end if;
  if v_hours is not null then
    v_sections := v_sections || jsonb_build_array(jsonb_build_object('heading', 'Support hours', 'body', v_hours));
  end if;
  if v_email is not null then
    v_sections := v_sections || jsonb_build_array(jsonb_build_object(
      'heading', 'Email', 'body', v_email, 'url', 'mailto:' || v_email));
  end if;
  if v_whatsapp is not null then
    v_sections := v_sections || jsonb_build_array(jsonb_build_object(
      'heading', 'WhatsApp', 'body', v_whatsapp, 'url', app.whatsapp_url(v_whatsapp)));
  end if;

  insert into app.content (kind, id, sort_order, data)
  values ('block', 'support', 5, jsonb_build_object(
    'key', 'support',
    'title', coalesce(v_title, 'Help & Support'),
    'updatedAt', app.iso(app.clock()),
    'isSample', false,
    'support', jsonb_build_object('phone', v_phone, 'hours', v_hours, 'email', v_email, 'whatsapp', v_whatsapp),
    'sections', v_sections))
  on conflict (kind, id) do update set data = excluded.data;
  return app.admin_support_json();
end $$;

create function app.op_admin_list_faqs(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select app.admin_faqs_json()
$$;

-- { items: { question, answer }[] } replaces every FAQ, in this order (ids become faq-1, faq-2, …).
-- At most 50; a question is 1–200 characters on one line, an answer 1–2,000 (both trimmed). An
-- empty list leaves the Help screen with no questions. A bad item is VALIDATION with
-- meta { field: 'items.<i>.question' | 'items.<i>.answer', index }.
create function app.op_admin_save_faqs(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_items jsonb := p_args -> 'items';
  v_n integer;
  v_item jsonb;
  v_q text;
  v_a text;
  v_rows jsonb := '[]';
  i integer;
begin
  if jsonb_typeof(v_items) is distinct from 'array' then
    perform app.fail('VALIDATION', 'Send the list of questions.', '{"field":"items"}');
  end if;
  v_n := jsonb_array_length(v_items);
  if v_n > 50 then
    perform app.fail('VALIDATION', 'Use at most 50 questions.', '{"field":"items","max":50}');
  end if;
  for i in 0 .. v_n - 1 loop
    v_item := v_items -> i;
    if jsonb_typeof(v_item) is distinct from 'object' or jsonb_typeof(v_item -> 'question') is distinct from 'string' then
      perform app.fail('VALIDATION', 'Enter the question.',
                       jsonb_build_object('field', 'items.' || i || '.question', 'index', i));
    end if;
    v_q := trim(regexp_replace(v_item ->> 'question', '\s+', ' ', 'g'));
    if v_q = '' then
      perform app.fail('VALIDATION', 'Enter the question.',
                       jsonb_build_object('field', 'items.' || i || '.question', 'index', i));
    end if;
    if length(v_q) > 200 then
      perform app.fail('VALIDATION', 'Use at most 200 characters.',
                       jsonb_build_object('field', 'items.' || i || '.question', 'index', i, 'max', 200));
    end if;
    if jsonb_typeof(v_item -> 'answer') is distinct from 'string' then
      perform app.fail('VALIDATION', 'Enter the answer.',
                       jsonb_build_object('field', 'items.' || i || '.answer', 'index', i));
    end if;
    v_a := regexp_replace(app.unix_lines(v_item ->> 'answer'), '^\s+|\s+$', '', 'g');
    if v_a = '' then
      perform app.fail('VALIDATION', 'Enter the answer.',
                       jsonb_build_object('field', 'items.' || i || '.answer', 'index', i));
    end if;
    if length(v_a) > 2000 then
      perform app.fail('VALIDATION', 'Use at most 2,000 characters.',
                       jsonb_build_object('field', 'items.' || i || '.answer', 'index', i, 'max', 2000));
    end if;
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('id', 'faq-' || (i + 1), 'q', v_q, 'a', v_a));
  end loop;

  delete from app.content where kind = 'faq';
  insert into app.content (kind, id, sort_order, data)
  select 'faq', r ->> 'id', n, r from jsonb_array_elements(v_rows) with ordinality as e(r, n);
  return app.admin_faqs_json();
end $$;

-- ================================================================ the entry point

-- Terms and Privacy may be 50,000 characters and the FAQs 50 × 2,200, more than public.api's 16 KB
-- cap on arguments. An operation may now set its own cap, which applies to admins only; everyone
-- else still gets 16 KB.
alter table app.api_ops add column max_args_bytes integer check (max_args_bytes between 16384 and 1048576);

-- As in 20261217000020_distributor_approval.sql, except the size check above.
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

-- ================================================================ limits

-- Reads aren't audited, as with banners and PDFs; every change is.
insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('admin_get_content', 'admin', null, 60, 3000, null, null, false),
  ('admin_set_content', 'admin', null, 30, 500,  null, null, true),
  ('admin_set_support', 'admin', null, 30, 500,  null, null, true),
  ('admin_list_faqs',   'admin', null, 60, 3000, null, null, false),
  ('admin_save_faqs',   'admin', null, 30, 500,  null, null, true);

-- 50,000 characters of Hindi or Bengali is about 150 KB in UTF-8; 50 FAQs up to about 330 KB.
update app.api_ops set max_args_bytes = 262144 where op = 'admin_set_content';
update app.api_ops set max_args_bytes = 524288 where op = 'admin_save_faqs';

-- ================================================================ lock everything down

-- As in 20261221000026_push_all_cash.sql: no API role can touch a table or call anything but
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
