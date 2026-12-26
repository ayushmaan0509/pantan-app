-- ADR-0026: one dealer code per carton, a changeable code prefix, and product pictures.
--
-- Part of the QR module (ADR-0006): with 20261128000004_qr.sql, 20261129000012_admin_qr.sql,
-- 20261201000015_box_qr.sql and 20261217000021_batch_switch_qr.sql, the only code that issues,
-- checks, uses or counts codes. The file name ends in _qr.sql for that reason (security.test.ts).
-- The app-schema parts at the end (products, pictures, the panel's operations) only call qr.*
-- functions; they never read the module's tables.
--
-- 1. Cartons. A product has units_per_carton (1–2,000, default 1 = one dealer code per box, as
--    before). A batch of N product (electrician) codes issues ceil(N / units) dealer codes, still in
--    the top half of the serials: product serials F … F+N−1, dealer serials F+2²⁴ … F+2²⁴+C−1. A
--    batch records the ratio and its carton count when it's made; every batch made before this
--    migration has C = N, ratio 1, so its codes work exactly as before.
-- 2. Prefix. Codes read <prefix>-XXXX-XXXX-XXXX. The prefix (PAN, changeable by the admin for new
--    batches) is recorded on each batch; a code is valid only with its own batch's prefix, so no
--    code has two valid spellings. The signed 12 characters are unchanged. Every prefix ever set
--    is kept in qr.prefixes. app.normalise_code / app.parse_qr read any [A-Z]{2,4}-XXXX-XXXX-XXXX.
-- 3. Products: units per carton and an optional picture (the public `products` bucket, 60 KB,
--    JPG/PNG/WebP, admins only). The app's Product gains an optional imageUrl.

-- ================================================================ QR module: tables

-- Every prefix ever set, newest last; the newest is the one new batches get.
create table qr.prefixes (
  id     integer generated always as identity primary key,
  prefix text not null check (prefix ~ '^[A-Z]{2,4}$'),
  set_at timestamptz not null,
  set_by text check (length(set_by) <= 254)
);

insert into qr.prefixes (prefix, set_at, set_by)
select 'PAN', coalesce(min(created_at), app.clock()), 'system' from qr.batches;

-- Each batch keeps the prefix, ratio and carton count it was made with. Existing batches: PAN,
-- 1 per carton, as many dealer codes as product codes.
alter table qr.batches
  add column prefix text not null default 'PAN' check (prefix ~ '^[A-Z]{2,4}$'),
  add column units_per_carton integer not null default 1 check (units_per_carton between 1 and 2000),
  add column carton_count integer;

update qr.batches set carton_count = count;

alter table qr.batches
  alter column carton_count set not null,
  add constraint batches_carton_count check (carton_count between 1 and count);

-- A batch inserted without its carton count gets ceil(count / units_per_carton).
create function qr.batch_carton_count() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.carton_count := coalesce(new.carton_count, (new.count + new.units_per_carton - 1) / new.units_per_carton);
  return new;
end $$;

create trigger batches_carton_count before insert on qr.batches
  for each row execute function qr.batch_carton_count();

-- ================================================================ QR module: prefix

-- The prefix new batches get.
create function qr.current_prefix() returns text
language sql stable set search_path = '' as $$
  select p.prefix from qr.prefixes p order by p.id desc limit 1
$$;

-- Prefixes of IDs the system gives people and records (ADR-0026 §2): a code never looks like one.
create function qr.reserved_prefixes() returns text[]
language sql immutable set search_path = '' as $$
  select array['AP', 'BN', 'CL', 'DL', 'DR', 'DS', 'EL', 'ER', 'GF', 'GR', 'RD', 'ST']
$$;

-- Sets the prefix for new batches. Batches already made keep theirs. Setting the current prefix
-- again changes nothing.
create function qr.set_prefix(p_prefix text, p_by text) returns void
language plpgsql set search_path = '' as $$
declare
  v text := upper(trim(coalesce(p_prefix, '')));
begin
  if v !~ '^[A-Z]{2,4}$' then
    perform app.fail('VALIDATION', 'Use 2 to 4 capital letters, A to Z.', '{"field":"prefix"}');
  end if;
  if v = any (qr.reserved_prefixes()) then
    perform app.fail('VALIDATION', v || ' starts IDs the app gives people or records. Choose another prefix.',
                     '{"field":"prefix","reason":"reserved"}');
  end if;
  -- One change at a time, so "the newest row" is always the prefix in force.
  lock table qr.prefixes in share row exclusive mode;
  if v = qr.current_prefix() then
    return;
  end if;
  insert into qr.prefixes (prefix, set_at, set_by) values (v, app.clock(), left(p_by, 254));
end $$;

-- The panel's QrSettings: the prefix in force, the prefixes on batches (printed labels), the
-- last 50 changes, and the prefixes that can't be used.
create function qr.prefix_settings() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'prefix', qr.current_prefix(),
    'inUse', (select coalesce(jsonb_agg(jsonb_build_object('prefix', x.prefix, 'batches', x.n)
                                        order by x.first, x.prefix), '[]')
              from (select b.prefix, count(*) as n, min(b.created_at) as first
                    from qr.batches b group by b.prefix) x),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('prefix', h.prefix, 'setAt', app.iso(h.set_at),
                                                             'setBy', coalesce(h.set_by, 'system'))
                                          order by h.id desc), '[]')
                from (select * from qr.prefixes order by id desc limit 50) h),
    'reserved', to_jsonb(qr.reserved_prefixes()))
$$;

-- ================================================================ QR module: codes

-- A code with the given prefix. The prefix isn't signed; the batch it belongs to fixes it.
create function qr.code_for(p_qr_no integer, p_serial integer, p_prefix text) returns text
language sql stable set search_path = '' as $$
  select p_prefix || '-' || substr(s, 1, 4) || '-' || substr(s, 5, 4) || '-' || substr(s, 9, 4)
  from (select qr.b32_encode(p_qr_no, 2) || qr.b32_encode(p_serial, 5)
               || qr.b32_encode(qr.signature(p_qr_no, p_serial), 5) as s) t
$$;

-- As in 20261128000004_qr.sql: a PAN- code. Kept for callers that don't name a prefix.
create or replace function qr.code_for(p_qr_no integer, p_serial integer) returns text
language sql stable set search_path = '' as $$
  select qr.code_for(p_qr_no, p_serial, 'PAN')
$$;

-- As in 20261128000004_qr.sql, except that any 2–4 letter prefix is read (the batch check decides
-- whether it's the right one). `valid` is false if the signature doesn't match.
create or replace function qr.decode(p_code text, out qr_no integer, out serial integer, out valid boolean)
language plpgsql stable set search_path = '' as $$
declare
  m text[] := regexp_match(coalesce(p_code, ''), '^[A-Z]{2,4}-([0-9A-Z]{4})-([0-9A-Z]{4})-([0-9A-Z]{4})$');
  s text;
  sig bigint;
begin
  valid := false;
  if m is null then
    return;
  end if;
  s := m[1] || m[2] || m[3];
  qr_no := qr.b32_decode(substr(s, 1, 2));
  serial := qr.b32_decode(substr(s, 3, 5));
  sig := qr.b32_decode(substr(s, 8, 5));
  valid := qr_no is not null and serial is not null and sig is not null
           and sig = qr.signature(qr_no, serial);
end $$;

-- As in 20261201000015_box_qr.sql (role, valid code, issued and not voided, the right kind for the
-- scanner, not used, eligible), except that the code must carry its batch's prefix, and a dealer
-- code must fall within the batch's cartons.
create or replace function qr.check(p_actor app.profiles, p_code text, out code text, out sku app.skus)
language plpgsql stable set search_path = '' as $$
declare
  d record;
  b qr.batches;
  u qr.used;
  v_box boolean;
  v_serial integer;
  v_points integer;
begin
  if p_actor.role is null or p_actor.role not in ('ELECTRICIAN', 'DEALER') then
    perform app.fail('WRONG_ROLE', 'Only electricians and dealers scan product QR codes.');
  end if;
  d := qr.decode(p_code);
  if d.valid then
    v_box := d.serial >= qr.box_offset();
    v_serial := d.serial - case when v_box then qr.box_offset() else 0 end;
    select * into sku from app.skus s where s.qr_no = d.qr_no;
    select * into b from qr.batches x
    where x.sku_id = sku.id
      and x.prefix = split_part(p_code, '-', 1)
      and v_serial >= x.first_serial
      and v_serial < x.first_serial + case when v_box then x.carton_count else x.count end;
  end if;
  if b.id is null then
    perform app.fail('INVALID', 'This is not a Pantan product QR code.');
  end if;
  if b.voided_at is not null then
    perform app.fail('INVALID', 'This QR code is no longer valid.', '{"reason":"VOID"}');
  end if;
  if v_box and p_actor.role = 'ELECTRICIAN' then
    perform app.fail('WRONG_CODE_KIND', 'This is the dealer''s box code. Scan the code inside the box.',
                     '{"kind":"BOX"}');
  end if;
  if not v_box and p_actor.role = 'DEALER' then
    perform app.fail('WRONG_CODE_KIND', 'This code is for electricians.', '{"kind":"PRODUCT"}');
  end if;
  select * into u from qr.used x where x.code = p_code;
  if u.code is not null then
    perform app.fail('ALREADY_USED', 'This QR code was already used.', jsonb_build_object(
      'usedAt', app.iso(u.used_at),
      'byYou', u.used_by = p_actor.uid,
      'productName', sku.name));
  end if;
  v_points := case when v_box then app.sku_dealer_points(sku) else app.sku_points(sku) end;
  if not sku.active or coalesce(v_points, 0) <= 0 then
    perform app.fail('NOT_ELIGIBLE', 'This product is not part of the rewards program.',
                     jsonb_build_object('productName', sku.name));
  end if;
  code := p_code;
end $$;

-- As in 20261128000004_qr.sql, for a code with any prefix ever set (ProductDetail from a code).
create or replace function qr.sku_of(p_code text) returns text
language sql stable set search_path = '' as $$
  select s.id
  from (select app.normalise_code(p_code) as c) n
  cross join lateral qr.decode(n.c) d
  join app.skus s on s.qr_no = d.qr_no
  where d.valid and split_part(n.c, '-', 1) in (select p.prefix from qr.prefixes p)
$$;

-- ================================================================ QR module: batches

-- As in 20261201000015_box_qr.sql, plus the prefix in force and the product's units per carton:
-- N product codes and ceil(N / units) dealer codes.
create or replace function qr.issue_batch(p_sku_id text, p_count integer, p_by text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.skus;
  v_first integer;
  v_id text := app.unique_id('B-', 6, 'qr.batches', 'id');
begin
  select * into s from app.skus where id = p_sku_id for update;
  if s.id is null then
    perform app.fail('NOT_FOUND', 'Product not found.');
  end if;
  if p_count is null or p_count < 1 or p_count > 2000 then
    perform app.fail('VALIDATION', 'Generate 1 to 2,000 codes at a time.', '{"field":"count"}');
  end if;
  select coalesce(max(first_serial + count), 0) into v_first from qr.batches where sku_id = s.id;
  if v_first + p_count > qr.box_offset() then
    perform app.fail('INVALID_STATE', 'This product has no codes left to issue.');
  end if;
  insert into qr.batches (id, sku_id, first_serial, count, created_at, created_by, prefix, units_per_carton, carton_count)
  values (v_id, s.id, v_first, p_count, app.clock(), p_by, qr.current_prefix(), s.units_per_carton,
          (p_count + s.units_per_carton - 1) / s.units_per_carton);
  return qr.batch_json(v_id);
end $$;

-- As in 20261201000015_box_qr.sql, plus `prefix`, `unitsPerCarton` and `cartonCount`. `codes` are
-- the product (electrician) codes; `boxCodes` the dealer carton codes, cartonCount of them:
-- boxCodes[j] goes on the carton holding codes[j·units] … codes[j·units + units − 1].
create or replace function qr.batch_json(p_batch_id text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'batchId', b.id, 'productId', b.sku_id, 'firstSerial', b.first_serial, 'count', b.count,
    'voided', b.voided_at is not null,
    'prefix', b.prefix, 'unitsPerCarton', b.units_per_carton, 'cartonCount', b.carton_count,
    'codes', (select jsonb_agg(qr.code_for(s.qr_no, n, b.prefix) order by n)
              from generate_series(b.first_serial, b.first_serial + b.count - 1) n),
    'boxCodes', (select jsonb_agg(qr.code_for(s.qr_no, n + qr.box_offset(), b.prefix) order by n)
                 from generate_series(b.first_serial, b.first_serial + b.carton_count - 1) n))
  from qr.batches b join app.skus s on s.id = b.sku_id
  where b.id = p_batch_id
$$;

-- ================================================================ QR module: counts

-- As in 20261201000015_box_qr.sql: a product's dealer codes, now its batches' cartons.
create or replace function qr.box_code_counts(p_sku_id text, out issued bigint, out used bigint)
language sql stable set search_path = '' as $$
  select (select coalesce(sum(b.carton_count), 0)::bigint from qr.batches b
          where b.sku_id = p_sku_id and b.voided_at is null),
         (select count(*) from qr.used u where u.sku_id = p_sku_id and u.serial >= qr.box_offset())
$$;

-- As in 20261201000015_box_qr.sql, plus each batch's prefix, units per carton and carton count;
-- `box_used` counts its dealer codes scanned.
drop function qr.list_batches(text, timestamptz, text, integer);
create function qr.list_batches(p_sku_id text, p_after_at timestamptz, p_after_id text, p_limit integer)
returns table (batch_id text, product_id text, first_serial integer, code_count integer,
               created_at timestamptz, created_by text, voided_at timestamptz, used bigint, box_used bigint,
               prefix text, units_per_carton integer, carton_count integer)
language sql stable set search_path = '' as $$
  select b.id, b.sku_id, b.first_serial, b.count, b.created_at, b.created_by, b.voided_at,
         (select count(*) from qr.used u
          where u.sku_id = b.sku_id and u.serial >= b.first_serial and u.serial < b.first_serial + b.count),
         (select count(*) from qr.used u
          where u.sku_id = b.sku_id and u.serial >= b.first_serial + qr.box_offset()
            and u.serial < b.first_serial + b.carton_count + qr.box_offset()),
         b.prefix, b.units_per_carton, b.carton_count
  from qr.batches b
  where (p_sku_id is null or b.sku_id = p_sku_id)
    and (p_after_at is null or (b.created_at, b.id) < (p_after_at, p_after_id))
  order by b.created_at desc, b.id desc
  limit least(p_limit, 51)
$$;

-- ================================================================ reading codes

-- As in 20261223000029_electrician_el_ids.sql, except that a product or dealer code may carry any
-- 2–4 letter prefix (ADR-0026 §2); the QR module decides whether it's one in use. A code has twelve
-- characters after its prefix, an electrician's ID five digits and a partner's four, so none is
-- mistaken for another.
create or replace function app.normalise_code(p_raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  s text := upper(regexp_replace(coalesce(p_raw, ''), '\s+', '', 'g'));
  m text[];
begin
  m := regexp_match(s, '^([A-Z]{2,4})-?([0-9A-Z]{4})-?([0-9A-Z]{4})-?([0-9A-Z]{4})$');
  if m is not null then
    return m[1] || '-' || translate(m[2] || '-' || m[3] || '-' || m[4], 'ILO', '110');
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

-- As in 20261128000001_foundation.sql, except that a bare product code may carry any 2–4 letter
-- prefix. PANTAN:P:<code>, PANTAN:D:<DL-id>, PANTAN:S:<DS-id>, or a bare code; kind PRODUCT |
-- DEALER | DISTRIBUTOR | INVALID and the normalised id.
create or replace function app.parse_qr(p_payload text, out kind text, out id text)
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
  if code ~ '^[A-Z]{2,4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$' then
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

-- ================================================================ products

alter table app.skus
  add column units_per_carton integer not null default 1 check (units_per_carton between 1 and 2000),
  -- In the public `products` bucket; null = the app draws the product (ProductArt).
  add column image_path text check (length(image_path) <= 200);

-- { "unitsPerCarton": 20 }: a whole number from 1 to 2,000.
create function app.arg_units_per_carton(p_args jsonb) returns integer
language plpgsql immutable set search_path = '' as $$
declare
  v numeric;
begin
  if jsonb_typeof(p_args -> 'unitsPerCarton') is distinct from 'number' then
    perform app.fail('VALIDATION', 'Units per carton is a whole number from 1 to 2,000.', '{"field":"unitsPerCarton"}');
  end if;
  v := (p_args ->> 'unitsPerCarton')::numeric;
  if v <> trunc(v) or v < 1 or v > 2000 then
    perform app.fail('VALIDATION', 'Units per carton is a whole number from 1 to 2,000.', '{"field":"unitsPerCarton"}');
  end if;
  return v::integer;
end $$;

-- As in 20261128000006_earning.sql, plus `imageUrl` when Pantan has uploaded a picture (left out
-- otherwise: the app then draws the product, and apps without the field ignore it).
create or replace function app.product_json(s app.skus) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', s.id, 'name', s.name, 'fullName', s.full_name, 'category', s.group_id,
    'categoryName', g.name, 'series', s.series,
    'variant', s.id || coalesce(' · ' || s.series, ''),
    'kind', g.kind, 'points', coalesce(app.sku_points(s), 0), 'mrp', s.mrp,
    'earnsPoints', coalesce(app.sku_points(s), 0) > 0,
    'description', s.description, 'specs', s.specs, 'brochureDocId', s.brochure_doc_id,
    'brochureTitle', s.brochure_title, 'brochurePages', s.brochure_pages,
    'imageUrl', app.public_url('products', s.image_path)))
  from app.product_groups g where g.id = s.group_id
$$;

-- As in 20261201000017_customisation.sql, plus `unitsPerCarton`, `imagePath` and `imageUrl`
-- (null when there's no picture). boxCodesIssued now counts dealer carton codes.
create or replace function app.admin_product_row(s app.skus) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'id', s.id, 'qrNo', s.qr_no, 'groupId', s.group_id, 'series', nullif(s.series, ''),
           'name', s.name, 'fullName', s.full_name, 'earnsPoints', s.earns_points, 'active', s.active,
           'codesIssued', k.issued, 'codesUsed', k.used,
           'boxCodesIssued', bk.issued, 'boxCodesUsed', bk.used,
           'unitsPerCarton', s.units_per_carton))
         -- Present even when empty or null.
         || jsonb_build_object(
           'description', s.description, 'specs', s.specs,
           'points', s.points,
           'effectivePoints', case when s.active and app.sku_points(s) > 0 then app.sku_points(s) end,
           'dealerPoints', s.dealer_points,
           'effectiveDealerPoints', case when s.active and app.sku_dealer_points(s) > 0
                                         then app.sku_dealer_points(s) end,
           'mrp', s.mrp,
           'imagePath', s.image_path,
           'imageUrl', app.public_url('products', s.image_path))
  from qr.code_counts(s.id) k, qr.box_code_counts(s.id) bk
$$;

-- As in 20261201000017_customisation.sql, plus `unitsPerCarton` (batches made afterwards) and
-- `imagePath` (a path in the `products` bucket, or null to go back to the drawn picture). Only the
-- fields present change; "points", "dealerPoints", "mrp", "series" and "imagePath" null clear them.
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
  if p_args ? 'unitsPerCarton' then s.units_per_carton := app.arg_units_per_carton(p_args); end if;
  if p_args ? 'imagePath' then
    s.image_path := case when jsonb_typeof(p_args -> 'imagePath') = 'null' then null
                         else app.arg_path(p_args, 'imagePath', 'jpe?g|png|webp') end;
  end if;
  update app.skus set
    points = s.points, dealer_points = s.dealer_points, mrp = s.mrp, earns_points = s.earns_points,
    active = s.active, name = s.name, full_name = s.full_name, series = s.series,
    description = s.description, specs = s.specs, group_id = s.group_id, sort_order = s.sort_order,
    units_per_carton = s.units_per_carton, image_path = s.image_path
  where id = s.id;
  return app.product_json(s);
end $$;

-- As in 20261201000017_customisation.sql, plus optional `unitsPerCarton` (default 1). A new
-- product has no picture; one is added with admin_update_product.
create or replace function app.op_admin_create_product(p_user app.profiles, p_args jsonb) returns jsonb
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
  s.units_per_carton := case when p_args ? 'unitsPerCarton' then app.arg_units_per_carton(p_args) else 1 end;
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

-- ================================================================ the panel's QR operations

-- As in 20261217000022_alerts_admin.sql, plus each batch's `prefix`, `unitsPerCarton` and
-- `cartonCount`.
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
             'active', b.voided_at is null, 'used', b.used, 'boxUsed', b.box_used,
             'prefix', b.prefix, 'unitsPerCarton', b.units_per_carton, 'cartonCount', b.carton_count)),
           b.created_at, b.batch_id)::app.page_row
         order by b.created_at desc, b.batch_id desc)
  into v_rows
  from qr.list_batches(v_sku, cur.c_at, cur.c_id, 51) b
  join app.skus s on s.id = b.product_id;
  return app.page_json(v_rows);
end $$;

-- QrSettings: { prefix, inUse: [{ prefix, batches }], history: [{ prefix, setAt, setBy }], reserved }.
create function app.op_admin_get_qr_settings(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select qr.prefix_settings()
$$;

-- { prefix } → QrSettings. New batches use it; batches already made (and their printed labels)
-- keep their own prefix and keep working.
create function app.op_admin_set_qr_prefix(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  perform qr.set_prefix(app.arg_text(p_args, 'prefix', 10), coalesce(auth.jwt() ->> 'email', 'admin'));
  return qr.prefix_settings();
end $$;

insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('admin_get_qr_settings', 'admin', null, 60, 3000, null, null, false),
  ('admin_set_qr_prefix',   'admin', null, 10, 100,  null, null, true);

-- ================================================================ storage: product pictures

-- The public `products` bucket (ADR-0026 §4): square product pictures, at most 60 KB, JPG, PNG or
-- WebP. Only admins may add, replace, delete or list files; anyone can download them by their
-- public URL. Skipped where there is no Storage, like 20261128000010_storage.sql.
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
    ('products', 'products', true, 61440, '{image/jpeg,image/png,image/webp}')
  on conflict (id) do update set
    public = excluded.public, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  create policy "pantan: admins list product pictures" on storage.objects
    for select to authenticated
    using (bucket_id = 'products' and (select app.is_admin()));

  create policy "pantan: admins upload product pictures" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'products' and (select app.is_admin()));

  create policy "pantan: admins replace product pictures" on storage.objects
    for update to authenticated
    using (bucket_id = 'products' and (select app.is_admin()))
    with check (bucket_id = 'products' and (select app.is_admin()));

  create policy "pantan: admins delete product pictures" on storage.objects
    for delete to authenticated
    using (bucket_id = 'products' and (select app.is_admin()));
end $$;

-- ================================================================ lock everything down

-- As in 20261223000031_dispute_messages.sql, plus row level security on the new table: no API role
-- can touch a table or call anything but public.api, except the two checks Storage's policies call.
-- The two svc_push_* functions are for the Edge Function (service role) only.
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
