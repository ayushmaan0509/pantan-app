-- Product QR codes learn a second kind: box codes (ADR-0013 §1). Part of the QR module (ADR-0006):
-- with 20261128000004_qr.sql and 20261129000012_admin_qr.sql, the only code that issues, checks,
-- uses or counts codes.
--
-- Both kinds look the same, PAN-XXXX-XXXX-XXXX. The 25-bit serial carries the kind:
--   0 … 2²⁴−1        product codes (inside the box), scanned by electricians
--   2²⁴ … 2²⁵−1      box codes (on top of the box), scanned by dealers: box serial = product
--                    serial + 2²⁴
-- The signature covers the serial, so a code's kind can't be changed without the secret key.
-- Batches keep issuing product serials below 2²⁴; a batch of N covers N product codes and the
-- matching N box codes (box code #k belongs with product code #k). Voiding a batch voids both.
-- Every code printed before this change is a product code.
--
-- Scanning the wrong kind is WRONG_CODE_KIND: a friendly message, not a failed attempt for the
-- caps, and the code isn't used up.

create function qr.box_offset() returns integer
language sql immutable set search_path = '' as $$
  select 16777216
$$;

-- Product serials stay in the bottom half. Every existing batch already does.
alter table qr.batches add constraint batches_product_serials check (first_serial + count <= 16777216);

-- ================================================================ checking

-- The checks shared by validate and consume, in order: role, valid code, issued and not voided,
-- the right kind for the scanner, not used, eligible. An electrician scans product codes and earns
-- the product's points; a dealer scans box codes and earns its dealer points.
create or replace function qr.check(p_actor app.profiles, p_code text, out code text, out sku app.skus)
language plpgsql stable set search_path = '' as $$
declare
  d record;
  b qr.batches;
  u qr.used;
  v_box boolean;
  v_points integer;
begin
  if p_actor.role is null or p_actor.role not in ('ELECTRICIAN', 'DEALER') then
    perform app.fail('WRONG_ROLE', 'Only electricians and dealers scan product QR codes.');
  end if;
  d := qr.decode(p_code);
  if d.valid then
    v_box := d.serial >= qr.box_offset();
    select * into sku from app.skus s where s.qr_no = d.qr_no;
    select * into b from qr.batches x
    where x.sku_id = sku.id
      and d.serial - case when v_box then qr.box_offset() else 0 end >= x.first_serial
      and d.serial - case when v_box then qr.box_offset() else 0 end < x.first_serial + x.count;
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

-- Read-only validation of a raw scan or typed code (dashes optional, or the PANTAN:P: payload).
-- qr.consume is unchanged: it re-runs qr.check, then records the code (box codes keep their
-- serial at 2²⁴ and above in qr.used).
create or replace function qr.validate(p_actor app.profiles, p_raw text, out code text, out sku app.skus)
language plpgsql stable set search_path = '' as $$
declare
  parsed record;
  v record;
begin
  if p_actor.role is null or p_actor.role not in ('ELECTRICIAN', 'DEALER') then
    perform app.fail('WRONG_ROLE', 'Only electricians and dealers scan product QR codes.');
  end if;
  parsed := app.parse_qr(p_raw);
  if parsed.kind <> 'PRODUCT' then
    perform app.fail('INVALID', 'This is not a Pantan product QR code.');
  end if;
  select * into v from qr.check(p_actor, parsed.id);
  code := v.code;
  sku := v.sku;
end $$;

-- ================================================================ batches (admin panel)

-- As before, but refuses a batch that would run past the product serials.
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
  insert into qr.batches (id, sku_id, first_serial, count, created_at, created_by)
  values (v_id, s.id, v_first, p_count, app.clock(), p_by);
  return qr.batch_json(v_id);
end $$;

-- `codes` are the product codes (inside the box), `boxCodes` the matching box codes (on top), in
-- the same order: boxCodes[k] goes on the box whose product carries codes[k].
create or replace function qr.batch_json(p_batch_id text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'batchId', b.id, 'productId', b.sku_id, 'firstSerial', b.first_serial, 'count', b.count,
    'voided', b.voided_at is not null,
    'codes', (select jsonb_agg(qr.code_for(s.qr_no, n) order by n)
              from generate_series(b.first_serial, b.first_serial + b.count - 1) n),
    'boxCodes', (select jsonb_agg(qr.code_for(s.qr_no, n + qr.box_offset()) order by n)
                 from generate_series(b.first_serial, b.first_serial + b.count - 1) n))
  from qr.batches b join app.skus s on s.id = b.sku_id
  where b.id = p_batch_id
$$;

-- ================================================================ counts (admin panel)

-- A product's product codes: issued (in batches that aren't voided) and used (from any batch).
create or replace function qr.code_counts(p_sku_id text, out issued bigint, out used bigint)
language sql stable set search_path = '' as $$
  select (select coalesce(sum(b.count), 0)::bigint from qr.batches b
          where b.sku_id = p_sku_id and b.voided_at is null),
         (select count(*) from qr.used u where u.sku_id = p_sku_id and u.serial < qr.box_offset())
$$;

-- The same for its box codes. Every batch issues as many box codes as product codes.
create function qr.box_code_counts(p_sku_id text, out issued bigint, out used bigint)
language sql stable set search_path = '' as $$
  select (select coalesce(sum(b.count), 0)::bigint from qr.batches b
          where b.sku_id = p_sku_id and b.voided_at is null),
         (select count(*) from qr.used u where u.sku_id = p_sku_id and u.serial >= qr.box_offset())
$$;

-- As before, with `used` counting the batch's product codes scanned and `box_used` its box codes.
drop function qr.list_batches(text, timestamptz, text, integer);
create function qr.list_batches(p_sku_id text, p_after_at timestamptz, p_after_id text, p_limit integer)
returns table (batch_id text, product_id text, first_serial integer, code_count integer,
               created_at timestamptz, created_by text, voided_at timestamptz, used bigint, box_used bigint)
language sql stable set search_path = '' as $$
  select b.id, b.sku_id, b.first_serial, b.count, b.created_at, b.created_by, b.voided_at,
         (select count(*) from qr.used u
          where u.sku_id = b.sku_id and u.serial >= b.first_serial and u.serial < b.first_serial + b.count),
         (select count(*) from qr.used u
          where u.sku_id = b.sku_id and u.serial >= b.first_serial + qr.box_offset()
            and u.serial < b.first_serial + b.count + qr.box_offset())
  from qr.batches b
  where (p_sku_id is null or b.sku_id = p_sku_id)
    and (p_after_at is null or (b.created_at, b.id) < (p_after_at, p_after_id))
  order by b.created_at desc, b.id desc
  limit least(p_limit, 51)
$$;

-- Like everything in the qr schema: not callable by the API roles.
revoke all on all functions in schema qr from public, anon, authenticated;
