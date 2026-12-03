-- Read-only counts over product codes, for the admin panel (ADR-0011). Part of the QR module
-- (ADR-0006), because only the module reads its tables. Nothing here validates, issues or uses a
-- code: it only counts what 20261128000004_qr.sql recorded. The panel's operations in
-- 20261129000011_admin.sql call these.

-- Used codes per product, and per batch (a serial range of one product).
create index used_by_sku_serial on qr.used (sku_id, serial);
-- Codes one user has scanned. Also backs the foreign key to app.profiles.
create index used_by_user on qr.used (used_by);
-- Codes used since a moment: the dashboard's "today", without reading every used code.
create index used_by_time on qr.used (used_at);

-- Product codes used since a moment: the dashboard's "today".
create function qr.codes_used_since(p_at timestamptz) returns bigint
language sql stable set search_path = '' as $$
  select count(*) from qr.used u where u.used_at >= p_at
$$;

-- How many product codes one user has scanned.
create function qr.codes_scanned_by(p_uid uuid) returns bigint
language sql stable set search_path = '' as $$
  select count(*) from qr.used u where u.used_by = p_uid
$$;

-- A product's codes: issued (in batches that aren't voided) and used (from any batch).
create function qr.code_counts(p_sku_id text, out issued bigint, out used bigint)
language sql stable set search_path = '' as $$
  select (select coalesce(sum(b.count), 0)::bigint from qr.batches b
          where b.sku_id = p_sku_id and b.voided_at is null),
         (select count(*) from qr.used u where u.sku_id = p_sku_id)
$$;

-- Up to p_limit batches (at most 51), newest first, after the row (p_after_at, p_after_id) of the
-- previous page; one product's, or every product's when p_sku_id is null. `used` counts the
-- batch's codes already scanned.
create function qr.list_batches(p_sku_id text, p_after_at timestamptz, p_after_id text, p_limit integer)
returns table (batch_id text, product_id text, first_serial integer, code_count integer,
               created_at timestamptz, created_by text, voided_at timestamptz, used bigint)
language sql stable set search_path = '' as $$
  select b.id, b.sku_id, b.first_serial, b.count, b.created_at, b.created_by, b.voided_at,
         (select count(*) from qr.used u
          where u.sku_id = b.sku_id and u.serial >= b.first_serial and u.serial < b.first_serial + b.count)
  from qr.batches b
  where (p_sku_id is null or b.sku_id = p_sku_id)
    and (p_after_at is null or (b.created_at, b.id) < (p_after_at, p_after_id))
  order by b.created_at desc, b.id desc
  limit least(p_limit, 51)
$$;

-- Like everything in the qr schema: not callable by the API roles.
revoke all on all functions in schema qr from public, anon, authenticated;
