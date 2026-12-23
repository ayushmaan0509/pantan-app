-- ADR-0015 §2: milestone levels on My Rewards. Display only: a level gives nothing, and nothing
-- else depends on it. Pantan keeps one list for electricians and one for dealers, set from the
-- admin panel; the app reads them in get_app_config, which it already calls.
--
-- Shapes and errors are in supabase/CONTRACT-0015.md.

-- ================================================================ the lists

-- One settings row: { "ELECTRICIAN": Level[], "DEALER": Level[] }, Level = { name, points }.
-- The starting levels are placeholders (ADR-0015 §2); Pantan edits them. An empty list hides the
-- card for that role.
insert into app.settings (key, value, note) values
  ('milestone_levels',
   '{"ELECTRICIAN":[{"name":"Starter","points":0},{"name":"Bronze","points":500},{"name":"Silver","points":2000},{"name":"Gold","points":5000},{"name":"Platinum","points":10000}],
     "DEALER":[{"name":"Starter","points":0},{"name":"Bronze","points":500},{"name":"Silver","points":2000},{"name":"Gold","points":5000},{"name":"Platinum","points":10000}]}',
   'ADR-0015 §2: milestone levels per role, set from the admin panel. Display only.')
on conflict (key) do nothing;

-- Both lists, always both keys.
create function app.milestones_json() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'ELECTRICIAN', coalesce(s.value -> 'ELECTRICIAN', '[]'),
    'DEALER', coalesce(s.value -> 'DEALER', '[]'))
  from (select (select value from app.settings where key = 'milestone_levels') as value) s
$$;

-- ================================================================ ops

-- As in 20261201000013_flags.sql, plus `milestones`.
create or replace function app.op_get_app_config(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'flags', (select coalesce(jsonb_object_agg(f.key, f.enabled), '{}') from app.feature_flags f),
    'milestones', app.milestones_json())
$$;

create function app.op_admin_get_milestones(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select app.milestones_json()
$$;

-- { role: ELECTRICIAN | DEALER, levels: { name, points }[] } replaces that role's list and
-- returns both lists. No levels hides the card; otherwise 2–8 levels, the first at 0 points, the
-- points whole numbers rising strictly, the names 1–24 characters (trimmed) and different
-- (ignoring case). A bad level is VALIDATION with meta { field: 'levels.<i>.name' | 'levels.<i>.points', index }.
create function app.op_admin_set_milestones(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_role text := upper(trim(coalesce(p_args ->> 'role', '')));
  v_levels jsonb := p_args -> 'levels';
  v_out jsonb := '[]';
  v_names text[] := '{}';
  v_n integer;
  v_item jsonb;
  v_name text;
  v_points numeric;
  v_prev numeric;
  i integer;
begin
  if v_role not in ('ELECTRICIAN', 'DEALER') then
    perform app.fail('VALIDATION', 'Choose electrician or dealer.', '{"field":"role"}');
  end if;
  if jsonb_typeof(v_levels) is distinct from 'array' then
    perform app.fail('VALIDATION', 'Send the list of levels.', '{"field":"levels"}');
  end if;
  v_n := jsonb_array_length(v_levels);
  if v_n <> 0 and (v_n < 2 or v_n > 8) then
    perform app.fail('VALIDATION', 'Use 2 to 8 levels, or none to hide milestones.',
                     '{"field":"levels","min":2,"max":8}');
  end if;
  for i in 0 .. v_n - 1 loop
    v_item := v_levels -> i;
    if jsonb_typeof(v_item) is distinct from 'object' then
      perform app.fail('VALIDATION', 'Each level needs a name and points.',
                       jsonb_build_object('field', 'levels.' || i || '.name', 'index', i));
    end if;
    v_name := trim(coalesce(left(v_item ->> 'name', 200), ''));
    if v_name = '' or jsonb_typeof(v_item -> 'name') is distinct from 'string' then
      perform app.fail('VALIDATION', 'Enter a name.',
                       jsonb_build_object('field', 'levels.' || i || '.name', 'index', i));
    end if;
    if length(v_name) > 24 then
      perform app.fail('VALIDATION', 'Use at most 24 characters.',
                       jsonb_build_object('field', 'levels.' || i || '.name', 'index', i, 'max', 24));
    end if;
    if lower(v_name) = any (v_names) then
      perform app.fail('VALIDATION', 'Each level needs a different name.',
                       jsonb_build_object('field', 'levels.' || i || '.name', 'index', i));
    end if;
    if jsonb_typeof(v_item -> 'points') is distinct from 'number' then
      perform app.fail('VALIDATION', 'Points must be a whole number.',
                       jsonb_build_object('field', 'levels.' || i || '.points', 'index', i));
    end if;
    v_points := (v_item ->> 'points')::numeric;
    if v_points <> trunc(v_points) or v_points < 0 or v_points > 100000000 then
      perform app.fail('VALIDATION', 'Points must be a whole number.',
                       jsonb_build_object('field', 'levels.' || i || '.points', 'index', i));
    end if;
    if i = 0 and v_points <> 0 then
      perform app.fail('VALIDATION', 'The first level starts at 0 points.',
                       jsonb_build_object('field', 'levels.' || i || '.points', 'index', i));
    end if;
    if i > 0 and v_points <= v_prev then
      perform app.fail('VALIDATION', 'Each level needs more points than the one before.',
                       jsonb_build_object('field', 'levels.' || i || '.points', 'index', i));
    end if;
    v_prev := v_points;
    v_names := v_names || lower(v_name);
    v_out := v_out || jsonb_build_array(jsonb_build_object('name', v_name, 'points', v_points::bigint));
  end loop;

  insert into app.settings (key, value, note)
  values ('milestone_levels', jsonb_build_object(v_role, v_out),
          'ADR-0015 §2: milestone levels per role, set from the admin panel. Display only.')
  on conflict (key) do update set value = app.settings.value || jsonb_build_object(v_role, v_out);
  return app.milestones_json();
end $$;

-- ================================================================ limits

-- ADR-0015 §2 asks for both to be written to app.admin_audit, the read included.
insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('admin_get_milestones', 'admin', null, 60, 3000, null, null, true),
  ('admin_set_milestones', 'admin', null, 30, 500,  null, null, true);

-- ================================================================ lock everything down

-- As in 20261217000022_alerts_admin.sql: no API role can touch a table or call anything but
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
