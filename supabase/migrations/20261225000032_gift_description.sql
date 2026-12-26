-- ADR-0024: a gift's description. Pantan writes a gift's details in the admin panel (e.g. a holiday
-- trip: the place, the days, what it's worth); the app shows them when a gift card is opened.
--
--   - app.gifts.description: plain text, 0–1,000 characters, line breaks kept, '' when there is none.
--   - list_gifts' Gift gains `description`, left out when empty (optional fields are never null).
--   - The panel's AdminGift always has `description` ('' when empty).
--   - admin_save_gift accepts `description` (a string, or null to clear it). A gift request doesn't
--     copy it.
--
-- admin_save_gift's arguments stay under public.api's 16 KB cap: 1,000 characters are at most 4,000
-- bytes of UTF-8, so its app.api_ops row (no max_args_bytes) doesn't change.
--
-- public.api is unchanged. Shapes, errors and limits are in supabase/CONTRACT-0024.md.

-- ================================================================ the column

alter table app.gifts
  add column description text not null default '' check (length(description) <= 1000);

-- ================================================================ shapes

-- As in 20261223000030_milestone_gifts.sql, plus `description` when there is one.
-- The app's Gift: { id, name, points, imageUrl?, description? }.
create or replace function app.gift_json(g app.gifts) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', g.id, 'name', g.name, 'points', g.points, 'imageUrl', app.public_url('banners', g.image_path),
    'description', nullif(g.description, '')))
$$;

-- As in 20261223000030_milestone_gifts.sql, plus `description` ('' when empty).
-- The panel's AdminGift, with how many requests are pending and delivered.
create or replace function app.admin_gift_json(g app.gifts) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'role', g.role, 'name', g.name, 'points', g.points, 'order', g.sort_order,
    'imagePath', g.image_path, 'imageUrl', app.public_url('banners', g.image_path), 'active', g.active,
    'description', coalesce(g.description, ''),
    'pending', (select count(*) from app.gift_requests r where r.gift_id = g.id and r.status = 'PENDING'),
    'delivered', (select count(*) from app.gift_requests r where r.gift_id = g.id and r.status = 'DELIVERED'),
    'updatedAt', app.iso(g.updated_at))
$$;

-- ================================================================ the panel's save

-- A description: a string (trimmed; Windows line breaks become plain ones; control characters other
-- than line breaks and tabs are dropped, tabs become spaces) or null for none. At most 1,000
-- characters once tidied.
create function app.arg_description(p_args jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text;
begin
  if jsonb_typeof(p_args -> 'description') = 'null' then
    return '';
  end if;
  if jsonb_typeof(p_args -> 'description') is distinct from 'string' then
    perform app.fail('VALIDATION', 'The description must be text.', '{"field":"description"}');
  end if;
  v := p_args ->> 'description';
  if length(v) > 4000 then
    perform app.fail('VALIDATION', 'Use at most 1,000 characters.', '{"field":"description","max":1000}');
  end if;
  v := replace(replace(v, E'\r\n', E'\n'), E'\r', E'\n');
  v := replace(v, E'\t', ' ');
  v := regexp_replace(v, '[\x01-\x09\x0b-\x1f\x7f]', '', 'g');
  v := btrim(v, E' \n');
  if length(v) > 1000 then
    perform app.fail('VALIDATION', 'Use at most 1,000 characters.', '{"field":"description","max":1000}');
  end if;
  return v;
end $$;

-- As in 20261223000030_milestone_gifts.sql, plus `description`.
-- Creates a gift (no `id`; `role` required) or changes one (only the fields present; the role
-- never changes). `imagePath` null removes the picture; `description` null or '' clears it. A new
-- gift goes last in its role's list.
create or replace function app.op_admin_save_gift(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  g app.gifts;
  v_new boolean := nullif(trim(coalesce(p_args ->> 'id', '')), '') is null;
  v_name text;
begin
  if v_new then
    g.role := upper(trim(coalesce(p_args ->> 'role', '')));
    if g.role not in ('ELECTRICIAN', 'DEALER') then
      perform app.fail('VALIDATION', 'Choose electrician or dealer.', '{"field":"role"}');
    end if;
    -- One admin adding gifts at a time per list, so the cap and the order can't race.
    perform pg_advisory_xact_lock(hashtext('app.gifts:' || g.role));
    if (select count(*) from app.gifts where role = g.role) >= 20 then
      perform app.fail('VALIDATION', 'A list can have at most 20 gifts. Delete one first.', '{"field":"role","max":20}');
    end if;
    g.id := app.unique_id('GF-', 5, 'app.gifts', 'id');
    g.sort_order := coalesce((select max(sort_order) from app.gifts where role = g.role), 0) + 1;
    g.active := true;
    g.description := '';
    g.created_at := app.clock();
  else
    select * into g from app.gifts where id = upper(trim(p_args ->> 'id')) for update;
    if g.id is null then
      perform app.fail('NOT_FOUND', 'Gift not found.');
    end if;
  end if;
  if v_new or p_args ? 'name' then
    if jsonb_typeof(p_args -> 'name') is distinct from 'string' then
      perform app.fail('VALIDATION', 'Enter a name.', '{"field":"name"}');
    end if;
    v_name := regexp_replace(trim(left(p_args ->> 'name', 200)), '\s+', ' ', 'g');
    if v_name = '' then
      perform app.fail('VALIDATION', 'Enter a name.', '{"field":"name"}');
    end if;
    if length(v_name) > 40 then
      perform app.fail('VALIDATION', 'Use at most 40 characters.', '{"field":"name","max":40}');
    end if;
    g.name := v_name;
  end if;
  if v_new or p_args ? 'points' then
    g.points := app.arg_int(p_args, 'points', 1, 10000000);
  end if;
  if p_args ? 'imagePath' then
    g.image_path := case when jsonb_typeof(p_args -> 'imagePath') = 'null' then null
                         else app.arg_path(p_args, 'imagePath', 'jpe?g|png|webp') end;
  end if;
  if p_args ? 'description' then
    g.description := app.arg_description(p_args);
  end if;
  if p_args ? 'active' then
    g.active := app.arg_bool(p_args, 'active');
  end if;
  g.updated_at := app.clock();
  insert into app.gifts select (g).*
  on conflict (id) do update set
    name = excluded.name, points = excluded.points, image_path = excluded.image_path,
    description = excluded.description, active = excluded.active, updated_at = excluded.updated_at;
  return app.admin_gift_json(g);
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
