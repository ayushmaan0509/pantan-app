-- Product QR codes (ADR-0006, ADR-0010 §3, ADR-0009 §3).
--
-- This file is the ONLY code that creates product codes, decides whether a code is valid, used
-- or eligible, and records a code as used. app.op_verify_product_code (qr.validate),
-- app.op_claim_product_points (qr.consume) and the admin batch ops are its only callers. A test
-- fails if any other migration mentions the qr tables.
--
-- A code is PAN-XXXX-XXXX-XXXX: 12 Crockford base-32 characters.
--   1–2   the product's qr_no (0–1023)
--   3–7   a serial number (0–33,554,431 per product)
--   8–12  the first 25 bits of HMAC-SHA256(secret, "<qr_no>:<serial>")
-- Unused codes are never stored; a code is valid when its signature checks out and its serial
-- falls in an issued, unvoided batch. Only batches and used codes take up rows, so printing
-- millions of labels doesn't fill the free plan's database.

create table qr.keys (
  id     integer primary key check (id = 1),
  secret bytea not null,
  -- The HMAC inner and outer keys (secret XOR 0x36 / 0x5c, padded to 64 bytes), kept so that
  -- signing a code is two sha256 calls.
  ikey   bytea not null,
  okey   bytea not null
);

create table qr.batches (
  id           text primary key,              -- B-123456
  sku_id       text not null references app.skus (id),
  first_serial integer not null check (first_serial >= 0),
  count        integer not null check (count between 1 and 2000),
  created_at   timestamptz not null,
  created_by   text,
  voided_at    timestamptz,
  check (first_serial + count <= 33554432)
);

create index batches_by_sku on qr.batches (sku_id, first_serial);

create table qr.used (
  code    text primary key,                    -- PAN-XXXX-XXXX-XXXX
  sku_id  text not null references app.skus (id),
  serial  integer not null,
  used_by uuid not null references app.profiles (uid),
  used_at timestamptz not null
);

-- ================================================================ encoding and signing

create function qr.b32_encode(p_value bigint, p_len integer) returns text
language plpgsql immutable set search_path = '' as $$
declare
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v bigint := p_value;
  s text := '';
begin
  for i in 1..p_len loop
    s := substr(alphabet, (v % 32)::integer + 1, 1) || s;
    v := v / 32;
  end loop;
  return s;
end $$;

-- Null if a character isn't Crockford base-32.
create function qr.b32_decode(p text) returns bigint
language plpgsql immutable set search_path = '' as $$
declare
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v bigint := 0;
  d integer;
begin
  for i in 1..length(p) loop
    d := strpos(alphabet, substr(p, i, 1));
    if d = 0 then
      return null;
    end if;
    v := v * 32 + d - 1;
  end loop;
  return v;
end $$;

-- p_key XOR p_byte, padded to SHA-256's 64-byte block (the HMAC key schedule).
create function qr.hmac_pad(p_key bytea, p_byte integer) returns bytea
language plpgsql immutable set search_path = '' as $$
declare
  k bytea := case when length(p_key) > 64 then sha256(p_key) else p_key end;
begin
  k := k || decode(repeat('00', 64 - length(k)), 'hex');
  for i in 0..63 loop
    k := set_byte(k, i, get_byte(k, i) # p_byte);
  end loop;
  return k;
end $$;

insert into qr.keys (id, secret, ikey, okey)
select 1, s, qr.hmac_pad(s, 54), qr.hmac_pad(s, 92)
from (select decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex') as s) t;

-- The code's 25-bit signature.
create function qr.signature(p_qr_no integer, p_serial integer) returns bigint
language sql stable set search_path = '' as $$
  select ('x' || lpad(encode(substr(
           sha256(k.okey || sha256(k.ikey || convert_to(p_qr_no || ':' || p_serial, 'UTF8'))), 1, 4), 'hex'), 16, '0')
         )::bit(64)::bigint >> 7
  from qr.keys k
$$;

create function qr.code_for(p_qr_no integer, p_serial integer) returns text
language sql stable set search_path = '' as $$
  select 'PAN-' || substr(s, 1, 4) || '-' || substr(s, 5, 4) || '-' || substr(s, 9, 4)
  from (select qr.b32_encode(p_qr_no, 2) || qr.b32_encode(p_serial, 5)
               || qr.b32_encode(qr.signature(p_qr_no, p_serial), 5) as s) t
$$;

-- Reads a normalised code (app.normalise_code). `valid` is false if the signature doesn't match.
create function qr.decode(p_code text, out qr_no integer, out serial integer, out valid boolean)
language plpgsql stable set search_path = '' as $$
declare
  s text := replace(substr(coalesce(p_code, ''), 5), '-', '');
  sig bigint;
begin
  valid := false;
  if p_code !~ '^PAN-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$' then
    return;
  end if;
  qr_no := qr.b32_decode(substr(s, 1, 2));
  serial := qr.b32_decode(substr(s, 3, 5));
  sig := qr.b32_decode(substr(s, 8, 5));
  valid := qr_no is not null and serial is not null and sig is not null
           and sig = qr.signature(qr_no, serial);
end $$;

-- ================================================================ validating and consuming

-- The checks shared by validate and consume, in the mock's order: role, valid code, issued and
-- not voided, not used, eligible.
create function qr.check(p_actor app.profiles, p_code text, out code text, out sku app.skus)
language plpgsql stable set search_path = '' as $$
declare
  d record;
  b qr.batches;
  u qr.used;
begin
  if p_actor.role is distinct from 'ELECTRICIAN' then
    perform app.fail('WRONG_ROLE', 'Only electricians scan product QR codes.');
  end if;
  d := qr.decode(p_code);
  if d.valid then
    select * into sku from app.skus s where s.qr_no = d.qr_no;
    select * into b from qr.batches x
    where x.sku_id = sku.id and d.serial >= x.first_serial and d.serial < x.first_serial + x.count;
  end if;
  if b.id is null then
    perform app.fail('INVALID', 'This is not a Pantan product QR code.');
  end if;
  if b.voided_at is not null then
    perform app.fail('INVALID', 'This QR code is no longer valid.', '{"reason":"VOID"}');
  end if;
  select * into u from qr.used x where x.code = p_code;
  if u.code is not null then
    perform app.fail('ALREADY_USED', 'This QR code was already used.', jsonb_build_object(
      'usedAt', app.iso(u.used_at),
      'byYou', u.used_by = p_actor.uid,
      'productName', sku.name));
  end if;
  if not sku.active or coalesce(app.sku_points(sku), 0) <= 0 then
    perform app.fail('NOT_ELIGIBLE', 'This product is not part of the rewards program.',
                     jsonb_build_object('productName', sku.name));
  end if;
  code := p_code;
end $$;

-- Read-only validation of a raw scan or typed code (dashes optional, or the PANTAN:P: payload).
create function qr.validate(p_actor app.profiles, p_raw text, out code text, out sku app.skus)
language plpgsql stable set search_path = '' as $$
declare
  parsed record;
  v record;
begin
  if p_actor.role is distinct from 'ELECTRICIAN' then
    perform app.fail('WRONG_ROLE', 'Only electricians scan product QR codes.');
  end if;
  parsed := app.parse_qr(p_raw);
  if parsed.kind <> 'PRODUCT' then
    perform app.fail('INVALID', 'This is not a Pantan product QR code.');
  end if;
  select * into v from qr.check(p_actor, parsed.id);
  code := v.code;
  sku := v.sku;
end $$;

-- The one unused → used transition. Re-validates (never trust an earlier validate result), then
-- inserts the used row; if two scans race, the primary key lets only one win.
create function qr.consume(p_actor app.profiles, p_code text, out code text, out sku app.skus)
language plpgsql set search_path = '' as $$
declare
  v record;
  d record;
begin
  select * into v from qr.check(p_actor, p_code);
  d := qr.decode(p_code);
  insert into qr.used (code, sku_id, serial, used_by, used_at)
  values (v.code, (v.sku).id, d.serial, p_actor.uid, app.clock())
  on conflict do nothing;
  if not found then
    perform app.fail('ALREADY_USED', 'This QR code was already used.', jsonb_build_object(
      'usedAt', app.iso(app.clock()), 'byYou', false, 'productName', (v.sku).name));
  end if;
  code := v.code;
  sku := v.sku;
end $$;

-- The product a code belongs to, without checking anything else (ProductDetail from a code).
create function qr.sku_of(p_code text) returns text
language sql stable set search_path = '' as $$
  select s.id from qr.decode(app.normalise_code(p_code)) d join app.skus s on s.qr_no = d.qr_no
  where d.valid
$$;

-- ================================================================ batches (admin portal)

-- Issues the next p_count serials for a product and returns their codes, for printing. The
-- codes aren't stored: keep the returned list (it can be regenerated from the batch).
create function qr.issue_batch(p_sku_id text, p_count integer, p_by text) returns jsonb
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
  insert into qr.batches (id, sku_id, first_serial, count, created_at, created_by)
  values (v_id, s.id, v_first, p_count, app.clock(), p_by);
  return qr.batch_json(v_id);
end $$;

create function qr.batch_json(p_batch_id text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'batchId', b.id, 'productId', b.sku_id, 'firstSerial', b.first_serial, 'count', b.count,
    'voided', b.voided_at is not null,
    'codes', (select jsonb_agg(qr.code_for(s.qr_no, n) order by n)
              from generate_series(b.first_serial, b.first_serial + b.count - 1) n))
  from qr.batches b join app.skus s on s.id = b.sku_id
  where b.id = p_batch_id
$$;

create function qr.void_batch(p_batch_id text) returns jsonb
language plpgsql set search_path = '' as $$
begin
  update qr.batches set voided_at = coalesce(voided_at, app.clock()) where id = upper(trim(p_batch_id));
  if not found then
    perform app.fail('NOT_FOUND', 'Batch not found.');
  end if;
  return qr.batch_json(upper(trim(p_batch_id))) - 'codes';
end $$;
