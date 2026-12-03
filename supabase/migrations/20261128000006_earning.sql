-- Earning (build spec §10.1, ADR-0008 §2): scanning an eligible product QR credits its points
-- instantly, with the best active multiplier applied, and counts toward active campaigns.
-- Plus the wallet and history reads. Port of the matching MockApi and rules.ts parts.

-- The Product type. `points` is what a scan earns now (0 while Pantan hasn't set it);
-- `variant` is the model number and series ("P-101 · Regular").
create function app.product_json(s app.skus) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', s.id, 'name', s.name, 'fullName', s.full_name, 'category', s.group_id,
    'categoryName', g.name, 'series', s.series,
    'variant', s.id || coalesce(' · ' || s.series, ''),
    'kind', g.kind, 'points', coalesce(app.sku_points(s), 0), 'mrp', s.mrp,
    'earnsPoints', coalesce(app.sku_points(s), 0) > 0,
    'description', s.description, 'specs', s.specs, 'brochureDocId', s.brochure_doc_id,
    'brochureTitle', s.brochure_title, 'brochurePages', s.brochure_pages))
  from app.product_groups g where g.id = s.group_id
$$;

create function app.offer_active(o app.offers, p_at timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select (o.starts_at is null or p_at >= o.starts_at) and (o.ends_at is null or p_at < o.ends_at)
$$;

create function app.offer_covers(o app.offers, p_category text) returns boolean
language sql immutable set search_path = '' as $$
  select o.eligible_categories is null or p_category = any (o.eligible_categories)
$$;

-- The best active multiplier offer covering the category, e.g. Double Points Week (2×).
-- Returns { factor, label, offerId }, or null when none applies.
create function app.select_multiplier(p_category text, p_at timestamptz) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('factor', o.multiplier, 'label', coalesce(o.label, o.title), 'offerId', o.id)
  from app.offers o
  where o.type = 'MULTIPLIER' and o.multiplier > 1
    and app.offer_active(o, p_at) and app.offer_covers(o, p_category)
  order by o.multiplier desc, o.sort_order
  limit 1
$$;

create function app.apply_multiplier(p_base integer, p_multiplier jsonb) returns bigint
language sql immutable set search_path = '' as $$
  select case when p_multiplier is null then p_base
              else round(p_base * (p_multiplier ->> 'factor')::numeric)::bigint end
$$;

-- Counts an eligible scan toward every active campaign. Reaching the goal credits the bonus
-- once, as its own BONUS row. Returns the bonuses credited, as
-- [{ offerId, points, title, goal, ledgerItem }].
create function app.advance_campaigns(p_uid uuid, p_sku app.skus, p_at timestamptz) returns jsonb
language plpgsql set search_path = '' as $$
declare
  o app.offers;
  v_count integer;
  v_title text;
  l app.ledger;
  v_out jsonb := '[]';
begin
  for o in
    select * from app.offers
    where type = 'CAMPAIGN' and goal is not null and bonus is not null
    order by sort_order, id
  loop
    continue when not app.offer_active(o, p_at) or not app.offer_covers(o, p_sku.group_id);
    insert into app.campaign_progress as cp (offer_id, uid, count) values (o.id, p_uid, 1)
    on conflict (offer_id, uid) do update set count = cp.count + 1 where not cp.bonus_credited
    returning count into v_count;
    -- No row back means the bonus was already credited for this campaign.
    continue when v_count is null or v_count < o.goal;
    update app.campaign_progress set bonus_credited = true where offer_id = o.id and uid = p_uid;
    v_title := coalesce(o.bonus_title, o.title);
    l := row('led_bonus_' || o.id || '_' || p_uid, p_uid, 'BONUS', o.bonus, v_title,
             'Scanned ' || o.goal || ' eligible products', 'credited', false, 'earn', 'OFFER', o.id,
             p_at)::app.ledger;
    perform app.ledger_upsert(l);
    perform app.wallet_add(p_uid, p_available => o.bonus, p_lifetime => o.bonus);
    perform app.notify(p_uid, 'BONUS_ADDED', v_title,
      'You scanned ' || o.goal || ' eligible products. ' || app.group_in(o.bonus) || ' bonus points added.',
      p_at, 'green', 'award', app.link('History'));
    v_out := v_out || jsonb_build_object('offerId', o.id, 'points', o.bonus, 'title', v_title,
                                         'goal', o.goal, 'ledgerItem', app.ledger_json(l));
  end loop;
  return v_out;
end $$;

-- ================================================================ ops: scanning

create function app.op_verify_product_code(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v record;
  m jsonb;
begin
  select * into v from qr.validate(p_user, app.arg_text(p_args, 'code', 100));
  m := app.select_multiplier((v.sku).group_id, app.clock());
  return jsonb_strip_nulls(jsonb_build_object(
    'qrId', v.code, 'code', v.code, 'product', app.product_json(v.sku),
    'points', app.apply_multiplier(app.sku_points(v.sku), m), 'basePoints', app.sku_points(v.sku),
    'multiplier', m));
end $$;

create function app.op_claim_product_points(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v record;
  v_now timestamptz := app.clock();
  m jsonb;
  v_points bigint;
  l app.ledger;
  v_bonuses jsonb;
begin
  select * into v from qr.consume(p_user, app.normalise_code(app.arg_text(p_args, 'qrId', 100)));
  m := app.select_multiplier((v.sku).group_id, v_now);
  v_points := app.apply_multiplier(app.sku_points(v.sku), m);
  -- Credits instantly: +points to available and lifetime, one "Product Reward" row.
  l := row('led_scan_' || v.code, p_user.uid, 'SCAN_CREDIT', v_points, 'Product Reward',
           (v.sku).name || case when m is null then ''
                                else ' · ' || (m ->> 'factor') || '× ' || (m ->> 'label') end,
           'credited', false, 'earn', 'QR', v.code, v_now)::app.ledger;
  perform app.ledger_upsert(l);
  perform app.wallet_add(p_user.uid, p_available => v_points, p_lifetime => v_points);
  perform app.notify(p_user.uid, 'POINTS_ADDED', 'Points Added',
    app.group_in(v_points) || ' points have been added to your account for ' || (v.sku).name || '.',
    v_now, 'green', 'check', app.link('History'));
  v_bonuses := app.advance_campaigns(p_user.uid, v.sku, v_now);
  return jsonb_strip_nulls(jsonb_build_object(
    'credited', v_points,
    'wallet', app.wallet_json(p_user.uid),
    'ledgerItem', app.ledger_json(l),
    'product', app.product_json(v.sku),
    'bonus', case when jsonb_array_length(v_bonuses) > 0
                  then jsonb_build_object('points', v_bonuses -> 0 -> 'points',
                                          'title', v_bonuses -> 0 -> 'title') end));
end $$;

-- ================================================================ ops: wallet and history

create function app.op_get_wallet(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select app.wallet_json(p_user.uid)
$$;

-- Keyset pagination, newest first, 20 per page. The cursor names the last row of the previous
-- page, so rows added meanwhile don't shift or repeat later pages.
create function app.op_get_ledger(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_filter text := coalesce(p_args ->> 'filter', 'ALL');
  v_cursor text := p_args ->> 'cursor';
  c_at timestamptz;
  c_id text;
  v_ids text[];
  v_last app.ledger;
begin
  if v_filter not in ('ALL', 'EARNED', 'REDEEMED') then
    perform app.fail('VALIDATION', 'Unknown filter.', '{"field":"filter"}');
  end if;
  if v_cursor is not null then
    if v_cursor !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\|[A-Za-z0-9_.-]{1,80}$' then
      perform app.fail('VALIDATION', 'Bad page cursor.', '{"field":"cursor"}');
    end if;
    c_at := split_part(v_cursor, '|', 1)::timestamptz;
    c_id := split_part(v_cursor, '|', 2);
  end if;
  -- One row more than a page tells us whether there is a next page.
  select coalesce(array_agg(x.id order by x.created_at desc, x.id desc), '{}') into v_ids
  from (
    select id, created_at from app.ledger
    where uid = p_user.uid
      and (v_filter = 'ALL' or (v_filter = 'EARNED' and points > 0)
           or (v_filter = 'REDEEMED' and points < 0))
      and (c_at is null or (created_at, id) < (c_at, c_id))
    order by created_at desc, id desc
    limit 21
  ) x;
  if cardinality(v_ids) > 20 then
    select * into v_last from app.ledger where id = v_ids[20];
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'items', (select coalesce(jsonb_agg(app.ledger_json(l) order by l.created_at desc, l.id desc), '[]')
              from app.ledger l where l.id = any (v_ids[1:20])),
    'nextCursor', case when v_last.id is not null
                       -- Microseconds, so the cursor matches the stored timestamp exactly.
                       then to_char(v_last.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                            || '|' || v_last.id end));
end $$;
