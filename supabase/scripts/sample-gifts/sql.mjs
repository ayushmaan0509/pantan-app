/**
 * The SQL seed.mjs runs through the Management API (ADR-0024 §6), kept here so
 * supabase/tests/sample_gifts.test.ts can run exactly the same statements on PGlite.
 */

export const LIST_MAX = 20;
export const AUDIT_BY = 'sample-gifts script';

/** A SQL string literal. */
export const lit = (v) => `'${String(v).replaceAll("'", "''")}'`;

/** Which of app.gifts' columns this needs are there: `id` (migration 30) and `description` (32). */
export const COLUMNS_SQL = `
  select column_name from information_schema.columns
  where table_schema = 'app' and table_name = 'gifts' and column_name in ('id', 'description')`;

export const EXISTING_SQL = `select role, name from app.gifts`;

/**
 * Inserts one gift as admin_save_gift would (a GF- id, last in its role's order, on), unless the
 * role already has one by that name (any case) or has 20, and logs it in app.admin_audit as the
 * panel's own save is logged. Returns `id` of the new gift, or no row if it was skipped.
 */
export function insertGiftSql(role, g, imagePath) {
  return `
    with v (r, n, p, d, i) as (
      values (${lit(role)}, ${lit(g.name)}, ${Number(g.points)}::bigint, ${lit(g.description)}, ${lit(imagePath)})
    ), g as (
      insert into app.gifts (id, role, name, points, description, image_path, active, sort_order, created_at, updated_at)
      select app.unique_id('GF-', 5, 'app.gifts', 'id'), v.r, v.n, v.p, v.d, v.i, true,
             coalesce((select max(x.sort_order) from app.gifts x where x.role = v.r), 0) + 1, app.clock(), app.clock()
      from v
      where not exists (select 1 from app.gifts x where x.role = v.r and lower(x.name) = lower(v.n))
        and (select count(*) from app.gifts x where x.role = v.r) < ${LIST_MAX}
      returning id, role, name, points, description, image_path
    ), a as (
      insert into app.admin_audit (at, admin_uid, admin_email, op, args, outcome)
      select app.clock(), null, ${lit(AUDIT_BY)}, 'admin_save_gift',
             jsonb_build_object('role', g.role, 'name', g.name, 'points', g.points, 'description', g.description,
                                'imagePath', g.image_path, 'active', true),
             'ok'
      from g
    )
    select id from g`;
}

/** The picture's path in the `banners` bucket: the panel's gifts/<name>-<time>.<ext>, one per role. */
export const imagePath = (slug, role) => `gifts/${slug}-20261225-000000-${role === 'ELECTRICIAN' ? 'ele' : 'dlr'}.png`;
