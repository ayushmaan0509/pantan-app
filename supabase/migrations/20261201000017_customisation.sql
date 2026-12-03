-- App customisation from the admin panel (ADR-0012 §1–3, §5): picture banners, uploaded PDFs, and
-- catalogue editing, plus the box-code columns of the panel's product and batch lists (ADR-0013).
--
-- Files: the panel uploads pictures to the public `banners` bucket and PDFs to the public
-- `catalogue` bucket, then saves the object's path here. Only admins may write to either bucket.
-- The app gets public URLs built from the `storage_public_url` setting, and keeps today's fields,
-- so the bundled sample PDFs and banners keep working when nothing is uploaded.
--
-- After launch the database is the catalogue's source of truth: re-running the seed only adds
-- missing groups and products (scripts/build_seed.mjs). Model numbers and QR numbers never
-- change, and products are never deleted, because printed codes depend on them (ADR-0010).

insert into app.settings (key, value, note) values
  ('storage_public_url', '"https://jwafwxjkwvyjparjiakr.supabase.co/storage/v1/object/public"',
   'Base of public Storage URLs: <project URL>/storage/v1/object/public (ADR-0012). Change it if the project moves.'),
  ('customisation_storage_cap_mb', '500',
   'Banners and catalogue PDFs together stay under this; the panel shows the total (ADR-0012 §5)');

-- ================================================================ shared pieces

create function app.public_url(p_bucket text, p_path text) returns text
language sql stable set search_path = '' as $$
  select case when p_path is not null then
    rtrim((select value #>> '{}' from app.settings where key = 'storage_public_url'), '/')
    || '/' || p_bucket || '/' || p_path end
$$;

-- An object path inside a bucket, as the panel uploaded it: letters, digits, . _ - and /, ending in
-- one of p_ext (a regex alternation, e.g. 'pdf' or 'jpe?g|png|webp').
create function app.arg_path(p_args jsonb, p_key text, p_ext text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := app.arg_text(p_args, p_key, 200);
begin
  if v !~* ('^[a-z0-9_-][a-z0-9._/-]*\.(' || p_ext || ')$') or v ~ '\.\.' or v ~ '//' then
    perform app.fail('VALIDATION', 'Upload the file first.', jsonb_build_object('field', p_key));
  end if;
  return v;
end $$;

-- An ISO date-time, or null.
create function app.arg_time(p_args jsonb, p_key text) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  v text := nullif(trim(p_args ->> p_key), '');
begin
  if v is null then
    return null;
  end if;
  if length(v) > 40 then
    perform app.fail('VALIDATION', 'Enter a valid date.', jsonb_build_object('field', p_key));
  end if;
  begin
    return v::timestamptz;
  exception when others then
    perform app.fail('VALIDATION', 'Enter a valid date.', jsonb_build_object('field', p_key));
  end;
end $$;

create function app.arg_kind(p_args jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := p_args ->> 'kind';
begin
  if v is null or v not in ('switch', 'socket', 'mcb', 'wire', 'fan', 'acc') then
    perform app.fail('VALIDATION', 'Choose a picture type.', '{"field":"kind"}');
  end if;
  return v;
end $$;

create function app.arg_bool(p_args jsonb, p_key text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_args -> p_key) is distinct from 'boolean' then
    perform app.fail('VALIDATION', 'On or off?', jsonb_build_object('field', p_key));
  end if;
  return (p_args ->> p_key)::boolean;
end $$;

-- Points, or null to clear: { "<key>": 25 } or { "<key>": null }.
create function app.arg_points(p_args jsonb, p_key text) returns integer
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_args -> p_key) = 'null' then
    return null;
  end if;
  return app.arg_int(p_args, p_key, 0, 1000000);
end $$;

-- Up to 20 search keywords, lower-cased, 30 characters each.
create function app.arg_keywords(p_args jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v text[];
begin
  if jsonb_typeof(p_args -> 'keywords') is distinct from 'array' then
    perform app.fail('VALIDATION', 'Keywords must be a list.', '{"field":"keywords"}');
  end if;
  select coalesce(array_agg(lower(trim(k)) order by n), '{}') into v
  from jsonb_array_elements_text(p_args -> 'keywords') with ordinality as e(k, n)
  where trim(k) <> '';
  if cardinality(v) > 20 or exists (select 1 from unnest(v) k where length(k) > 30) then
    perform app.fail('VALIDATION', 'Up to 20 keywords, 30 letters each.', '{"field":"keywords"}');
  end if;
  return v;
end $$;

-- Up to 30 { label, value } rows.
create function app.arg_specs(p_args jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v jsonb := p_args -> 'specs';
  e jsonb;
  v_out jsonb := '[]';
begin
  if jsonb_typeof(v) is distinct from 'array' or jsonb_array_length(v) > 30 then
    perform app.fail('VALIDATION', 'Up to 30 specification rows.', '{"field":"specs"}');
  end if;
  for e in select x from jsonb_array_elements(v) x loop
    if jsonb_typeof(e -> 'label') is distinct from 'string' or jsonb_typeof(e -> 'value') is distinct from 'string'
       or length(trim(e ->> 'label')) not between 1 and 60 or length(e ->> 'value') > 200 then
      perform app.fail('VALIDATION', 'Each specification needs a label and a value.', '{"field":"specs"}');
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('label', trim(e ->> 'label'), 'value', trim(e ->> 'value')));
  end loop;
  return v_out;
end $$;

-- p_args -> p_key as a list of distinct ids that is exactly p_all, in a new order.
create function app.arg_order(p_args jsonb, p_key text, p_all text[]) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v text[];
begin
  if jsonb_typeof(p_args -> p_key) is distinct from 'array' or jsonb_array_length(p_args -> p_key) > 1100 then
    perform app.fail('VALIDATION', 'List every item once.', jsonb_build_object('field', p_key));
  end if;
  select coalesce(array_agg(x order by n), '{}') into v
  from jsonb_array_elements_text(p_args -> p_key) with ordinality as e(x, n);
  if cardinality(v) <> cardinality(p_all)
     or (select count(distinct x) from unnest(v) x) <> cardinality(v)
     or exists (select 1 from unnest(v) x where not (x = any (p_all))) then
    perform app.fail('VALIDATION', 'List every item once.', jsonb_build_object('field', p_key));
  end if;
  return v;
end $$;

-- ================================================================ PDFs

-- One uploaded PDF per document id, the id the app opens: a group's doc_id (its catalogue), a
-- brochure's docId, or 'catalogue' (the "All products" catalogue). Absent = no upload yet, and the
-- app keeps its bundled sample.
create table app.pdf_files (
  doc_id     text primary key check (doc_id ~ '^[a-z0-9-]{2,40}$'),
  path       text not null check (length(path) <= 200),
  pages      integer not null check (pages between 1 and 2000),
  size_mb    numeric not null check (size_mb > 0 and size_mb <= 8),
  updated_at timestamptz not null,
  updated_by text check (length(updated_by) <= 254)
);
alter table app.pdf_files enable row level security;

-- What an upload changes in the app's CategoryPdf, PdfDocument and Brochure: fileUrl, pages,
-- sizeMb and updatedAt. Empty when nothing is uploaded.
create function app.pdf_overlay(p_doc_id text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce((select jsonb_build_object('fileUrl', app.public_url('catalogue', f.path), 'pages', f.pages,
                                             'sizeMb', f.size_mb, 'updatedAt', app.iso(f.updated_at))
                   from app.pdf_files f where f.doc_id = p_doc_id), '{}')
$$;

-- The panel's PdfFile.
create function app.pdf_file_json(p_doc_id text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('docId', f.doc_id, 'path', f.path, 'fileUrl', app.public_url('catalogue', f.path),
                            'pages', f.pages, 'sizeMb', f.size_mb, 'updatedAt', app.iso(f.updated_at),
                            'updatedBy', f.updated_by)
  from app.pdf_files f where f.doc_id = p_doc_id
$$;

-- Saves an upload for a document id from { path, pages, sizeMb }.
create function app.save_pdf(p_doc_id text, p_args jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  v_path text := app.arg_path(p_args, 'path', 'pdf');
  v_pages integer := app.arg_int(p_args, 'pages', 1, 2000)::integer;
  v_size numeric;
begin
  if jsonb_typeof(p_args -> 'sizeMb') is distinct from 'number'
     or (p_args ->> 'sizeMb')::numeric <= 0 or (p_args ->> 'sizeMb')::numeric > 8 then
    perform app.fail('VALIDATION', 'PDFs can be at most 8 MB.', '{"field":"sizeMb"}');
  end if;
  v_size := round((p_args ->> 'sizeMb')::numeric, 2);
  insert into app.pdf_files (doc_id, path, pages, size_mb, updated_at, updated_by)
  values (p_doc_id, v_path, v_pages, greatest(v_size, 0.01), app.clock(), left(coalesce(auth.jwt() ->> 'email', 'admin'), 254))
  on conflict (doc_id) do update set path = excluded.path, pages = excluded.pages, size_mb = excluded.size_mb,
                                     updated_at = excluded.updated_at, updated_by = excluded.updated_by;
end $$;

-- ================================================================ catalogue reads (the app)

alter table app.product_groups add column visible boolean not null default true;

-- CategoryPdf, with the uploaded catalogue's fileUrl, pages, size and date when there is one.
create function app.category_json(g app.product_groups) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'id', g.id, 'name', g.name, 'kind', g.kind, 'keywords', to_jsonb(g.keywords),
           'docId', g.doc_id, 'pages', g.pdf_pages, 'sizeMb', g.pdf_size_mb,
           'updatedAt', app.iso(g.updated_at),
           'productCount', (select count(*) from app.skus s where s.group_id = g.id and s.active),
           'series', (select coalesce(jsonb_agg(x.series order by x.first), '[]') from (
                        select s.series, min(s.sort_order) as first from app.skus s
                        where s.group_id = g.id and s.active and s.series is not null
                        group by s.series) x)))
         || app.pdf_overlay(g.doc_id)
$$;

-- Hidden groups aren't listed.
create or replace function app.op_get_categories(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(app.category_json(g) order by g.sort_order), '[]')
  from app.product_groups g where g.visible
$$;

-- A hidden group's products aren't listed either. get_product still finds them by model number or
-- code, so a scanned product always shows.
create or replace function app.op_get_products(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(app.product_json(s) order by s.sort_order, s.id), '[]')
  from app.skus s join app.product_groups g on g.id = s.group_id
  where s.group_id = p_args ->> 'category' and s.active and g.visible
$$;

-- As before, with the upload's fileUrl, pages, size and date. A document that only exists as an
-- upload (a new group's catalogue, a new brochure) gets a plain PdfDocument with no sample pages.
create or replace function app.op_get_document(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_id text := coalesce(p_args ->> 'id', '');
  v_data jsonb;
  g app.product_groups;
  b jsonb;
begin
  -- Route-level aliases from the prototype's screen ids.
  v_id := coalesce(jsonb_build_object(
    'PdfSwitches', 'switches', 'PdfSockets', 'sockets', 'PdfMCBs', 'mcbs',
    'PdfAccessories', 'accessories', 'CatalogueBrochure', 'catalogue') ->> v_id, v_id);
  select data into v_data from app.content where kind = 'document' and id = v_id;
  if v_data is null then
    if not exists (select 1 from app.pdf_files where doc_id = v_id) then
      perform app.fail('NOT_FOUND', 'Document not found.');
    end if;
    select * into g from app.product_groups where doc_id = v_id limit 1;
    select data into b from app.content where kind = 'brochure' and data ->> 'docId' = v_id limit 1;
    v_data := jsonb_build_object(
      'id', v_id,
      'title', case when v_id = 'catalogue' then 'Product Catalogue'
                    when g.id is not null then g.name || ' Catalogue'
                    else coalesce(b ->> 'title', 'Brochure') end,
      'eyebrow', case when v_id = 'catalogue' then 'COMPLETE RANGE' else 'PRODUCT RANGE' end,
      'coverTitle', case when v_id = 'catalogue' then 'Product Catalogue'
                         else coalesce(g.name, b ->> 'title', 'Brochure') end,
      'kind', coalesce(g.kind, b ->> 'kind', 'switch'),
      'features', '[]'::jsonb, 'rows', '[]'::jsonb, 'assetKey', '', 'isCatalogue', v_id = 'catalogue');
  end if;
  return v_data || app.pdf_overlay(v_id);
end $$;

create or replace function app.op_get_brochures(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(c.data || app.pdf_overlay(c.data ->> 'docId') order by c.sort_order, c.id), '[]')
  from app.content c where c.kind = 'brochure'
$$;

-- ================================================================ banners

alter table app.banners
  add column kind       text not null default 'DESIGNED' check (kind in ('DESIGNED', 'PICTURE')),
  add column image_path text check (length(image_path) <= 200),
  add column label      text check (length(label) <= 80),
  add column link_type  text not null default 'NONE'
                          check (link_type in ('NONE', 'GROUP', 'PRODUCT', 'DOCUMENT', 'SCAN')),
  add column link_id    text check (length(link_id) <= 60),
  add column active     boolean not null default true,
  add column starts_at  timestamptz,
  add column ends_at    timestamptz,
  add column updated_at timestamptz not null default now(),
  add constraint banners_picture check (kind = 'DESIGNED' or (image_path is not null and label is not null)),
  add constraint banners_dates check (starts_at is null or ends_at is null or starts_at < ends_at);

create function app.banner_showing(b app.banners, p_at timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select b.active and (b.starts_at is null or p_at >= b.starts_at) and (b.ends_at is null or p_at < b.ends_at)
$$;

-- The app's DeepLink for a banner's tap target; null for none.
create function app.banner_link(b app.banners) returns jsonb
language sql immutable set search_path = '' as $$
  select case b.link_type
    when 'GROUP' then app.link('CategoryProducts', jsonb_build_object('category', b.link_id))
    when 'PRODUCT' then app.link('ProductDetail', jsonb_build_object('id', b.link_id))
    when 'DOCUMENT' then app.link('PdfViewer', jsonb_build_object('id', b.link_id))
    when 'SCAN' then app.link('Scan') end
$$;

-- The app's PictureBanner.
create function app.picture_banner_json(b app.banners) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', b.id, 'order', b.sort_order, 'type', 'PICTURE', 'imageUrl', app.public_url('banners', b.image_path),
    'label', b.label, 'link', app.banner_link(b)))
$$;

-- The panel's AdminBanner.
create function app.admin_banner_json(b app.banners) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', b.id, 'order', b.sort_order, 'imagePath', b.image_path,
    'imageUrl', app.public_url('banners', b.image_path), 'label', b.label,
    'link', jsonb_strip_nulls(jsonb_build_object('type', b.link_type, 'id', b.link_id)),
    'active', b.active, 'startsAt', app.iso(b.starts_at), 'endsAt', app.iso(b.ends_at),
    'showing', app.banner_showing(b, app.clock()), 'updatedAt', app.iso(b.updated_at))
$$;

-- The designed banners (Banner), as before: the Offers hero comes from these.
create or replace function app.banners_json() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(
           jsonb_strip_nulls(b.data || jsonb_build_object('id', b.id, 'order', b.sort_order,
                                                          'endsAt', app.iso(o.ends_at)))
           order by b.sort_order), '[]')
  from app.banners b left join app.offers o on o.id = b.offer_id
  where b.kind = 'DESIGNED' and app.banner_showing(b, app.clock())
$$;

-- The Home carousel: designed banners and picture banners that are on and in date, by order.
-- Empty means the app shows its bundled banners.
--
-- Picture banners only with { "pictures": true }, which the app sends from the build that can draw
-- them. Builds released before ADR-0012 call this with no arguments and draw every banner as a
-- designed card (reading its `cta`, `title`, …), so a picture banner would break their Home screen;
-- they keep getting designed banners only, as before, and fall back to their bundled ones.
create or replace function app.op_get_home_banners(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(x.j order by x.o, x.i), '[]')
  from (select jsonb_strip_nulls(b.data || jsonb_build_object('id', b.id, 'order', b.sort_order,
                                                              'endsAt', app.iso(o.ends_at))) as j,
               b.sort_order as o, b.id as i
        from app.banners b left join app.offers o on o.id = b.offer_id
        where b.kind = 'DESIGNED' and app.banner_showing(b, app.clock())
        union all
        select app.picture_banner_json(b), b.sort_order, b.id
        from app.banners b
        where b.kind = 'PICTURE' and app.banner_showing(b, app.clock())
          and p_args -> 'pictures' = 'true'::jsonb) x
$$;

-- As in 20261128000008_claims_content.sql, except that the hero's subtitle comes from the first
-- designed banner, never a picture one.
create or replace function app.op_get_offers(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_banners jsonb := app.banners_json();
  v_hero jsonb := v_banners -> 0;
  v_hero_subtitle text;
begin
  select b.hero_subtitle into v_hero_subtitle from app.banners b
  where b.kind = 'DESIGNED' and app.banner_showing(b, app.clock())
  order by b.sort_order limit 1;
  -- No banners yet (e.g. before Pantan adds any offers): no hero.
  return jsonb_strip_nulls(jsonb_build_object(
    'hero', case when v_hero is not null then v_hero || jsonb_build_object(
      'subtitle', coalesce(v_hero_subtitle, v_hero ->> 'subtitle'),
      'endsAt', coalesce(v_hero ->> 'endsAt',
                         (select app.iso(max(ends_at)) from app.offers where type = 'MULTIPLIER'),
                         app.iso(app.clock())),
      'total', jsonb_array_length(v_banners),
      'index', 0) end,
    'offers', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 'id', o.id, 'kind', o.card ->> 'kind', 'tag', o.card ->> 'tag', 'title', o.title,
                 'date', o.date_text, 'body', o.subtitle,
                 'progress', case when (o.card ->> 'showProgress')::boolean
                                       and p_user.role = 'ELECTRICIAN' and o.goal is not null then
                   (select jsonb_build_object('current', least(coalesce(cp.count, 0), o.goal),
                                              'goal', o.goal,
                                              'label', least(coalesce(cp.count, 0), o.goal) || '/' || o.goal || ' scans')
                    from (select 1) one
                    left join app.campaign_progress cp on cp.offer_id = o.id and cp.uid = p_user.uid) end,
                 'link', app.link('OfferDetail', jsonb_build_object('id', o.id)),
                 'linkLabel', o.card ->> 'linkLabel')) order by o.sort_order), '[]')
               from app.offers o where o.card is not null),
    'newProducts', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                      'id', o.id, 'title', o.title, 'date', o.date_text, 'body', o.subtitle,
                      'linkLabel', coalesce(o.link_label, ''), 'link', o.link,
                      'kind', coalesce(o.kind, 'switch'))) order by o.sort_order), '[]')
                    from app.offers o where o.type = 'NEW_PRODUCT'),
    'updates', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                  'id', o.id, 'title', o.title, 'date', o.date_text,
                  'isNew', coalesce(o.is_new, false), 'link', o.link)) order by o.sort_order), '[]')
                from app.offers o where o.type = 'ANNOUNCEMENT')));
end $$;

-- ---------------------------------------------------------------- admin: banners

-- Picture banners, in carousel order. Designed banners aren't edited from the panel.
create function app.op_admin_list_banners(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(app.admin_banner_json(b) order by b.sort_order, b.id), '[]')
  from app.banners b where b.kind = 'PICTURE'
$$;

-- Creates a picture banner (no `id`) or changes one (only the fields present). A new banner goes
-- last.
create function app.op_admin_save_banner(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  b app.banners;
  v_new boolean := nullif(trim(coalesce(p_args ->> 'id', '')), '') is null;
  v_link jsonb;
begin
  if v_new then
    b.id := app.unique_id('BN-', 5, 'app.banners', 'id');
    b.kind := 'PICTURE';
    b.data := '{}';
    b.sort_order := coalesce((select max(sort_order) from app.banners), 0) + 1;
    b.link_type := 'NONE';
    b.active := true;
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
    link_id = excluded.link_id, active = excluded.active, starts_at = excluded.starts_at,
    ends_at = excluded.ends_at, updated_at = excluded.updated_at;
  return app.admin_banner_json(b);
end $$;

create function app.op_admin_delete_banner(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  delete from app.banners where id = upper(trim(coalesce(p_args ->> 'id', ''))) and kind = 'PICTURE';
  if not found then
    perform app.fail('NOT_FOUND', 'Banner not found.');
  end if;
  return 'null'::jsonb;
end $$;

-- `ids`: every picture banner's id once, in the new order.
create function app.op_admin_reorder_banners(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_ids text[] := app.arg_order(p_args, 'ids',
                                (select coalesce(array_agg(id), '{}') from app.banners where kind = 'PICTURE'));
begin
  update app.banners b set sort_order = x.n, updated_at = app.clock()
  from unnest(v_ids) with ordinality as x(id, n)
  where b.id = x.id;
  return app.op_admin_list_banners(p_user, '{}');
end $$;

-- ================================================================ admin: PDFs

-- The panel's AdminBrochure.
create function app.admin_brochure_json(c app.content) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'order', c.sort_order, 'title', c.data ->> 'title', 'category', c.data ->> 'category',
    'kind', c.data ->> 'kind', 'docId', c.data ->> 'docId',
    'pages', (c.data ->> 'pages')::integer, 'sizeMb', (c.data ->> 'sizeMb')::numeric,
    'file', app.pdf_file_json(c.data ->> 'docId'))
$$;

-- Every uploadable PDF: the "All products" catalogue, each group's catalogue, and the brochures.
create function app.op_admin_list_pdfs(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'catalogue', app.pdf_file_json('catalogue'),
    'groups', (select coalesce(jsonb_agg(jsonb_build_object(
                 'groupId', g.id, 'name', g.name, 'docId', g.doc_id, 'file', app.pdf_file_json(g.doc_id))
                 order by g.sort_order, g.id), '[]')
               from app.product_groups g),
    'brochures', (select coalesce(jsonb_agg(app.admin_brochure_json(c) order by c.sort_order, c.id), '[]')
                  from app.content c where c.kind = 'brochure'))
$$;

-- A group's catalogue PDF, or the "All products" catalogue with groupId 'all'. A group with no
-- document id yet gets its own id as one.
create function app.op_admin_set_group_pdf(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_group text := coalesce(p_args ->> 'groupId', '');
  v_doc text;
  g app.product_groups;
begin
  if v_group = 'all' then
    v_doc := 'catalogue';
  else
    select * into g from app.product_groups where id = v_group for update;
    if g.id is null then
      perform app.fail('NOT_FOUND', 'Group not found.');
    end if;
    v_doc := coalesce(g.doc_id, g.id);
    update app.product_groups set doc_id = v_doc, updated_at = app.clock() where id = g.id;
  end if;
  perform app.save_pdf(v_doc, p_args);
  return app.pdf_file_json(v_doc);
end $$;

-- Removes the upload; the app goes back to the bundled sample, if there is one.
create function app.op_admin_clear_group_pdf(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_group text := coalesce(p_args ->> 'groupId', '');
  g app.product_groups;
begin
  if v_group = 'all' then
    delete from app.pdf_files where doc_id = 'catalogue';
    return 'null'::jsonb;
  end if;
  select * into g from app.product_groups where id = v_group for update;
  if g.id is null then
    perform app.fail('NOT_FOUND', 'Group not found.');
  end if;
  delete from app.pdf_files where doc_id = g.doc_id;
  -- A document id that only pointed at the upload goes too, so the app shows no PDF row.
  update app.product_groups set updated_at = app.clock(),
    doc_id = case when exists (select 1 from app.content where kind = 'document' and id = g.doc_id)
                  then g.doc_id end
  where id = g.id;
  return 'null'::jsonb;
end $$;

-- Creates a brochure (no `id`: title, category, kind and the file are required) or changes one
-- (only the fields present; a new file needs path, pages and sizeMb together).
create function app.op_admin_save_brochure(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  c app.content;
  v_new boolean := nullif(trim(coalesce(p_args ->> 'id', '')), '') is null;
begin
  if v_new then
    c.kind := 'brochure';
    c.id := app.unique_id('brochure-', 5, 'app.content', 'id');
    c.sort_order := coalesce((select max(sort_order) from app.content where kind = 'brochure'), 0) + 1;
    c.data := jsonb_build_object('id', c.id, 'docId', c.id);
  else
    select * into c from app.content where kind = 'brochure' and id = trim(p_args ->> 'id') for update;
    if c.id is null then
      perform app.fail('NOT_FOUND', 'Brochure not found.');
    end if;
  end if;
  if v_new or p_args ? 'title' then
    c.data := c.data || jsonb_build_object('title', app.arg_text(p_args, 'title', 80));
  end if;
  if v_new or p_args ? 'category' then
    c.data := c.data || jsonb_build_object('category', app.arg_text(p_args, 'category', 40));
  end if;
  if v_new or p_args ? 'kind' then
    c.data := c.data || jsonb_build_object('kind', app.arg_kind(p_args));
  end if;
  if v_new or p_args ? 'path' then
    perform app.save_pdf(c.data ->> 'docId', p_args);
    c.data := c.data || jsonb_build_object('pages', (p_args ->> 'pages')::integer,
                                           'sizeMb', round((p_args ->> 'sizeMb')::numeric, 2));
  end if;
  insert into app.content select (c).*
  on conflict (kind, id) do update set data = excluded.data;
  return app.admin_brochure_json(c);
end $$;

-- Removes the brochure and its upload.
create function app.op_admin_delete_brochure(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  c app.content;
begin
  delete from app.content where kind = 'brochure' and id = trim(coalesce(p_args ->> 'id', '')) returning * into c;
  if c.id is null then
    perform app.fail('NOT_FOUND', 'Brochure not found.');
  end if;
  delete from app.pdf_files f where f.doc_id = c.data ->> 'docId'
    and not exists (select 1 from app.content d where d.kind = 'brochure' and d.data ->> 'docId' = f.doc_id);
  return 'null'::jsonb;
end $$;

-- ================================================================ admin: catalogue

-- The panel's GroupRow.
create function app.admin_group_row(g app.product_groups) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'name', g.name, 'kind', g.kind, 'sortOrder', g.sort_order,
    'defaultPoints', g.default_points, 'dealerDefaultPoints', g.dealer_default_points,
    'visible', g.visible, 'keywords', to_jsonb(g.keywords),
    'productCount', (select count(*) from app.skus s where s.group_id = g.id),
    'earningCount', (select count(*) from app.skus s
                     where s.group_id = g.id and s.active and app.sku_points(s) > 0),
    'updatedAt', app.iso(g.updated_at))
$$;

-- The panel's ProductRow.
create function app.admin_product_row(s app.skus) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'id', s.id, 'qrNo', s.qr_no, 'groupId', s.group_id, 'series', nullif(s.series, ''),
           'name', s.name, 'fullName', s.full_name, 'earnsPoints', s.earns_points, 'active', s.active,
           'codesIssued', k.issued, 'codesUsed', k.used,
           'boxCodesIssued', bk.issued, 'boxCodesUsed', bk.used))
         -- Present even when empty or null.
         || jsonb_build_object(
           'description', s.description, 'specs', s.specs,
           'points', s.points,
           'effectivePoints', case when s.active and app.sku_points(s) > 0 then app.sku_points(s) end,
           'dealerPoints', s.dealer_points,
           'effectiveDealerPoints', case when s.active and app.sku_dealer_points(s) > 0
                                         then app.sku_dealer_points(s) end,
           'mrp', s.mrp)
  from qr.code_counts(s.id) k, qr.box_code_counts(s.id) bk
$$;

-- Every group, and one group's products in display order.
create or replace function app.op_admin_list_products(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_group text := nullif(trim(coalesce(p_args ->> 'groupId', '')), '');
begin
  return jsonb_build_object(
    'groups', (select coalesce(jsonb_agg(app.admin_group_row(g) order by g.sort_order, g.id), '[]')
               from app.product_groups g),
    'products', (select coalesce(jsonb_agg(app.admin_product_row(s) order by s.sort_order, s.id), '[]')
                 from app.skus s where s.group_id = v_group));
end $$;

-- A group's id is made from its name ("LED Lights" → led-lights) and never changes. New groups go
-- last.
create function app.op_admin_create_group(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  g app.product_groups;
begin
  g.name := app.arg_text(p_args, 'name', 60);
  g.id := trim(both '-' from left(trim(both '-' from regexp_replace(lower(g.name), '[^a-z]+', '-', 'g')), 30));
  if g.id !~ '^[a-z-]{2,30}$' then
    perform app.fail('VALIDATION', 'Use at least two letters in the name.', '{"field":"name"}');
  end if;
  if g.id = 'all' or exists (select 1 from app.product_groups where id = g.id) then
    perform app.fail('VALIDATION', 'A group with this name already exists.', '{"field":"name","reason":"taken"}');
  end if;
  -- Its catalogue PDF will be saved under its id (admin_set_group_pdf), so the id can't be one a
  -- document already uses: 'catalogue' (All products), another group's, or a brochure's. Otherwise
  -- uploading the group's PDF would replace that document's.
  if g.id = 'catalogue'
     or exists (select 1 from app.product_groups where doc_id = g.id)
     or exists (select 1 from app.content
                where (kind = 'document' and id = g.id) or (kind = 'brochure' and data ->> 'docId' = g.id))
     or exists (select 1 from app.pdf_files where doc_id = g.id) then
    perform app.fail('VALIDATION', 'This name is already used by a catalogue or brochure. Choose another.',
                     '{"field":"name","reason":"taken"}');
  end if;
  g.kind := app.arg_kind(p_args);
  g.keywords := case when p_args ? 'keywords' then app.arg_keywords(p_args) else '{}' end;
  g.visible := case when p_args ? 'visible' then app.arg_bool(p_args, 'visible') else true end;
  g.sort_order := coalesce((select max(sort_order) from app.product_groups), 0) + 1;
  g.updated_at := app.clock();
  insert into app.product_groups (id, name, kind, sort_order, keywords, visible, updated_at)
  values (g.id, g.name, g.kind, g.sort_order, g.keywords, g.visible, g.updated_at)
  returning * into g;
  return app.admin_group_row(g);
end $$;

-- Only the fields present change. Points stay on admin_set_group_points.
create function app.op_admin_update_group(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  g app.product_groups;
begin
  select * into g from app.product_groups where id = coalesce(p_args ->> 'groupId', '') for update;
  if g.id is null then
    perform app.fail('NOT_FOUND', 'Group not found.');
  end if;
  if p_args ? 'name' then g.name := app.arg_text(p_args, 'name', 60); end if;
  if p_args ? 'kind' then g.kind := app.arg_kind(p_args); end if;
  if p_args ? 'keywords' then g.keywords := app.arg_keywords(p_args); end if;
  if p_args ? 'visible' then g.visible := app.arg_bool(p_args, 'visible'); end if;
  update app.product_groups set name = g.name, kind = g.kind, keywords = g.keywords, visible = g.visible,
                                updated_at = app.clock()
  where id = g.id
  returning * into g;
  return app.admin_group_row(g);
end $$;

-- `ids`: every group's id once, in the new order. Returns every GroupRow.
create function app.op_admin_reorder_groups(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_ids text[] := app.arg_order(p_args, 'ids', (select coalesce(array_agg(id), '{}') from app.product_groups));
begin
  update app.product_groups g set sort_order = x.n
  from unnest(v_ids) with ordinality as x(id, n)
  where g.id = x.id;
  return (select coalesce(jsonb_agg(app.admin_group_row(g) order by g.sort_order, g.id), '[]')
          from app.product_groups g);
end $$;

-- Only an empty group can go.
create function app.op_admin_delete_group(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  g app.product_groups;
  v_count integer;
begin
  select * into g from app.product_groups where id = coalesce(p_args ->> 'groupId', '') for update;
  if g.id is null then
    perform app.fail('NOT_FOUND', 'Group not found.');
  end if;
  select count(*) into v_count from app.skus where group_id = g.id;
  if v_count > 0 then
    perform app.fail('INVALID_STATE', 'Move or hide its ' || v_count || ' products first: a group with products can''t be deleted.',
                     jsonb_build_object('productCount', v_count));
  end if;
  if g.doc_id is not null and not exists (select 1 from app.content where kind = 'document' and id = g.doc_id) then
    delete from app.pdf_files where doc_id = g.doc_id;
  end if;
  delete from app.product_groups where id = g.id;
  return 'null'::jsonb;
end $$;

-- Points for a whole group: `points` (electricians) and `dealerPoints` (box scans). Only the
-- fields present change; null clears one (products without their own points stop earning it).
create or replace function app.op_admin_set_group_points(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  g app.product_groups;
begin
  select * into g from app.product_groups where id = p_args ->> 'categoryId' for update;
  if g.id is null then
    perform app.fail('NOT_FOUND', 'Category not found.');
  end if;
  if p_args ? 'points' then g.default_points := app.arg_points(p_args, 'points'); end if;
  if p_args ? 'dealerPoints' then g.dealer_default_points := app.arg_points(p_args, 'dealerPoints'); end if;
  update app.product_groups
  set default_points = g.default_points, dealer_default_points = g.dealer_default_points, updated_at = app.clock()
  where id = g.id
  returning * into g;
  return app.category_json(g) || jsonb_build_object('defaultPoints', g.default_points,
                                                    'dealerDefaultPoints', g.dealer_default_points);
end $$;

-- Only the fields present change; "points", "dealerPoints", "mrp" and "series" null clear them.
-- The model number and QR number never change.
create or replace function app.op_admin_update_product(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.skus;
begin
  select * into s from app.skus where id = upper(trim(coalesce(p_args ->> 'productId', ''))) for update;
  if s.id is null then
    perform app.fail('NOT_FOUND', 'Product not found.');
  end if;
  if p_args ? 'points' then s.points := app.arg_points(p_args, 'points'); end if;
  if p_args ? 'dealerPoints' then s.dealer_points := app.arg_points(p_args, 'dealerPoints'); end if;
  if p_args ? 'mrp' then
    s.mrp := case when jsonb_typeof(p_args -> 'mrp') = 'null' then null
                  else app.arg_int(p_args, 'mrp', 0, 100000000) end;
  end if;
  if p_args ? 'earnsPoints' then
    s.earns_points := coalesce((p_args ->> 'earnsPoints')::boolean, true);
  end if;
  if p_args ? 'active' then
    s.active := coalesce((p_args ->> 'active')::boolean, true);
  end if;
  if p_args ? 'name' then s.name := app.arg_text(p_args, 'name', 80); end if;
  if p_args ? 'fullName' then s.full_name := app.arg_text(p_args, 'fullName', 200); end if;
  if p_args ? 'series' then s.series := app.arg_text(p_args, 'series', 40, false); end if;
  if p_args ? 'description' then s.description := coalesce(app.arg_text(p_args, 'description', 2000, false), ''); end if;
  if p_args ? 'specs' then s.specs := app.arg_specs(p_args); end if;
  if p_args ? 'groupId' and p_args ->> 'groupId' is distinct from s.group_id then
    if not exists (select 1 from app.product_groups where id = p_args ->> 'groupId') then
      perform app.fail('VALIDATION', 'Choose a group.', '{"field":"groupId"}');
    end if;
    s.group_id := p_args ->> 'groupId';
    s.sort_order := coalesce((select max(sort_order) from app.skus where group_id = s.group_id), 0) + 1;
  end if;
  update app.skus set
    points = s.points, dealer_points = s.dealer_points, mrp = s.mrp, earns_points = s.earns_points,
    active = s.active, name = s.name, full_name = s.full_name, series = s.series,
    description = s.description, specs = s.specs, group_id = s.group_id, sort_order = s.sort_order
  where id = s.id;
  return app.product_json(s);
end $$;

-- A new model number. Its QR number is the next after the highest ever given, so a number is never
-- reused. It goes last in its group.
create function app.op_admin_create_product(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.skus;
begin
  s.id := upper(trim(coalesce(p_args ->> 'id', '')));
  if s.id !~ '^P-\d{3,4}[A-Z]?$' then
    perform app.fail('VALIDATION', 'Use a model number like P-1107.', '{"field":"id"}');
  end if;
  s.group_id := coalesce(p_args ->> 'groupId', '');
  if not exists (select 1 from app.product_groups where id = s.group_id) then
    perform app.fail('VALIDATION', 'Choose a group.', '{"field":"groupId"}');
  end if;
  s.name := app.arg_text(p_args, 'name', 80);
  s.full_name := coalesce(app.arg_text(p_args, 'fullName', 200, false), s.name);
  s.series := app.arg_text(p_args, 'series', 40, false);
  s.description := coalesce(app.arg_text(p_args, 'description', 2000, false), '');
  s.specs := case when p_args ? 'specs' then app.arg_specs(p_args) else '[]' end;
  s.points := case when p_args ? 'points' then app.arg_points(p_args, 'points') end;
  s.dealer_points := case when p_args ? 'dealerPoints' then app.arg_points(p_args, 'dealerPoints') end;
  s.mrp := case when jsonb_typeof(p_args -> 'mrp') = 'number' then app.arg_int(p_args, 'mrp', 0, 100000000) end;
  s.earns_points := case when p_args ? 'earnsPoints' then app.arg_bool(p_args, 'earnsPoints') else true end;
  s.active := case when p_args ? 'active' then app.arg_bool(p_args, 'active') else true end;
  -- One product at a time, so two new products can't take the same number.
  lock table app.skus in share row exclusive mode;
  if exists (select 1 from app.skus where id = s.id) then
    perform app.fail('VALIDATION', 'This model number already exists.', '{"field":"id","reason":"taken"}');
  end if;
  s.qr_no := coalesce((select max(qr_no) from app.skus), -1) + 1;
  if s.qr_no > 1023 then
    perform app.fail('INVALID_STATE', 'No QR numbers are left for new products.');
  end if;
  s.sort_order := coalesce((select max(sort_order) from app.skus where group_id = s.group_id), 0) + 1;
  insert into app.skus select (s).* returning * into s;
  return app.admin_product_row(s);
end $$;

-- As in 20261129000011_admin.sql, plus `boxUsed`: the batch's box codes already scanned.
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
             'voided', b.voided_at is not null, 'voidedAt', app.iso(b.voided_at), 'used', b.used,
             'boxUsed', b.box_used)),
           b.created_at, b.batch_id)::app.page_row
         order by b.created_at desc, b.batch_id desc)
  into v_rows
  from qr.list_batches(v_sku, cur.c_at, cur.c_id, 51) b
  join app.skus s on s.id = b.product_id;
  return app.page_json(v_rows);
end $$;

-- ================================================================ storage (ADR-0012 §5)

-- Bytes per bucket, for the panel's storage meter. `capBytes` applies to banners and catalogue
-- PDFs together (`customisationBytes`).
create function app.op_admin_storage_usage(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return jsonb_build_object(
    'buckets', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', b.id, 'public', coalesce(b.public, false), 'files', x.files, 'bytes', x.bytes,
                  'fileSizeLimit', b.file_size_limit) order by b.id), '[]')
                from storage.buckets b
                cross join lateral (select count(*) as files,
                                           coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes
                                    from storage.objects o where o.bucket_id = b.id) x),
    'customisationBytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0)
                           from storage.objects o where o.bucket_id in ('banners', 'catalogue')),
    'capBytes', app.setting_int('customisation_storage_cap_mb')::bigint * 1048576);
end $$;

-- The public `banners` bucket for pictures (300 KB), and the public `catalogue` bucket, now PDFs
-- only (8 MB). Only admins may add, replace, delete or list files in either; anyone can download
-- them by their public URL. Skipped where there is no Storage, like 20261128000010_storage.sql.
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
    ('banners',   'banners',   true, 307200,  '{image/jpeg,image/png,image/webp}'),
    ('catalogue', 'catalogue', true, 8388608, '{application/pdf}')
  on conflict (id) do update set
    public = excluded.public, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  create policy "pantan: admins list customisation files" on storage.objects
    for select to authenticated
    using (bucket_id in ('banners', 'catalogue') and (select app.is_admin()));

  create policy "pantan: admins upload customisation files" on storage.objects
    for insert to authenticated
    with check (bucket_id in ('banners', 'catalogue') and (select app.is_admin()));

  create policy "pantan: admins replace customisation files" on storage.objects
    for update to authenticated
    using (bucket_id in ('banners', 'catalogue') and (select app.is_admin()))
    with check (bucket_id in ('banners', 'catalogue') and (select app.is_admin()));

  create policy "pantan: admins delete customisation files" on storage.objects
    for delete to authenticated
    using (bucket_id in ('banners', 'catalogue') and (select app.is_admin()));
end $$;

-- ================================================================ limits

insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('admin_list_banners',    'admin', null, 60, 3000, null, null, false),
  ('admin_save_banner',     'admin', null, 30, 500,  null, null, true),
  ('admin_delete_banner',   'admin', null, 30, 500,  null, null, true),
  ('admin_reorder_banners', 'admin', null, 30, 500,  null, null, true),
  ('admin_list_pdfs',       'admin', null, 60, 3000, null, null, false),
  ('admin_set_group_pdf',   'admin', null, 30, 500,  null, null, true),
  ('admin_clear_group_pdf', 'admin', null, 30, 500,  null, null, true),
  ('admin_save_brochure',   'admin', null, 30, 500,  null, null, true),
  ('admin_delete_brochure', 'admin', null, 30, 500,  null, null, true),
  ('admin_create_group',    'admin', null, 30, 500,  null, null, true),
  ('admin_update_group',    'admin', null, 60, 2000, null, null, true),
  ('admin_reorder_groups',  'admin', null, 30, 500,  null, null, true),
  ('admin_delete_group',    'admin', null, 30, 500,  null, null, true),
  ('admin_create_product',  'admin', null, 30, 500,  null, null, true),
  ('admin_storage_usage',   'admin', null, 30, 1000, null, null, false);

-- ================================================================ lock everything down

-- As in 20261129000011_admin.sql: no API role can touch a table or call anything but public.api,
-- except the two checks Storage's policies call.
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
