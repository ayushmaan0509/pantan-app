-- Redemption (build spec §10.2, ADR-0008 §3): one hold-and-confirm engine for electrician →
-- dealer (E2D) and dealer → their distributor (D2S). The receiver never approves or rejects.
-- Port of rules.ts (assertPartner, the state machine, wallet effects, timers) and the
-- matching MockApi methods.

-- ================================================================ partner checks

-- Partner checks shared by resolve_partner_qr and create_redemption, in order: role, exists and
-- active (INVALID), linked distributor (NOT_LINKED), taking redemptions (PAUSED).
create function app.assert_partner(p_redeemer app.profiles, p_partner app.profiles, p_expect text)
returns void
language plpgsql stable set search_path = '' as $$
declare
  v_want text := case p_redeemer.role when 'ELECTRICIAN' then 'DEALER'
                                      when 'DEALER' then 'DISTRIBUTOR' end;
  v_linked app.profiles;
begin
  if v_want is null then
    perform app.fail('WRONG_ROLE', 'Distributors claim their points from Pantan instead.');
  end if;
  if p_expect is not null and p_expect <> v_want then
    perform app.fail('WRONG_ROLE', case when v_want = 'DEALER'
                                        then 'Electricians redeem at a dealer counter.'
                                        else 'Dealers redeem with their distributor.' end);
  end if;
  if p_partner.uid is null or p_partner.role <> v_want or p_partner.status <> 'ACTIVE' then
    perform app.fail('INVALID', case when v_want = 'DEALER' then 'This is not a Pantan dealer QR.'
                                     else 'This is not a Pantan distributor QR.' end);
  end if;
  if v_want = 'DISTRIBUTOR' and p_partner.uid is distinct from p_redeemer.linked_distributor_uid then
    v_linked := app.profile_by_uid(p_redeemer.linked_distributor_uid);
    perform app.fail('NOT_LINKED',
      case when v_linked.uid is not null
           then 'This is not your linked distributor (' || app.display_name(v_linked) || ' · ' || v_linked.public_id || ').'
           else 'You are not linked to a distributor.' end,
      jsonb_build_object('linked', case when v_linked.uid is not null then app.partner_summary(v_linked) end));
  end if;
  if p_partner.taking_redemptions is false then
    perform app.fail('PAUSED', app.display_name(p_partner) || ' has paused redemptions right now.',
                     jsonb_build_object('partner', app.partner_summary(p_partner)));
  end if;
end $$;

-- ================================================================ the state machine

-- Applies one step of the §10.2 state machine with its timestamps, wallet effects, ledger rows
-- and notifications. Anything not listed is INVALID_STATE. The receiver's balance never moves
-- until the points are theirs (COMPLETED or RESOLVED_RECEIVER).
create function app.transition_redemption(r app.redemptions, p_action text, p_at timestamptz)
returns app.redemptions
language plpgsql set search_path = '' as $$
declare
  v_from text := case p_action
    when 'CONFIRM' then 'HELD' when 'AUTO_COMPLETE' then 'HELD' when 'CANCEL' then 'HELD'
    when 'RETURN' then 'CANCELLED_RETURNING' when 'REPORT' then 'CANCELLED_RETURNING'
    when 'RESOLVE_RECEIVER' then 'DISPUTED' when 'RESOLVE_REDEEMER' then 'DISPUTED' end;
  p bigint := r.points;
begin
  if v_from is null or r.state <> v_from then
    perform app.fail('INVALID_STATE', 'This redemption is ' || lower(r.state) || '.',
                     jsonb_build_object('state', r.state));
  end if;
  case p_action
    when 'CONFIRM', 'AUTO_COMPLETE' then
      r.state := 'COMPLETED';
      r.completed_at := p_at;
      r.completed_by := case when p_action = 'CONFIRM' then 'REDEEMER' else 'AUTO' end;
      perform app.wallet_add(r.redeemer_uid, p_on_hold => -p);
      perform app.wallet_add(r.receiver_uid, p_available => p, p_lifetime => p);
    when 'CANCEL' then
      r.state := 'CANCELLED_RETURNING';
      r.cancelled_at := p_at;
      r.return_at := p_at + make_interval(hours => app.setting_int('cancel_return_hours'));
      r.report_deadline := p_at + make_interval(hours => app.setting_int('report_window_hours'));
    when 'RETURN' then
      r.state := 'RETURNED';
      perform app.wallet_add(r.redeemer_uid, p_on_hold => -p, p_available => p);
    when 'REPORT' then
      r.state := 'DISPUTED';
      r.reported_at := p_at;
      insert into app.fraud_flags as f (uid, reported_cancels) values (r.redeemer_uid, 1)
      on conflict (uid) do update set reported_cancels = f.reported_cancels + 1;
      perform app.wallet_add(r.redeemer_uid, p_on_hold => -p, p_frozen => p);
    when 'RESOLVE_RECEIVER', 'RESOLVE_REDEEMER' then
      r.resolved_at := p_at;
      if p_action = 'RESOLVE_RECEIVER' then
        r.state := 'RESOLVED_RECEIVER';
        r.resolution := 'RECEIVER';
        perform app.wallet_add(r.redeemer_uid, p_frozen => -p);
        perform app.wallet_add(r.receiver_uid, p_available => p, p_lifetime => p);
      else
        r.state := 'RESOLVED_REDEEMER';
        r.resolution := 'REDEEMER';
        perform app.wallet_add(r.redeemer_uid, p_frozen => -p, p_available => p);
      end if;
  end case;
  update app.redemptions set
    state = r.state, completed_at = r.completed_at, completed_by = r.completed_by,
    cancelled_at = r.cancelled_at, return_at = r.return_at, report_deadline = r.report_deadline,
    reported_at = r.reported_at, resolved_at = r.resolved_at, resolution = r.resolution
  where id = r.id;
  perform app.sync_redemption_ledger(r);
  perform app.notify_redemption(r, p_action, p_at);
  return r;
end $$;

-- Runs due timers: HELD past auto_complete_at → COMPLETED, CANCELLED_RETURNING past return_at
-- (not reported) → RETURNED, each stamped with its deadline. public.api runs this for the
-- caller's redemptions before every signed-in request (like the mock's tick); a scheduled job
-- runs it for everyone every five minutes. Bounded per run (ADR-0009 §12).
create function app.process_due_timers(p_uid uuid default null, p_limit integer default 200)
returns integer
language plpgsql set search_path = '' as $$
declare
  r app.redemptions;
  v_now timestamptz := app.clock();
  v_done integer := 0;
begin
  for r in
    select * from app.redemptions
    where ((state = 'HELD' and auto_complete_at <= v_now)
           or (state = 'CANCELLED_RETURNING' and return_at <= v_now))
      and (p_uid is null or redeemer_uid = p_uid or receiver_uid = p_uid)
    order by case when state = 'HELD' then auto_complete_at else return_at end
    limit p_limit
    for update skip locked
  loop
    if r.state = 'HELD' then
      perform app.transition_redemption(r, 'AUTO_COMPLETE', r.auto_complete_at);
    else
      perform app.transition_redemption(r, 'RETURN', r.return_at);
    end if;
    v_done := v_done + 1;
  end loop;
  return v_done;
end $$;

-- A redemption the caller is a party to, locked for the rest of the request.
create function app.my_redemption(p_user app.profiles, p_id text) returns app.redemptions
language plpgsql set search_path = '' as $$
declare
  r app.redemptions;
begin
  select * into r from app.redemptions
  where id = upper(trim(coalesce(p_id, ''))) and p_user.uid in (redeemer_uid, receiver_uid)
  for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Redemption not found.');
  end if;
  return r;
end $$;

-- ================================================================ ops: redeemer side

create function app.op_resolve_partner_qr(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_expect text := p_args ->> 'expect';
  v_parsed record;
  v_partner app.profiles;
begin
  if v_expect is null or v_expect not in ('DEALER', 'DISTRIBUTOR') then
    perform app.fail('VALIDATION', 'Unknown partner type.', '{"field":"expect"}');
  end if;
  v_parsed := app.parse_qr(app.arg_text(p_args, 'payload', 200));
  if v_parsed.kind <> v_expect then
    perform app.fail('INVALID', case when v_expect = 'DEALER' then 'This is not a Pantan dealer QR.'
                                     else 'This is not a Pantan distributor QR.' end);
  end if;
  select * into v_partner from app.profiles where public_id = v_parsed.id;
  perform app.assert_partner(p_user, v_partner, v_expect);
  return app.partner_summary(v_partner);
end $$;

create function app.op_create_redemption(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_partner_id text := app.arg_text(p_args, 'partnerId', 60);
  v_partner app.profiles;
  v_held text;
  v_points bigint;
  v_min integer;
  v_available bigint;
  v_now timestamptz := app.clock();
  r app.redemptions;
begin
  if v_partner_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_partner := app.profile_by_uid(v_partner_id::uuid);
  else
    select * into v_partner from app.profiles where public_id = app.normalise_code(v_partner_id);
  end if;
  perform app.assert_partner(p_user, v_partner, null);
  -- Lock the wallet first, so two requests can't both spend the same points.
  select available into v_available from app.wallets where uid = p_user.uid for update;
  select id into v_held from app.redemptions where redeemer_uid = p_user.uid and state = 'HELD';
  if v_held is not null then
    perform app.fail('ACTIVE_EXISTS', 'Finish your current redemption first.',
                     jsonb_build_object('redemptionId', v_held));
  end if;
  v_points := app.arg_int(p_args, 'points', -1000000000, 1000000000);
  v_min := case when p_user.role = 'ELECTRICIAN' then app.setting_int('min_redeem_electrician') else 1 end;
  if v_points < v_min then
    perform app.fail('BELOW_MIN', 'Minimum ' || v_min || ' points to redeem.', jsonb_build_object('min', v_min));
  end if;
  if v_points > v_available then
    perform app.fail('INSUFFICIENT', 'You have ' || v_available || ' points.',
                     jsonb_build_object('available', v_available));
  end if;

  r.kind := case when p_user.role = 'ELECTRICIAN' then 'E2D' else 'D2S' end;
  r.id := case when r.kind = 'E2D' then app.unique_id('RD-', 5, 'app.redemptions', 'id')
               else app.unique_id('ST-', 4, 'app.redemptions', 'id') end;
  r.redeemer_uid := p_user.uid;
  r.receiver_uid := v_partner.uid;
  r.points := v_points;
  r.state := 'HELD';
  r.created_at := v_now;
  r.auto_complete_at := v_now + make_interval(hours => app.setting_int('auto_complete_hours'));
  insert into app.redemptions select (r).*;
  perform app.wallet_add(p_user.uid, p_available => -v_points, p_on_hold => v_points);
  perform app.sync_redemption_ledger(r);
  perform app.notify_redemption(r, 'CREATE', v_now);
  return app.redemption_json(r);
end $$;

create function app.op_get_redemption(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  return app.redemption_json(app.my_redemption(p_user, p_args ->> 'id'));
end $$;

-- My HELD, CANCELLED_RETURNING or DISPUTED outgoing redemption, if any.
create function app.op_get_active_redemption(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce((
    select app.redemption_json(r) from app.redemptions r
    where r.redeemer_uid = p_user.uid and r.state in ('HELD', 'CANCELLED_RETURNING', 'DISPUTED')
    order by r.created_at desc, r.id desc
    limit 1), 'null'::jsonb)
$$;

create function app.op_confirm_cash_received(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions := app.my_redemption(p_user, p_args ->> 'id');
begin
  if r.redeemer_uid <> p_user.uid then
    perform app.fail('INVALID_STATE', 'Only the person redeeming confirms the cash.', '{"reason":"NOT_REDEEMER"}');
  end if;
  if r.state = 'COMPLETED' then
    return app.redemption_json(r);           -- e.g. auto-completed a moment ago
  end if;
  return app.redemption_json(app.transition_redemption(r, 'CONFIRM', app.clock()));
end $$;

create function app.op_cancel_redemption(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions := app.my_redemption(p_user, p_args ->> 'id');
begin
  if r.redeemer_uid <> p_user.uid then
    perform app.fail('INVALID_STATE', 'Only the person redeeming can cancel.', '{"reason":"NOT_REDEEMER"}');
  end if;
  if r.state = 'CANCELLED_RETURNING' then
    return app.redemption_json(r);
  end if;
  return app.redemption_json(app.transition_redemption(r, 'CANCEL', app.clock()));
end $$;

-- ================================================================ ops: receiver side

-- IN PROGRESS = HELD; TODAY / EARLIER by creation day in India, each newest first. EARLIER is
-- capped at the latest 50 (ADR-0009 §12); full history is in the ledger.
create function app.op_list_incoming_redemptions(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'inProgress', (select coalesce(jsonb_agg(app.redemption_json(r) order by r.created_at desc, r.id desc), '[]')
                   from app.redemptions r
                   where r.receiver_uid = p_user.uid and r.state = 'HELD'),
    'today', (select coalesce(jsonb_agg(app.redemption_json(r) order by r.created_at desc, r.id desc), '[]')
              from app.redemptions r
              where r.receiver_uid = p_user.uid and r.state <> 'HELD'
                and app.ist_date(r.created_at) = app.ist_date(app.clock())),
    'earlier', (select coalesce(jsonb_agg(e.j order by e.c desc, e.i desc), '[]')
                from (select app.redemption_json(r) as j, r.created_at as c, r.id as i
                      from app.redemptions r
                      where r.receiver_uid = p_user.uid and r.state <> 'HELD'
                        and app.ist_date(r.created_at) <> app.ist_date(app.clock())
                      order by r.created_at desc, r.id desc
                      limit 50) e))
$$;

-- Only CANCELLED_RETURNING, only until report_deadline. A redemption the timer already returned
-- reads as WINDOW_CLOSED, not INVALID_STATE.
create function app.op_report_cash_given(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions := app.my_redemption(p_user, p_args ->> 'id');
  v_now timestamptz := app.clock();
begin
  if r.receiver_uid <> p_user.uid then
    perform app.fail('INVALID_STATE', 'Only the receiver can report cash given.', '{"reason":"NOT_RECEIVER"}');
  end if;
  if r.state = 'RETURNED' then
    perform app.fail('WINDOW_CLOSED', 'Report window closed.');
  end if;
  if r.state <> 'CANCELLED_RETURNING' then
    perform app.fail('INVALID_STATE', 'This redemption is ' || lower(r.state) || '.',
                     jsonb_build_object('state', r.state));
  end if;
  if r.report_deadline is null or v_now > r.report_deadline then
    perform app.fail('WINDOW_CLOSED', 'Report window closed.');
  end if;
  return app.redemption_json(app.transition_redemption(r, 'REPORT', v_now));
end $$;

-- "Today: 3 redemptions · ₹2,000" (dealer) and "This week: …" (distributor, rolling 7 days).
-- Cancelled redemptions don't count.
create function app.op_get_my_qr(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  with counted as (
    select points, created_at from app.redemptions
    where receiver_uid = p_user.uid and state in ('HELD', 'COMPLETED', 'RESOLVED_RECEIVER')
      and created_at > app.clock() - interval '7 days'
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'payload', app.build_qr(p_user.role, p_user.public_id),
    'takingRedemptions', p_user.taking_redemptions is distinct from false,
    'todayCount', (select count(*) from counted where app.ist_date(created_at) = app.ist_date(app.clock())),
    'todayAmount', (select coalesce(sum(points), 0) from counted where app.ist_date(created_at) = app.ist_date(app.clock())),
    'weekCount', (select count(*) from counted),
    'weekAmount', (select coalesce(sum(points), 0) from counted),
    'inProgress', (select app.redemption_json(r) from app.redemptions r
                   where r.receiver_uid = p_user.uid and r.state = 'HELD'
                   order by r.created_at desc, r.id desc limit 1)))
$$;

create function app.op_set_taking_redemptions(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  if jsonb_typeof(p_args -> 'on') is distinct from 'boolean' then
    perform app.fail('VALIDATION', 'On or off?', '{"field":"on"}');
  end if;
  update app.profiles set taking_redemptions = (p_args ->> 'on')::boolean where uid = p_user.uid;
  return 'null'::jsonb;
end $$;

create function app.op_get_distributor_card(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'name', app.display_name(p_user), 'ownerName', p_user.name,
    'serviceAreas', to_jsonb(coalesce(p_user.service_areas, '{}'::text[])),
    'distributorId', p_user.public_id,
    'issuedAt', app.iso(coalesce(p_user.issued_at, p_user.created_at)),
    'qrPayload', app.build_qr('DISTRIBUTOR', p_user.public_id))
$$;

-- ================================================================ ops: admin

create function app.op_admin_resolve_dispute(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions;
  v_to text := p_args ->> 'to';
begin
  if v_to is null or v_to not in ('RECEIVER', 'REDEEMER') then
    perform app.fail('VALIDATION', 'Resolve to RECEIVER or REDEEMER.', '{"field":"to"}');
  end if;
  select * into r from app.redemptions where id = upper(trim(coalesce(p_args ->> 'id', ''))) for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Redemption not found.');
  end if;
  return app.redemption_json(app.transition_redemption(r, 'RESOLVE_' || v_to, app.clock()));
end $$;
