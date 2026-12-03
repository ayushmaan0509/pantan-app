-- Pantan Rewards backend: foundation (ADR-0009).
--
-- Tables live in the private schemas `app` and `qr`, which the HTTP API never exposes. Clients
-- reach the database through exactly one function, public.api(op, args) (migration 0009),
-- which applies the usage limits in app.api_ops before running anything (ADR-0009 §12).

create schema if not exists app;
create schema if not exists qr;
revoke all on schema app from public;
revoke all on schema qr from public;

-- Functions are executable by PUBLIC by default. Nothing here should be, so the grants
-- migration revokes everything and grants public.api by name.
alter default privileges revoke execute on functions from public;

-- ================================================================ settings

-- Tunable business values (ADR-0009 §2). Functions read these; nothing is a literal in code.
create table app.settings (
  key   text primary key,
  value jsonb not null,
  note  text
);

insert into app.settings (key, value, note) values
  ('point_value_inr',        '1',    'Build spec §10'),
  ('min_redeem_electrician', '100',  'Build spec §10.2'),
  ('auto_complete_hours',    '2',    'PLACEHOLDER: build spec §13, confirm with Pantan'),
  ('cancel_return_hours',    '24',   'Build spec §10.2'),
  ('report_window_hours',    '24',   'Build spec §10.2'),
  ('require_claim_invoice',  'true', 'Build spec §10.3'),
  ('notifications_kept',     '100',  'Per user; older ones are trimmed daily (ADR-0009 §12)');

create function app.setting_int(p_key text) returns integer
language sql stable set search_path = '' as $$
  select (value #>> '{}')::integer from app.settings where key = p_key
$$;

create function app.setting_bool(p_key text) returns boolean
language sql stable set search_path = '' as $$
  select (value #>> '{}')::boolean from app.settings where key = p_key
$$;

-- ================================================================ clock

-- now(), unless a test has set app.clock. Clients can't set it: PostgREST only lets them
-- influence request.* settings.
create function app.clock() returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('app.clock', true), '')::timestamptz, now())
$$;

-- India time: "today" in the app means today in IST.
create function app.ist_date(p_at timestamptz) returns date
language sql immutable set search_path = '' as $$
  select (p_at at time zone 'Asia/Kolkata')::date
$$;

-- ISO-8601 in UTC with milliseconds, like JavaScript's toISOString().
create function app.iso(p_at timestamptz) returns text
language sql immutable set search_path = '' as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- ================================================================ errors

-- Business errors are raised with SQLSTATE PN400: message = the ApiErrorCode, detail = JSON
-- { message, meta }. public.api catches them and returns { error: { code, message, meta } },
-- after rolling back everything the operation wrote.
create function app.fail(p_code text, p_message text, p_meta jsonb default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using
    errcode = 'PN400',
    message = p_code,
    detail = jsonb_build_object('message', p_message, 'meta', p_meta)::text;
end $$;

create function app.err(p_code text, p_message text, p_meta jsonb default null) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('error', jsonb_strip_nulls(jsonb_build_object(
    'code', p_code, 'message', p_message, 'meta', p_meta)))
$$;

-- ================================================================ usage limits (ADR-0009 §12)

-- One row per key per time window. Keys look like "op:claim_product_points:<uid>",
-- "user:<uid>", "ip:1.2.3.4", "anon:*" or "fail:verify_product_code:<uid>".
create table app.rate_limits (
  key          text not null,
  window_start timestamptz not null,
  hits         integer not null,
  primary key (key, window_start)
);

create function app.window_start(p_window interval) returns timestamptz
language sql stable set search_path = '' as $$
  -- Windows are aligned to IST midnight, so daily limits reset at midnight India time.
  select date_bin(p_window, app.clock(), timestamptz '2000-01-01 00:00:00+05:30')
$$;

-- Counts one hit. Returns null if allowed, or the seconds until the window resets.
create function app.hit(p_key text, p_max integer, p_window interval) returns integer
language plpgsql set search_path = '' as $$
declare
  v_start timestamptz := app.window_start(p_window);
  v_hits integer;
begin
  insert into app.rate_limits as r (key, window_start, hits)
  values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  if v_hits <= p_max then
    return null;
  end if;
  return greatest(1, ceil(extract(epoch from (v_start + p_window - app.clock())))::integer);
end $$;

-- Like app.hit, but only looks. Returns the seconds to wait if the key is at its limit.
create function app.limit_reached(p_key text, p_max integer, p_window interval) returns integer
language plpgsql stable set search_path = '' as $$
declare
  v_start timestamptz := app.window_start(p_window);
  v_hits integer;
begin
  select hits into v_hits from app.rate_limits where key = p_key and window_start = v_start;
  if coalesce(v_hits, 0) < p_max then
    return null;
  end if;
  return greatest(1, ceil(extract(epoch from (v_start + p_window - app.clock())))::integer);
end $$;

create function app.rate_limited(p_retry_after integer) returns jsonb
language sql immutable set search_path = '' as $$
  select app.err('RATE_LIMITED', 'Too many requests. Please try again in a little while.',
                 jsonb_build_object('retryAfterSec', p_retry_after))
$$;

-- The caller's IP, from the gateway's X-Forwarded-For. It can be spoofed, which is why
-- anonymous traffic also has a global ceiling that no IP can get around.
create function app.client_ip() returns text
language sql stable set search_path = '' as $$
  select coalesce(
    nullif(trim(split_part(
      coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''),
      ',', 1)), ''),
    'unknown')
$$;

-- ================================================================ formatting (matches the app)

-- Indian digit grouping: 1234567 → "12,34,567" (apps/mobile/src/utils/format.ts groupIN).
create function app.group_in(p_n bigint) returns text
language plpgsql immutable set search_path = '' as $$
declare
  s text := abs(p_n)::text;
  head text;
  body text := '';
begin
  if length(s) > 3 then
    head := left(s, length(s) - 3);
    while length(head) > 2 loop
      body := ',' || right(head, 2) || body;
      head := left(head, length(head) - 2);
    end loop;
    s := head || body || ',' || right(s, 3);
  end if;
  return case when p_n < 0 then '−' else '' end || s;
end $$;

create function app.inr(p_n bigint) returns text
language sql immutable set search_path = '' as $$
  select case when p_n < 0 then '−' else '' end || '₹' || app.group_in(abs(p_n))
$$;

-- ================================================================ ids and codes

create function app.random_digits(p_n integer) returns text
language sql volatile set search_path = '' as $$
  select lpad(floor(random() * (10 ^ p_n))::bigint::text, p_n, '0')
$$;

-- A prefixed random ID ("RD-20930") not yet present in p_table.p_column. p_table and p_column
-- only ever come from the migrations, never from a caller.
create function app.unique_id(p_prefix text, p_digits integer, p_table text, p_column text)
returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_id text;
  v_taken boolean;
begin
  for i in 1..200 loop
    v_id := p_prefix || app.random_digits(p_digits);
    execute format('select exists (select 1 from %s where %I = $1)', p_table, p_column)
      into v_taken using v_id;
    if not v_taken then
      return v_id;
    end if;
  end loop;
  raise exception 'Could not generate a unique id for %', p_prefix;
end $$;

-- Upper-cases, trims, and puts back dashes the user left out (utils/qr.ts normaliseCode).
-- Product codes are Crockford base-32 (ADR-0010 §3), so the easily confused letters I, L and
-- O read as 1, 1 and 0.
create function app.normalise_code(p_raw text) returns text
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
  return s;
end $$;

-- QR payloads (build spec §11.5): PANTAN:P:<code>, PANTAN:D:<DL-id>, PANTAN:S:<DS-id>, or a
-- bare code. Returns kind PRODUCT | DEALER | DISTRIBUTOR | INVALID and the normalised id.
create function app.parse_qr(p_payload text, out kind text, out id text)
language plpgsql immutable set search_path = '' as $$
declare
  s text := trim(coalesce(p_payload, ''));
  m text[];
  code text;
begin
  m := regexp_match(s, '^PANTAN:([PDS]):(.+)$', 'i');
  if m is not null then
    kind := case upper(m[1]) when 'P' then 'PRODUCT' when 'D' then 'DEALER' else 'DISTRIBUTOR' end;
    id := app.normalise_code(m[2]);
    return;
  end if;
  code := app.normalise_code(s);
  if code ~ '^PAN-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$' then
    kind := 'PRODUCT';
  elsif code ~ '^DL-\d{4}$' then
    kind := 'DEALER';
  elsif code ~ '^DS-\d{4}$' then
    kind := 'DISTRIBUTOR';
  else
    kind := 'INVALID';
    return;
  end if;
  id := code;
end $$;

create function app.build_qr(p_kind text, p_id text) returns text
language sql immutable set search_path = '' as $$
  select 'PANTAN:' || case p_kind when 'PRODUCT' then 'P' when 'DEALER' then 'D' else 'S' end
         || ':' || p_id
$$;

-- ================================================================ input helpers

-- Reads a text argument, trimmed, and enforces its maximum length (ADR-0009 §12).
create function app.arg_text(p_args jsonb, p_key text, p_max integer, p_required boolean default true)
returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := nullif(trim(p_args ->> p_key), '');
begin
  if v is null then
    if p_required then
      perform app.fail('VALIDATION', 'Missing ' || p_key || '.', jsonb_build_object('field', p_key));
    end if;
    return null;
  end if;
  if length(v) > p_max then
    perform app.fail('VALIDATION', 'Too long.', jsonb_build_object('field', p_key, 'max', p_max));
  end if;
  return v;
end $$;

-- Reads a whole-number argument between p_min and p_max.
create function app.arg_int(p_args jsonb, p_key text, p_min bigint, p_max bigint) returns bigint
language plpgsql immutable set search_path = '' as $$
declare
  v numeric;
begin
  if jsonb_typeof(p_args -> p_key) is distinct from 'number' then
    perform app.fail('VALIDATION', 'Points must be a whole number.', jsonb_build_object('field', p_key));
  end if;
  v := (p_args ->> p_key)::numeric;
  if v <> trunc(v) or v > p_max or v < p_min then
    perform app.fail('VALIDATION', 'Points must be a whole number.', jsonb_build_object('field', p_key));
  end if;
  return v::bigint;
end $$;
