-- ADR-0020: each Home banner is shown to chosen roles only (Electrician, Dealer, Distributor).
--
--   - app.banners gains `roles`, at least one of the three. Every existing row, and every designed
--     banner, gets all three, so nothing that shows today disappears.
--   - get_home_banners returns only the banners for the caller's role. A caller with no role (not
--     logged in, or no profile yet) gets only the banners meant for everyone. Empty still means the
--     app shows its bundled banners.
--   - admin_save_banner accepts `roles`; AdminBanner gains `roles`.
--
-- No new operation, so no new app.api_ops row; public.api is unchanged. Shapes and errors are in
-- supabase/CONTRACT-0020.md.

-- ================================================================ the column

alter table app.banners
  add column roles text[] not null default '{ELECTRICIAN,DEALER,DISTRIBUTOR}',
  add constraint banners_roles check (
    cardinality(roles) between 1 and 3 and roles <@ '{ELECTRICIAN,DEALER,DISTRIBUTOR}'::text[]);

-- Whether a banner is for this role; no role (anonymous, or no profile yet) means everyone's only.
create function app.banner_for(b app.banners, p_role text) returns boolean
language sql immutable set search_path = '' as $$
  select case when p_role is null then b.roles @> '{ELECTRICIAN,DEALER,DISTRIBUTOR}'::text[]
              else p_role = any (b.roles) end
$$;

-- ================================================================ the app

-- As in 20261201000017_customisation.sql, except that both kinds are filtered by the caller's role.
create or replace function app.op_get_home_banners(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(x.j order by x.o, x.i), '[]')
  from (select jsonb_strip_nulls(b.data || jsonb_build_object('id', b.id, 'order', b.sort_order,
                                                              'endsAt', app.iso(o.ends_at))) as j,
               b.sort_order as o, b.id as i
        from app.banners b left join app.offers o on o.id = b.offer_id
        where b.kind = 'DESIGNED' and app.banner_showing(b, app.clock())
          and app.banner_for(b, p_user.role)
        union all
        select app.picture_banner_json(b), b.sort_order, b.id
        from app.banners b
        where b.kind = 'PICTURE' and app.banner_showing(b, app.clock())
          and app.banner_for(b, p_user.role)
          and p_args -> 'pictures' = 'true'::jsonb) x
$$;

-- ================================================================ the panel

-- The panel's AdminBanner, as in 20261201000017_customisation.sql plus `roles`.
create or replace function app.admin_banner_json(b app.banners) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', b.id, 'order', b.sort_order, 'imagePath', b.image_path,
    'imageUrl', app.public_url('banners', b.image_path), 'label', b.label,
    'link', jsonb_strip_nulls(jsonb_build_object('type', b.link_type, 'id', b.link_id)),
    'roles', to_jsonb(b.roles),
    'active', b.active, 'startsAt', app.iso(b.starts_at), 'endsAt', app.iso(b.ends_at),
    'showing', app.banner_showing(b, app.clock()), 'updatedAt', app.iso(b.updated_at))
$$;

-- As in 20261201000017_customisation.sql, plus `roles`: a non-empty array of ELECTRICIAN, DEALER
-- and DISTRIBUTOR, stored once each in that order. Left out on create means all three; left out on
-- edit means unchanged.
create or replace function app.op_admin_save_banner(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  b app.banners;
  v_new boolean := nullif(trim(coalesce(p_args ->> 'id', '')), '') is null;
  v_link jsonb;
  v_roles jsonb;
begin
  if v_new then
    b.id := app.unique_id('BN-', 5, 'app.banners', 'id');
    b.kind := 'PICTURE';
    b.data := '{}';
    b.sort_order := coalesce((select max(sort_order) from app.banners), 0) + 1;
    b.link_type := 'NONE';
    b.active := true;
    b.roles := '{ELECTRICIAN,DEALER,DISTRIBUTOR}';
  else
    select * into b from app.banners where id = upper(trim(p_args ->> 'id')) and kind = 'PICTURE' for update;
    if b.id is null then
      perform app.fail('NOT_FOUND', 'Banner not found.');
    end if;
  end if;
  if v_new or p_args ? 'imagePath' then
    b.image_path := app.arg_path(p_args, 'imagePath', 'jpe?g|png|webp');
  end if;
  if v_new or p_args ? 'label' then
    b.label := app.arg_text(p_args, 'label', 80);
  end if;
  if p_args ? 'link' then
    v_link := p_args -> 'link';
    if jsonb_typeof(v_link) = 'null' then
      v_link := '{"type":"NONE"}';
    end if;
    if jsonb_typeof(v_link) is distinct from 'object'
       or coalesce(v_link ->> 'type', '') not in ('NONE', 'GROUP', 'PRODUCT', 'DOCUMENT', 'SCAN') then
      perform app.fail('VALIDATION', 'Choose what the banner opens.', '{"field":"link"}');
    end if;
    b.link_type := v_link ->> 'type';
    b.link_id := case when b.link_type in ('GROUP', 'PRODUCT', 'DOCUMENT') then app.arg_text(v_link, 'id', 60, false) end;
    if b.link_type = 'PRODUCT' then
      b.link_id := upper(b.link_id);
    end if;
    if (b.link_type = 'GROUP' and not exists (select 1 from app.product_groups where id = b.link_id))
       or (b.link_type = 'PRODUCT' and not exists (select 1 from app.skus where id = b.link_id))
       or (b.link_type = 'DOCUMENT' and not exists (select 1 from app.content where kind = 'document' and id = b.link_id)
                                    and not exists (select 1 from app.pdf_files where doc_id = b.link_id)) then
      perform app.fail('VALIDATION', 'What the banner opens wasn''t found.', '{"field":"link"}');
    end if;
  end if;
  if p_args ? 'roles' then
    v_roles := p_args -> 'roles';
    if jsonb_typeof(v_roles) is distinct from 'array' or jsonb_array_length(v_roles) = 0
       or jsonb_array_length(v_roles) > 3
       or exists (select 1 from jsonb_array_elements(v_roles) e
                  where jsonb_typeof(e) <> 'string' or e #>> '{}' not in ('ELECTRICIAN', 'DEALER', 'DISTRIBUTOR')) then
      perform app.fail('VALIDATION', 'Choose who sees the banner.', '{"field":"roles"}');
    end if;
    b.roles := array(select r from unnest('{ELECTRICIAN,DEALER,DISTRIBUTOR}'::text[]) with ordinality x(r, n)
                     where v_roles ? r order by n);
  end if;
  if p_args ? 'active' then
    b.active := app.arg_bool(p_args, 'active');
  end if;
  if p_args ? 'startsAt' then
    b.starts_at := app.arg_time(p_args, 'startsAt');
  end if;
  if p_args ? 'endsAt' then
    b.ends_at := app.arg_time(p_args, 'endsAt');
  end if;
  if b.starts_at >= b.ends_at then
    perform app.fail('VALIDATION', 'The end must be after the start.', '{"field":"endsAt"}');
  end if;
  b.updated_at := app.clock();
  insert into app.banners select (b).*
  on conflict (id) do update set
    image_path = excluded.image_path, label = excluded.label, link_type = excluded.link_type,
    link_id = excluded.link_id, roles = excluded.roles, active = excluded.active,
    starts_at = excluded.starts_at, ends_at = excluded.ends_at, updated_at = excluded.updated_at;
  return app.admin_banner_json(b);
end $$;

-- ================================================================ lock everything down

-- As in 20261221000027_admin_content.sql: no API role can touch a table or call anything but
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
