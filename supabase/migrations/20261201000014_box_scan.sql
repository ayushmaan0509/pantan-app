-- Dealers earn from box codes (ADR-0013 §1).
--
-- Each product box carries two codes: a box code on top, which only a dealer scans, and the
-- product code inside, which only an electrician scans. The QR module decides which is which
-- (20261201000015_box_qr.sql); this file holds the dealer's points and his two operations, which
-- mirror the electrician's verify_product_code and claim_product_points.
--
-- Pantan sets dealer points separately from electrician points, the same way: a group default,
-- overridable per product. Null means box codes for that product don't earn. Offers (multipliers
-- and campaigns) are electrician schemes and don't apply to box scans.

alter table app.product_groups add column dealer_default_points integer check (dealer_default_points >= 0);
alter table app.skus add column dealer_points integer check (dealer_points >= 0);

-- Points a box scan of this product earns the dealer: its override, else its group's default.
-- Null when Pantan hasn't set either, or when the product is taken out of the programme.
create function app.sku_dealer_points(s app.skus) returns integer
language sql stable set search_path = '' as $$
  select case when s.earns_points
              then coalesce(s.dealer_points,
                            (select g.dealer_default_points from app.product_groups g where g.id = s.group_id)) end
$$;

-- ================================================================ ops: box scanning (dealer)

-- Read-only preview. Same shape as verify_product_code (ProductScanPreview), with no multiplier:
-- `points` is what the dealer earns; `product.points` stays the electrician's points.
create function app.op_verify_box_code(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v record;
begin
  select * into v from qr.validate(p_user, app.arg_text(p_args, 'code', 100));
  return jsonb_build_object(
    'qrId', v.code, 'code', v.code, 'product', app.product_json(v.sku),
    'points', app.sku_dealer_points(v.sku), 'basePoints', app.sku_dealer_points(v.sku));
end $$;

-- Credits instantly: +points to available and lifetime, one "Box scan" row, one notification.
create function app.op_claim_box_points(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v record;
  v_now timestamptz := app.clock();
  v_points bigint;
  l app.ledger;
begin
  select * into v from qr.consume(p_user, app.normalise_code(app.arg_text(p_args, 'qrId', 100)));
  v_points := app.sku_dealer_points(v.sku);
  l := row('led_box_' || v.code, p_user.uid, 'SCAN_CREDIT', v_points, 'Box scan', (v.sku).name,
           'credited', false, 'earn', 'QR', v.code, v_now)::app.ledger;
  perform app.ledger_upsert(l);
  perform app.wallet_add(p_user.uid, p_available => v_points, p_lifetime => v_points);
  perform app.notify(p_user.uid, 'POINTS_ADDED', 'Points Added',
    app.group_in(v_points) || ' points have been added to your account for a box of ' || (v.sku).name || '.',
    v_now, 'green', 'check', app.link('DealerHistory'));
  return jsonb_build_object(
    'credited', v_points,
    'wallet', app.wallet_json(p_user.uid),
    'ledgerItem', app.ledger_json(l),
    'product', app.product_json(v.sku));
end $$;

-- The same limits as the electrician's product scans, failed attempts included (ADR-0013 §1).
-- A code of the wrong kind (WRONG_CODE_KIND) isn't a failed attempt.
insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit, flags) values
  ('verify_box_code',  'user', '{DEALER}', 30, 600, '{INVALID,ALREADY_USED,NOT_ELIGIBLE}', 20, false, '{"*": "dealer_box_scanning"}'),
  ('claim_box_points', 'user', '{DEALER}', 20, 500, '{INVALID,ALREADY_USED,NOT_ELIGIBLE}', 20, false, '{"*": "dealer_box_scanning"}');
