-- ADR-0022: milestone gifts. Pantan sets gifts per role (electricians, dealers) in the admin panel;
-- a user redeems one from the same available points as cash, and the admin marks the request
-- delivered or rejected (rejected returns the points). Supersedes ADR-0015 §2's display-only levels.
--
--   - app.gifts: Pantan's gifts, one list per role, at most 20 each. Pictures are in the public
--     `banners` bucket under gifts/, uploaded by the panel as banner pictures are (ADR-0012 §1).
--   - app.gift_requests: one per redeem. The gift's name and points are copied in, so editing or
--     deleting the gift later changes nothing about a request.
--   - Points: redeem_gift locks the wallet row (as create_redemption does), takes the points from
--     `available` at once and writes one GIFT_DEBIT ledger row. Delivered: no points move. Rejected:
--     the points go back and the row is struck through, as a rejected claim's is. So the ledger
--     invariant (not-struck rows sum to available) holds.
--   - A new feature switch, `gifts`, gates redeem_gift only. Deciding requests always runs.
--   - The user hears back by an in-app alert and a push (ADR-0016's outbox) when the admin decides.
--   - ADR-0015 §2's levels: get_app_config still serves them for the app already on phones, but the
--     panel can't edit them any more, so admin_get_milestones and admin_set_milestones go.
--
-- public.api is unchanged. Shapes, errors and limits are in supabase/CONTRACT-0022.md.

-- ================================================================ tables

create table app.gifts (
  id         text primary key check (id ~ '^GF-\d{5}$'),
  role       text not null check (role in ('ELECTRICIAN', 'DEALER')),
  name       text not null check (length(name) between 1 and 40),
  points     bigint not null check (points between 1 and 10000000),
  -- A path in the public `banners` bucket, not a URL. Null: the app shows a gift icon.
  image_path text check (length(image_path) <= 200),
  active     boolean not null default true,
  sort_order integer not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create index gifts_by_role on app.gifts (role, sort_order, id);

create table app.gift_requests (
  id          text primary key check (id ~ '^GR-\d{6}$'),
  uid         uuid not null references app.profiles (uid) on delete cascade,
  -- Null once Pantan deletes the gift; the request keeps its own copy of the name and points.
  gift_id     text references app.gifts (id) on delete set null,
  role        text not null check (role in ('ELECTRICIAN', 'DEALER')),
  gift_name   text not null check (length(gift_name) between 1 and 40),
  points      bigint not null check (points > 0),
  status      text not null check (status in ('PENDING', 'DELIVERED', 'REJECTED')),
  created_at  timestamptz not null,
  decided_at  timestamptz,
  -- The admin's email.
  decided_by  text check (length(decided_by) <= 254),
  -- Delivered: the admin's optional note. Rejected: the reason, required.
  note        text check (length(note) <= 300),
  check ((status = 'PENDING') = (decided_at is null))
);

create index gift_requests_by_user on app.gift_requests (uid, created_at desc, id desc);
create index gift_requests_pending on app.gift_requests (created_at, id) where status = 'PENDING';
create index gift_requests_decided on app.gift_requests (status, decided_at desc, id desc) where status <> 'PENDING';
create index gift_requests_by_gift on app.gift_requests (gift_id, status);

-- ================================================================ the ledger

-- A gift request is one GIFT_DEBIT row, refType GIFT, rewritten as the request is decided.
alter table app.ledger drop constraint ledger_type_check;
alter table app.ledger add constraint ledger_type_check check (type in (
  'SCAN_CREDIT', 'BONUS', 'REDEEM_DEBIT', 'REDEEM_CREDIT', 'RETURN', 'CLAIM_DEBIT', 'CLAIM_RETURN',
  'REDEEM_CANCELLED', 'GIFT_DEBIT'));
alter table app.ledger drop constraint ledger_ref_type_check;
alter table app.ledger add constraint ledger_ref_type_check check (ref_type in ('QR', 'REDEMPTION', 'CLAIM', 'OFFER', 'GIFT'));

-- Like app.sync_claim_ledger: "Gift: Bicycle", "GR-123456 · Requested / Delivered / Rejected".
create function app.sync_gift_ledger(r app.gift_requests) returns void
language plpgsql set search_path = '' as $$
declare
  l app.ledger := row('led_' || r.id, r.uid, 'GIFT_DEBIT', -r.points, 'Gift: ' || r.gift_name,
                      null, null, false, 'redeem', 'GIFT', r.id, r.created_at)::app.ledger;
begin
  case r.status
    when 'PENDING' then
      l.subtitle := r.id || ' · Requested';
      l.status := 'pending';
    when 'DELIVERED' then
      l.subtitle := r.id || ' · Delivered';
      l.status := 'done';
    when 'REJECTED' then
      l.subtitle := r.id || ' · Rejected';
      l.status := 'rejected';
      l.struck := true;
  end case;
  perform app.ledger_upsert(l);
end $$;

-- ================================================================ the switch (ADR-0012 §4)

insert into app.feature_flags (key, label, description, sort_order) values
  ('gifts', 'Milestone gifts', 'Off: electricians and dealers can''t redeem gifts, and the app hides them.', 13);

-- ================================================================ shapes

-- The app's Gift: { id, name, points, imageUrl? }.
create function app.gift_json(g app.gifts) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', g.id, 'name', g.name, 'points', g.points, 'imageUrl', app.public_url('banners', g.image_path)))
$$;

-- The app's GiftRequest. The picture is the gift's current one, if it still exists.
create function app.gift_request_json(r app.gift_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'giftId', r.gift_id, 'name', r.gift_name, 'points', r.points,
    'imageUrl', (select app.public_url('banners', g.image_path) from app.gifts g where g.id = r.gift_id),
    'status', r.status, 'createdAt', app.iso(r.created_at), 'decidedAt', app.iso(r.decided_at),
    'note', r.note))
$$;

-- Points spent on gifts: every request not rejected.
create function app.gift_points_redeemed(p_uid uuid) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(points), 0)::bigint from app.gift_requests where uid = p_uid and status <> 'REJECTED'
$$;

-- ================================================================ ops: the app

-- { gifts: Gift[], available, redeemed, lifetimeEarned }: the caller's role's gifts that are on, in
-- Pantan's order. Guests may call it (they see the gifts but can't redeem).
create function app.op_list_gifts(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'gifts', (select coalesce(jsonb_agg(app.gift_json(g) order by g.sort_order, g.id), '[]')
              from app.gifts g where g.role = p_user.role and g.active),
    'available', coalesce((select w.available from app.wallets w where w.uid = p_user.uid), 0),
    'redeemed', app.gift_points_redeemed(p_user.uid),
    'lifetimeEarned', coalesce((select w.lifetime_earned from app.wallets w where w.uid = p_user.uid), 0))
$$;

-- { giftId } → { request: GiftRequest, wallet: Wallet }. Takes the gift's points from available at
-- once. Errors: VALIDATION (giftId), NOT_FOUND (no such gift for this role, or it's off),
-- INSUFFICIENT { available, points }.
create function app.op_redeem_gift(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_gift_id text := upper(app.arg_text(p_args, 'giftId', 20));
  v_available bigint;
  v_now timestamptz := app.clock();
  g app.gifts;
  r app.gift_requests;
begin
  -- Lock the wallet first, as create_redemption does, so two requests can't both spend the same points.
  select available into v_available from app.wallets where uid = p_user.uid for update;
  select * into g from app.gifts where id = v_gift_id and role = p_user.role and active;
  if g.id is null then
    perform app.fail('NOT_FOUND', 'This gift isn''t available any more.');
  end if;
  if g.points > coalesce(v_available, 0) then
    perform app.fail('INSUFFICIENT', 'You have ' || app.group_in(coalesce(v_available, 0)) || ' points. This gift needs '
                                     || app.group_in(g.points) || '.',
                     jsonb_build_object('available', coalesce(v_available, 0), 'points', g.points));
  end if;

  r.id := app.unique_id('GR-', 6, 'app.gift_requests', 'id');
  r.uid := p_user.uid;
  r.gift_id := g.id;
  r.role := p_user.role;
  r.gift_name := g.name;
  r.points := g.points;
  r.status := 'PENDING';
  r.created_at := v_now;
  insert into app.gift_requests select (r).*;
  perform app.wallet_add(p_user.uid, p_available => -g.points);
  perform app.sync_gift_ledger(r);
  return jsonb_build_object('request', app.gift_request_json(r), 'wallet', app.wallet_json(p_user.uid));
end $$;

-- GiftRequest[]: the caller's newest 50 (ADR-0009 §12); the ledger has every one.
create function app.op_list_my_gift_requests(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(app.gift_request_json(x) order by x.created_at desc, x.id desc), '[]')
  from (select * from app.gift_requests r where r.uid = p_user.uid
        order by r.created_at desc, r.id desc limit 50) x
$$;

-- ================================================================ ops: the panel

-- The panel's AdminGift, with how many requests are pending and delivered.
create function app.admin_gift_json(g app.gifts) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'role', g.role, 'name', g.name, 'points', g.points, 'order', g.sort_order,
    'imagePath', g.image_path, 'imageUrl', app.public_url('banners', g.image_path), 'active', g.active,
    'pending', (select count(*) from app.gift_requests r where r.gift_id = g.id and r.status = 'PENDING'),
    'delivered', (select count(*) from app.gift_requests r where r.gift_id = g.id and r.status = 'DELIVERED'),
    'updatedAt', app.iso(g.updated_at))
$$;

-- The panel's AdminGiftRequest.
create function app.admin_gift_request_json(r app.gift_requests) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'status', r.status, 'giftId', r.gift_id, 'name', r.gift_name, 'points', r.points,
    'imageUrl', (select app.public_url('banners', g.image_path) from app.gifts g where g.id = r.gift_id),
    'role', r.role, 'user', (select app.admin_party(p) from app.profiles p where p.uid = r.uid),
    'createdAt', app.iso(r.created_at), 'decidedAt', app.iso(r.decided_at), 'decidedBy', r.decided_by,
    'note', r.note)
$$;

-- { gifts: AdminGift[] (electricians' then dealers', each in Pantan's order), pendingRequests }.
create function app.op_admin_list_gifts(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'gifts', (select coalesce(jsonb_agg(app.admin_gift_json(g)
                                        order by case g.role when 'ELECTRICIAN' then 1 else 2 end, g.sort_order, g.id), '[]')
              from app.gifts g),
    'pendingRequests', (select count(*) from app.gift_requests where status = 'PENDING'))
$$;

-- Creates a gift (no `id`; `role` required) or changes one (only the fields present; the role
-- never changes). `imagePath` null removes the picture. A new gift goes last in its role's list.
create function app.op_admin_save_gift(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  g app.gifts;
  v_new boolean := nullif(trim(coalesce(p_args ->> 'id', '')), '') is null;
  v_name text;
begin
  if v_new then
    g.role := upper(trim(coalesce(p_args ->> 'role', '')));
    if g.role not in ('ELECTRICIAN', 'DEALER') then
      perform app.fail('VALIDATION', 'Choose electrician or dealer.', '{"field":"role"}');
    end if;
    -- One admin adding gifts at a time per list, so the cap and the order can't race.
    perform pg_advisory_xact_lock(hashtext('app.gifts:' || g.role));
    if (select count(*) from app.gifts where role = g.role) >= 20 then
      perform app.fail('VALIDATION', 'A list can have at most 20 gifts. Delete one first.', '{"field":"role","max":20}');
    end if;
    g.id := app.unique_id('GF-', 5, 'app.gifts', 'id');
    g.sort_order := coalesce((select max(sort_order) from app.gifts where role = g.role), 0) + 1;
    g.active := true;
    g.created_at := app.clock();
  else
    select * into g from app.gifts where id = upper(trim(p_args ->> 'id')) for update;
    if g.id is null then
      perform app.fail('NOT_FOUND', 'Gift not found.');
    end if;
  end if;
  if v_new or p_args ? 'name' then
    if jsonb_typeof(p_args -> 'name') is distinct from 'string' then
      perform app.fail('VALIDATION', 'Enter a name.', '{"field":"name"}');
    end if;
    v_name := regexp_replace(trim(left(p_args ->> 'name', 200)), '\s+', ' ', 'g');
    if v_name = '' then
      perform app.fail('VALIDATION', 'Enter a name.', '{"field":"name"}');
    end if;
    if length(v_name) > 40 then
      perform app.fail('VALIDATION', 'Use at most 40 characters.', '{"field":"name","max":40}');
    end if;
    g.name := v_name;
  end if;
  if v_new or p_args ? 'points' then
    g.points := app.arg_int(p_args, 'points', 1, 10000000);
  end if;
  if p_args ? 'imagePath' then
    g.image_path := case when jsonb_typeof(p_args -> 'imagePath') = 'null' then null
                         else app.arg_path(p_args, 'imagePath', 'jpe?g|png|webp') end;
  end if;
  if p_args ? 'active' then
    g.active := app.arg_bool(p_args, 'active');
  end if;
  g.updated_at := app.clock();
  insert into app.gifts select (g).*
  on conflict (id) do update set
    name = excluded.name, points = excluded.points, image_path = excluded.image_path,
    active = excluded.active, updated_at = excluded.updated_at;
  return app.admin_gift_json(g);
end $$;

-- { role, ids }: every gift of that role once, in the new order. Returns that role's AdminGift[].
create function app.op_admin_reorder_gifts(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_role text := upper(trim(coalesce(p_args ->> 'role', '')));
  v_ids text[];
begin
  if v_role not in ('ELECTRICIAN', 'DEALER') then
    perform app.fail('VALIDATION', 'Choose electrician or dealer.', '{"field":"role"}');
  end if;
  v_ids := app.arg_order(p_args, 'ids', (select coalesce(array_agg(id), '{}') from app.gifts where role = v_role));
  update app.gifts g set sort_order = x.n, updated_at = app.clock()
  from unnest(v_ids) with ordinality as x(id, n)
  where g.id = x.id;
  return (select coalesce(jsonb_agg(app.admin_gift_json(g) order by g.sort_order, g.id), '[]')
          from app.gifts g where g.role = v_role);
end $$;

-- { id } → null. Requests for it keep their own name and points. The panel deletes the picture.
create function app.op_admin_delete_gift(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  delete from app.gifts where id = upper(trim(coalesce(p_args ->> 'id', '')));
  if not found then
    perform app.fail('NOT_FOUND', 'Gift not found.');
  end if;
  return 'null'::jsonb;
end $$;

-- { status: PENDING (default, oldest first) | DELIVERED | REJECTED (newest decided first), cursor? }
-- → Page<AdminGiftRequest>, 50 at a time.
create function app.op_admin_list_gift_requests(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_status text := upper(coalesce(nullif(p_args ->> 'status', ''), 'PENDING'));
  v_asc boolean := v_status = 'PENDING';
  cur record;
  v_rows app.page_row[];
begin
  if v_status not in ('PENDING', 'DELIVERED', 'REJECTED') then
    perform app.fail('VALIDATION', 'Unknown status.', '{"field":"status"}');
  end if;
  select * into cur from app.arg_cursor(p_args, 'GR-[0-9]{6}');
  select array_agg(row(app.admin_gift_request_json(x.r), x.k_at, (x.r).id)::app.page_row order by x.rn)
  into v_rows
  from (select r, k.k_at,
               row_number() over (order by case when v_asc then k.k_at end, case when v_asc then r.id end,
                                           k.k_at desc, r.id desc) as rn
        from app.gift_requests r
        cross join lateral (select case when v_asc then r.created_at else r.decided_at end as k_at) k
        where r.status = v_status
          and (cur.c_at is null
               or (v_asc and (k.k_at, r.id) > (cur.c_at, cur.c_id))
               or (not v_asc and (k.k_at, r.id) < (cur.c_at, cur.c_id)))
        order by rn
        limit 51) x;
  return app.page_json(v_rows);
end $$;

-- A pending request, locked for the rest of the request.
create function app.admin_pending_gift_request(p_args jsonb) returns app.gift_requests
language plpgsql set search_path = '' as $$
declare
  r app.gift_requests;
begin
  select * into r from app.gift_requests where id = upper(trim(coalesce(p_args ->> 'id', ''))) for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Request not found.');
  end if;
  if r.status <> 'PENDING' then
    perform app.fail('INVALID_STATE', 'This request is already ' || lower(r.status) || '.',
                     jsonb_build_object('state', r.status));
  end if;
  return r;
end $$;

-- { id, note? } → AdminGiftRequest. No points move: they left the balance when he redeemed.
create function app.op_admin_deliver_gift_request(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.gift_requests := app.admin_pending_gift_request(p_args);
  v_now timestamptz := app.clock();
begin
  r.note := app.arg_text(p_args, 'note', 300, false);
  r.status := 'DELIVERED';
  r.decided_at := v_now;
  r.decided_by := left(coalesce(auth.jwt() ->> 'email', 'admin'), 254);
  update app.gift_requests set status = r.status, decided_at = r.decided_at, decided_by = r.decided_by, note = r.note
  where id = r.id;
  perform app.sync_gift_ledger(r);
  perform app.notify(r.uid, 'GIFT_DELIVERED', 'Gift Delivered', 'Pantan has delivered your ' || r.gift_name || '.',
                     v_now, 'green', 'gift', app.link('Gifts'));
  return app.admin_gift_request_json(r);
end $$;

-- { id, reason } → AdminGiftRequest. The points go back to available.
create function app.op_admin_reject_gift_request(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.gift_requests := app.admin_pending_gift_request(p_args);
  v_now timestamptz := app.clock();
  v_reason text;
begin
  v_reason := app.arg_text(p_args, 'reason', 300, false);
  if v_reason is null then
    perform app.fail('VALIDATION', 'Give a reason; the user sees it.', '{"field":"reason"}');
  end if;
  r.note := v_reason;
  r.status := 'REJECTED';
  r.decided_at := v_now;
  r.decided_by := left(coalesce(auth.jwt() ->> 'email', 'admin'), 254);
  update app.gift_requests set status = r.status, decided_at = r.decided_at, decided_by = r.decided_by, note = r.note
  where id = r.id;
  perform app.wallet_add(r.uid, p_available => r.points);
  perform app.sync_gift_ledger(r);
  perform app.notify(r.uid, 'GIFT_REJECTED', 'Gift Rejected',
                     'Your ' || r.gift_name || ' request was rejected: ' || rtrim(v_reason, '.') || '. '
                     || app.group_in(r.points) || ' points are back.',
                     v_now, 'red', 'gift', app.link('Gifts'));
  return app.admin_gift_request_json(r);
end $$;

-- ================================================================ push (ADR-0016's outbox)

-- A row may now be for a gift request too, still exactly one thing.
alter table app.push_outbox drop constraint push_outbox_event_check;
alter table app.push_outbox add constraint push_outbox_event_check check (event in (
  'REDEMPTION_REQUEST', 'CASH_GIVEN', 'REDEMPTION_DECLINED',
  'REDEMPTION_CANCELLED', 'REDEMPTION_EXPIRED', 'REDEMPTION_COMPLETED', 'REDEMPTION_AUTO_COMPLETED',
  'REDEMPTION_DISPUTED', 'DISPUTE_RESOLVED', 'CLAIM_PAID', 'CLAIM_REJECTED',
  'GIFT_DELIVERED', 'GIFT_REJECTED'));
alter table app.push_outbox
  add column gift_request_id text,
  drop constraint push_outbox_one_ref,
  add constraint push_outbox_one_ref check (num_nonnulls(redemption_id, claim_id, gift_request_id) = 1),
  add constraint push_outbox_gift_request_id_event_uid_key unique (gift_request_id, event, uid);

-- A gift request delivered or rejected: one push to its user, the same words as the in-app alert,
-- opening Gifts. As app.push_insert: none for a paused or closed user or one with no device, and a
-- failure only loses the push.
create function app.push_on_gift_request() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_event text := case new.status when 'DELIVERED' then 'GIFT_DELIVERED' when 'REJECTED' then 'GIFT_REJECTED' end;
  v_to app.profiles;
  v_title text;
  v_body text;
begin
  if v_event is null then
    return null;
  end if;
  begin
    v_to := app.profile_by_uid(new.uid);
    if v_to.uid is null or v_to.status in ('BLOCKED', 'TERMINATED')
       or not exists (select 1 from app.push_tokens t where t.uid = v_to.uid) then
      return null;
    end if;
    if v_event = 'GIFT_DELIVERED' then
      v_title := 'Gift Delivered';
      v_body := 'Pantan has delivered your ' || new.gift_name || '.';
    else
      v_title := 'Gift Rejected';
      v_body := 'Your ' || new.gift_name || ' request was rejected: ' || rtrim(coalesce(new.note, ''), '.') || '. '
                || app.group_in(new.points) || ' points are back.';
    end if;
    insert into app.push_outbox (uid, event, gift_request_id, title, body, data, created_at)
    values (v_to.uid, v_event, new.id, v_title, v_body,
            jsonb_build_object('kind', v_event, 'giftRequestId', new.id, 'screen', 'Gifts'), app.clock())
    on conflict do nothing;
  exception when others then
    raise warning 'pantan push: enqueue % for % failed: %', v_event, new.id, sqlerrm;
  end;
  return null;
end $$;

create trigger pantan_push_on_gift_request
  after update of status on app.gift_requests
  for each row when (old.status = 'PENDING' and new.status in ('DELIVERED', 'REJECTED'))
  execute function app.push_on_gift_request();

-- ================================================================ ADR-0015 §2's levels

-- The panel no longer edits them; get_app_config keeps serving them for the app already on phones.
delete from app.api_ops where op in ('admin_get_milestones', 'admin_set_milestones');
drop function app.op_admin_get_milestones(app.profiles, jsonb);
drop function app.op_admin_set_milestones(app.profiles, jsonb);
update app.settings
set note = 'ADR-0015 §2: milestone levels per role, served in get_app_config for apps before ADR-0022 (which replaced them with gifts). No longer edited.'
where key = 'milestone_levels';

-- ================================================================ limits

-- Guests may look (ADR-0022 §2) but only an active electrician or dealer may redeem. Reads aren't
-- audited, as with banners; every change is.
insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit, flags) values
  ('list_gifts',                 'guest', '{ELECTRICIAN,DEALER}', 30, 1000, null, null, false, null),
  ('redeem_gift',                'user',  '{ELECTRICIAN,DEALER}', 5,  20,   null, null, false, '{"*": "gifts"}'),
  ('list_my_gift_requests',      'guest', '{ELECTRICIAN,DEALER}', 30, 1000, null, null, false, null),
  ('admin_list_gifts',           'admin', null, 60, 3000, null, null, false, null),
  ('admin_save_gift',            'admin', null, 30, 500,  null, null, true,  null),
  ('admin_reorder_gifts',        'admin', null, 30, 500,  null, null, true,  null),
  ('admin_delete_gift',          'admin', null, 30, 500,  null, null, true,  null),
  ('admin_list_gift_requests',   'admin', null, 60, 3000, null, null, false, null),
  ('admin_deliver_gift_request', 'admin', null, 60, 2000, null, null, true,  null),
  ('admin_reject_gift_request',  'admin', null, 60, 2000, null, null, true,  null);

-- ================================================================ lock everything down

-- As in 20261223000028_banner_roles.sql, plus row level security on the two new tables: no API role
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
