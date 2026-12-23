-- The cash handshake (ADR-0014 §1). Supersedes the "receiver never approves" rule and the 24-hour
-- cancel-return path for new redemptions. One engine still serves electrician → dealer (E2D) and
-- dealer → distributor (D2S); the redeemer cashes out, the receiver hands over the cash.
--
--   HELD ──receiver: Give cash──▶ CASH_GIVEN ──redeemer slides──▶ COMPLETED
--     │                             │   └──auto_complete_hours pass──▶ COMPLETED (AUTO)
--     │                             └──redeemer: "I didn't get the cash"──▶ DISPUTED ──admin──▶ RESOLVED_*
--     ├──receiver: Decline──────────▶ RETURNED (DECLINED)   points back at once
--     ├──redeemer: Cancel───────────▶ RETURNED (CANCELLED)  points back at once
--     └──receiver_answer_minutes pass▶ RETURNED (EXPIRED)    points back at once
--
-- - Give cash never moves points. Only the redeemer's slide, or the timer after Give cash, does.
-- - The redeemer can't cancel after CASH_GIVEN, so "take the cash, then cancel" is closed off.
-- - One open (HELD or CASH_GIVEN) redemption per redeemer, enforced by a unique index.
-- - Redemptions already CANCELLED_RETURNING or DISPUTED keep their old timers and paths
--   (RETURN, REPORT, RESOLVE_*). HELD ones move to the answer timer, counted from deploy time.
-- - Timers still run lazily for the caller in public.api, and for everyone in job_timers.
-- - Each step notifies the person who must act next (see app.notify_redemption).

insert into app.settings (key, value, note) values
  ('receiver_answer_minutes', '15',
   'Minutes the receiver has to tap Give cash or Decline before a request expires and the points go back (ADR-0014 §1)');
update app.settings
set note = 'Hours after the receiver taps Give cash until the redemption completes by itself (ADR-0014 §1)'
where key = 'auto_complete_hours';
update app.settings
set note = 'Only for redemptions cancelled before ADR-0014 (CANCELLED_RETURNING): build spec §10.2'
where key in ('cancel_return_hours', 'report_window_hours');

-- ================================================================ table

alter table app.redemptions drop constraint redemptions_state_check;
alter table app.redemptions add constraint redemptions_state_check
  check (state in ('HELD', 'CASH_GIVEN', 'COMPLETED', 'CANCELLED_RETURNING', 'RETURNED', 'DISPUTED',
                   'RESOLVED_RECEIVER', 'RESOLVED_REDEEMER'));

alter table app.redemptions
  -- Set when the receiver taps Give cash; null while HELD.
  alter column auto_complete_at drop not null,
  -- HELD: the receiver must answer by then, or the request expires.
  add column answer_by     timestamptz,
  add column cash_given_at timestamptz,
  -- RETURNED: when the points went back, and why.
  add column returned_at   timestamptz,
  add column return_reason text check (return_reason in ('CANCELLED', 'DECLINED', 'EXPIRED')),
  -- DISPUTED: who raised it. RECEIVER: "I gave cash" after a pre-ADR-0014 cancel (report_cash_given);
  -- REDEEMER: "I didn't get the cash" after Give cash (report_cash_not_received).
  add column disputed_by   text check (disputed_by in ('RECEIVER', 'REDEEMER'));

-- Every RETURNED row so far came from a cancellation's 24-hour timer.
update app.redemptions set returned_at = return_at, return_reason = 'CANCELLED' where state = 'RETURNED';
update app.redemptions set disputed_by = 'RECEIVER' where reported_at is not null;
-- Requests waiting at deploy time get the answer timer from now. They no longer auto-complete.
update app.redemptions
set answer_by = app.clock() + make_interval(mins => app.setting_int('receiver_answer_minutes')),
    auto_complete_at = null
where state = 'HELD';

-- One open redemption per redeemer: HELD or CASH_GIVEN (build spec §10.2, ADR-0014 §1).
drop index app.redemptions_one_held;
create unique index redemptions_one_open on app.redemptions (redeemer_uid) where state in ('HELD', 'CASH_GIVEN');
drop index app.redemptions_auto_complete;
create index redemptions_auto_complete on app.redemptions (auto_complete_at) where state = 'CASH_GIVEN';
create index redemptions_answer_by on app.redemptions (answer_by) where state = 'HELD';
-- The admin panel's alarm: disputes raised since a moment.
create index redemptions_disputed_at on app.redemptions (reported_at) where state = 'DISPUTED';

-- ================================================================ views

-- As before, plus answerBy, cashGivenAt, returnedAt, returnReason and disputedBy. autoCompleteAt is
-- now absent while HELD: it's set when the receiver taps Give cash.
create or replace function app.redemption_json(r app.redemptions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'kind', r.kind,
    'redeemer', (select app.party_ref(p) from app.profiles p where p.uid = r.redeemer_uid),
    'receiver', (select app.party_ref(p) from app.profiles p where p.uid = r.receiver_uid),
    'points', r.points, 'state', r.state,
    'createdAt', app.iso(r.created_at), 'answerBy', app.iso(r.answer_by),
    'cashGivenAt', app.iso(r.cash_given_at), 'autoCompleteAt', app.iso(r.auto_complete_at),
    'completedAt', app.iso(r.completed_at), 'completedBy', r.completed_by,
    'cancelledAt', app.iso(r.cancelled_at), 'returnAt', app.iso(r.return_at),
    'reportDeadline', app.iso(r.report_deadline), 'reportedAt', app.iso(r.reported_at),
    'returnedAt', app.iso(r.returned_at), 'returnReason', r.return_reason,
    'disputedBy', r.disputed_by,
    'resolvedAt', app.iso(r.resolved_at), 'resolution', r.resolution))
$$;

-- The admin panel's DisputeRow, plus cashGivenAt and disputedBy.
create or replace function app.admin_dispute_row(r app.redemptions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'kind', r.kind, 'state', r.state, 'points', r.points,
    'amountInr', r.points * app.setting_int('point_value_inr'),
    'createdAt', app.iso(r.created_at), 'cashGivenAt', app.iso(r.cash_given_at),
    'cancelledAt', app.iso(r.cancelled_at), 'reportedAt', app.iso(r.reported_at),
    'disputedBy', r.disputed_by,
    'resolvedAt', app.iso(r.resolved_at), 'resolution', r.resolution,
    'redeemer', (select app.admin_party(p) || jsonb_build_object(
                          'reportedCancels', coalesce((select f.reported_cancels from app.fraud_flags f
                                                       where f.uid = p.uid), 0))
                 from app.profiles p where p.uid = r.redeemer_uid),
    'receiver', (select app.admin_party(p) from app.profiles p where p.uid = r.receiver_uid)))
$$;

-- Both parties' ledger rows for a redemption, as before, plus the new states. The receiver still
-- has no row while the request is open (HELD, CASH_GIVEN): the points aren't his until COMPLETED.
create or replace function app.sync_redemption_ledger(r app.redemptions) returns void
language plpgsql set search_path = '' as $$
declare
  v_redeemer app.profiles := app.profile_by_uid(r.redeemer_uid);
  v_receiver app.profiles := app.profile_by_uid(r.receiver_uid);
  p bigint := r.points;
  e2d boolean := r.kind = 'E2D';
  rx text := app.display_name(v_receiver);
  v_from text := app.display_name(v_redeemer);
  cash text := app.inr(r.points);
  by_redeemer boolean := r.disputed_by = 'REDEEMER';
  redeemed text;
  o app.ledger;
  i app.ledger;
begin
  redeemed := case when e2d then 'Reward Redeemed' else 'Redeemed with ' || rx end;
  o := row('led_' || r.id || '_out', r.redeemer_uid, 'REDEEM_DEBIT', -p, null, null, null, false,
           'redeem', 'REDEMPTION', r.id, r.created_at)::app.ledger;
  case r.state
    when 'HELD', 'CASH_GIVEN' then
      o.title := redeemed;
      o.subtitle := case when e2d then cash || ' cash · ' || rx else 'Collecting ' || cash || ' cash · ' || r.id end;
      o.status := 'collecting';
    when 'COMPLETED', 'RESOLVED_RECEIVER' then
      o.title := redeemed;
      o.subtitle := case when e2d then cash || ' cash · ' || rx else 'Got ' || cash || ' cash · ' || r.id end;
      o.status := 'done';
    when 'CANCELLED_RETURNING' then
      o.title := 'Redemption Cancelled';
      o.subtitle := rx || ' · Cancelled by you · returning in ' || app.setting_int('cancel_return_hours') || ' hrs';
      o.status := 'returning';
    when 'DISPUTED' then
      if by_redeemer then
        o.title := redeemed;
        o.subtitle := rx || ' · Cash not received · under review';
      else
        o.title := 'Redemption Cancelled';
        o.subtitle := rx || ' · Reported by ' || case when e2d then 'dealer' else 'distributor' end || ' · under review';
      end if;
      o.status := 'review';
    when 'RETURNED' then
      case r.return_reason
        when 'DECLINED' then
          o.title := 'Redemption Declined';
          o.subtitle := rx || ' · Declined · points returned';
        when 'EXPIRED' then
          o.title := 'Redemption Expired';
          o.subtitle := rx || ' · No answer · points returned';
        else
          o.title := 'Redemption Cancelled';
          o.subtitle := rx || ' · Cancelled by you · points returned';
      end case;
      o.status := 'cancelled';
      o.struck := true;
    when 'RESOLVED_REDEEMER' then
      o.title := 'Redemption Cancelled';
      o.subtitle := rx || ' · Points returned after review';
      o.status := 'cancelled';
      o.struck := true;
  end case;
  perform app.ledger_upsert(o);

  i := row('led_' || r.id || '_in', r.receiver_uid, null, p, null, null, null, false,
           'earn', 'REDEMPTION', r.id, null)::app.ledger;
  case r.state
    when 'HELD', 'CASH_GIVEN' then
      delete from app.ledger where id = i.id;
      return;
    when 'COMPLETED', 'RESOLVED_RECEIVER' then
      i.type := 'REDEEM_CREDIT';
      i.title := 'From ' || v_from;
      i.status := 'credited';
      if r.state = 'COMPLETED' then
        i.subtitle := 'Gave ' || cash || ' cash';
        i.created_at := coalesce(r.completed_at, r.created_at);
      else
        i.subtitle := 'Gave ' || cash || ' cash · confirmed by Pantan';
        i.created_at := coalesce(r.resolved_at, r.created_at);
      end if;
    else
      -- The receiver's memo shows the amount struck through but never counts.
      i.type := 'REDEEM_CANCELLED';
      i.title := 'Request Cancelled';
      i.created_at := coalesce(r.cancelled_at, r.returned_at, r.reported_at, r.created_at);
      case r.state
        when 'DISPUTED' then
          if by_redeemer then
            i.title := 'Cash Disputed';
            i.subtitle := v_from || ' · Says cash not received';
          else
            i.subtitle := v_from || ' · Reported to Pantan';
          end if;
          i.status := 'review';
        when 'RESOLVED_REDEEMER' then
          if by_redeemer then
            i.title := 'Cash Disputed';
          end if;
          i.subtitle := v_from || ' · Points returned after review';
          i.status := 'cancelled';
          i.struck := true;
        when 'RETURNED' then
          case r.return_reason
            when 'DECLINED' then
              i.title := 'Request Declined';
              i.subtitle := v_from || ' · Declined by you';
            when 'EXPIRED' then
              i.title := 'Request Expired';
              i.subtitle := v_from || ' · Not answered in time';
            else
              i.subtitle := v_from || ' · Cancelled by ' || case when e2d then 'electrician' else 'dealer' end;
          end case;
          i.status := 'cancelled';
          i.struck := true;
        else
          i.subtitle := v_from || ' · Cancelled by ' || case when e2d then 'electrician' else 'dealer' end;
          i.status := 'cancelled';
          i.struck := true;
      end case;
  end case;
  perform app.ledger_upsert(i);
end $$;

-- Notifications for one redemption event, to the person who must act next (ADR-0014 §1, §4):
--   CREATE                → receiver  REDEMPTION_STARTED   "Give cash or decline"
--   GIVE_CASH             → redeemer  CASH_GIVEN           "slide to confirm"
--   DECLINE               → redeemer  REDEMPTION_DECLINED
--   EXPIRE                → redeemer  REDEMPTION_EXPIRED
--   CANCEL                → receiver  REDEMPTION_CANCELLED
--   CONFIRM/AUTO_COMPLETE → both      REWARD_REDEEMED / POINTS_RECEIVED (as before)
--   NO_CASH               → receiver  REDEMPTION_DISPUTED
--   RETURN, REPORT, RESOLVE_* as before (RETURN and REPORT only for pre-ADR-0014 cancellations).
create or replace function app.notify_redemption(r app.redemptions, p_event text, p_at timestamptz)
returns void
language plpgsql set search_path = '' as $$
declare
  v_redeemer app.profiles := app.profile_by_uid(r.redeemer_uid);
  v_receiver app.profiles := app.profile_by_uid(r.receiver_uid);
  e2d boolean := r.kind = 'E2D';
  pts text := app.group_in(r.points);
  cash text := app.inr(r.points);
  rx text := app.display_name(v_receiver);
  v_from text := app.display_name(v_redeemer);
  id jsonb := jsonb_build_object('id', r.id);
  -- Route names per side (apps/mobile src/app/navigation/routes.ts).
  out_waiting text := case when e2d then 'RedeemWaiting' else 'DealerSettleWaiting' end;
  out_done text := case when e2d then 'RedeemDone' else 'DealerSettleDone' end;
  out_cancelled text := case when e2d then 'RedeemCancelled' else 'DealerSettleCancelled' end;
  out_disputed text := case when e2d then 'RedeemDisputed' else 'DealerHistory' end;
  out_history text := case when e2d then 'History' else 'DealerHistory' end;
  -- DealerCancelNotice / DistCancelNotice are no longer linked: a cancellation can't be reported
  -- now, because the receiver never hands cash over without tapping Give cash first.
  in_detail text := case when e2d then 'DealerRequestDetail' else 'DistRequestDetail' end;
  in_history text := case when e2d then 'DealerHistory' else 'DistHistory' end;
  auto boolean := p_event = 'AUTO_COMPLETE';
begin
  case p_event
    when 'CREATE' then
      perform app.notify(r.receiver_uid, 'REDEMPTION_STARTED', 'Cash Request',
        v_from || ' wants ' || cash || ' cash for ' || pts || ' points. Give the cash or decline within ' ||
          app.setting_int('receiver_answer_minutes') || ' minutes.',
        p_at, 'amber', 'cash', app.link(in_detail, id));
    when 'GIVE_CASH' then
      perform app.notify(r.redeemer_uid, 'CASH_GIVEN', 'Cash Given',
        rx || ' gave you ' || cash || ' cash. Slide to confirm you received it.',
        p_at, 'amber', 'cash', app.link(out_waiting, id));
    when 'DECLINE' then
      perform app.notify(r.redeemer_uid, 'REDEMPTION_DECLINED', 'Request Declined',
        rx || ' declined your ' || cash || ' request. ' || pts || ' points are back in your account.',
        p_at, 'red', 'close', app.link(out_cancelled, id));
    when 'EXPIRE' then
      perform app.notify(r.redeemer_uid, 'REDEMPTION_EXPIRED', 'Request Expired',
        rx || ' didn''t answer your ' || cash || ' request in time. ' || pts || ' points are back in your account.',
        p_at, 'ink', 'clock', app.link(out_cancelled, id));
    when 'CANCEL' then
      perform app.notify(r.receiver_uid, 'REDEMPTION_CANCELLED', 'Request Cancelled',
        v_from || ' cancelled the ' || cash || ' request. Don''t give the cash.',
        p_at, 'ink', 'undo', app.link(in_detail, id));
    when 'CONFIRM', 'AUTO_COMPLETE' then
      if e2d then
        perform app.notify(r.redeemer_uid, 'REWARD_REDEEMED', 'Reward Redeemed',
          case when auto then 'Your ' || cash || ' redemption at ' || rx || ' was completed automatically.'
               else 'You redeemed ' || pts || ' points for ' || cash || ' cash at ' || rx || '.' end,
          p_at, 'amber', 'gift', app.link(out_done, id));
      else
        perform app.notify(r.redeemer_uid, 'REWARD_REDEEMED', 'Points Redeemed',
          case when auto then 'Your ' || cash || ' redemption with ' || rx || ' was completed automatically.'
               else rx || ' gave you ' || cash || ' cash.' end,
          p_at, 'green', 'check', app.link(out_done, id));
      end if;
      perform app.notify(r.receiver_uid, 'POINTS_RECEIVED', 'Points Received',
        'You gave ' || cash || ' cash to ' || v_from || '. ' || pts || ' points added.',
        p_at, 'green', 'check', app.link(in_history));
    when 'NO_CASH' then
      perform app.notify(r.receiver_uid, 'REDEMPTION_DISPUTED', 'Cash Not Received',
        v_from || ' says the ' || cash || ' cash wasn''t received. Pantan will check and decide; the points stay frozen until then.',
        p_at, 'red', 'alert', app.link(in_detail, id));
    when 'REPORT' then
      perform app.notify(r.redeemer_uid, 'REDEMPTION_UNDER_REVIEW', 'Redemption Under Review',
        rx || ' says they gave you ' || cash || '. Your points are frozen while Pantan checks.',
        p_at, 'red', 'alert', app.link(out_disputed, id));
    when 'RETURN' then
      perform app.notify(r.redeemer_uid, 'POINTS_RETURNED', 'Points Returned',
        pts || ' points from your cancelled redemption at ' || rx || ' are back in your account.',
        p_at, 'green', 'undo', app.link(out_history));
    when 'RESOLVE_RECEIVER' then
      perform app.notify(r.receiver_uid, 'POINTS_RECEIVED', 'Points Received',
        'Pantan confirmed you gave ' || cash || ' cash to ' || v_from || '. ' || pts || ' points added.',
        p_at, 'green', 'check', app.link(in_history));
      perform app.notify(r.redeemer_uid, 'REVIEW_COMPLETE', 'Review Complete',
        'Pantan checked your ' || cash || ' redemption at ' || rx || '. The points went to ' || rx || '.',
        p_at, 'ink', 'shieldCheck', app.link(out_history));
    when 'RESOLVE_REDEEMER' then
      perform app.notify(r.redeemer_uid, 'POINTS_RETURNED', 'Points Returned',
        'Pantan checked your ' || cash || ' redemption at ' || rx || '. ' || pts || ' points are back in your account.',
        p_at, 'green', 'undo', app.link(out_history));
      perform app.notify(r.receiver_uid, 'REVIEW_COMPLETE', 'Review Complete',
        'Pantan checked ' || v_from || '''s ' || cash || ' redemption. The points went back to ' || v_from || '.',
        p_at, 'ink', 'shieldCheck', app.link(in_history));
  end case;
end $$;

-- ================================================================ the state machine

-- One step, with its timestamps, wallet effects, ledger rows and notifications. Anything not
-- listed is INVALID_STATE. The receiver's balance never moves until the points are his.
create or replace function app.transition_redemption(r app.redemptions, p_action text, p_at timestamptz)
returns app.redemptions
language plpgsql set search_path = '' as $$
declare
  v_from text := case p_action
    when 'GIVE_CASH' then 'HELD' when 'DECLINE' then 'HELD' when 'CANCEL' then 'HELD' when 'EXPIRE' then 'HELD'
    when 'CONFIRM' then 'CASH_GIVEN' when 'AUTO_COMPLETE' then 'CASH_GIVEN' when 'NO_CASH' then 'CASH_GIVEN'
    when 'RETURN' then 'CANCELLED_RETURNING' when 'REPORT' then 'CANCELLED_RETURNING'
    when 'RESOLVE_RECEIVER' then 'DISPUTED' when 'RESOLVE_REDEEMER' then 'DISPUTED' end;
  p bigint := r.points;
begin
  if v_from is null or r.state <> v_from then
    perform app.fail('INVALID_STATE', 'This redemption is ' || lower(replace(r.state, '_', ' ')) || '.',
                     jsonb_build_object('state', r.state));
  end if;
  case p_action
    when 'GIVE_CASH' then
      r.state := 'CASH_GIVEN';
      r.cash_given_at := p_at;
      r.auto_complete_at := p_at + make_interval(hours => app.setting_int('auto_complete_hours'));
    when 'DECLINE', 'CANCEL', 'EXPIRE' then
      r.state := 'RETURNED';
      r.returned_at := p_at;
      r.return_reason := case p_action when 'DECLINE' then 'DECLINED' when 'CANCEL' then 'CANCELLED' else 'EXPIRED' end;
      if p_action = 'CANCEL' then
        r.cancelled_at := p_at;
      end if;
      perform app.wallet_add(r.redeemer_uid, p_on_hold => -p, p_available => p);
    when 'CONFIRM', 'AUTO_COMPLETE' then
      r.state := 'COMPLETED';
      r.completed_at := p_at;
      r.completed_by := case when p_action = 'CONFIRM' then 'REDEEMER' else 'AUTO' end;
      perform app.wallet_add(r.redeemer_uid, p_on_hold => -p);
      perform app.wallet_add(r.receiver_uid, p_available => p, p_lifetime => p);
    when 'NO_CASH' then
      r.state := 'DISPUTED';
      r.reported_at := p_at;
      r.disputed_by := 'REDEEMER';
      perform app.wallet_add(r.redeemer_uid, p_on_hold => -p, p_frozen => p);
    when 'RETURN' then
      r.state := 'RETURNED';
      r.returned_at := p_at;
      r.return_reason := 'CANCELLED';
      perform app.wallet_add(r.redeemer_uid, p_on_hold => -p, p_available => p);
    when 'REPORT' then
      r.state := 'DISPUTED';
      r.reported_at := p_at;
      r.disputed_by := 'RECEIVER';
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
    state = r.state, auto_complete_at = r.auto_complete_at, cash_given_at = r.cash_given_at,
    completed_at = r.completed_at, completed_by = r.completed_by,
    cancelled_at = r.cancelled_at, return_at = r.return_at, report_deadline = r.report_deadline,
    reported_at = r.reported_at, returned_at = r.returned_at, return_reason = r.return_reason,
    disputed_by = r.disputed_by, resolved_at = r.resolved_at, resolution = r.resolution
  where id = r.id;
  perform app.sync_redemption_ledger(r);
  perform app.notify_redemption(r, p_action, p_at);
  return r;
end $$;

-- Due timers, each stamped with its deadline: HELD past answer_by → RETURNED (EXPIRED), CASH_GIVEN
-- past auto_complete_at → COMPLETED (AUTO), and pre-ADR-0014 CANCELLED_RETURNING past return_at →
-- RETURNED. public.api runs it for the caller before every signed-in request; job_timers for
-- everyone every five minutes. Bounded per run (ADR-0009 §12).
create or replace function app.process_due_timers(p_uid uuid default null, p_limit integer default 200)
returns integer
language plpgsql set search_path = '' as $$
declare
  r app.redemptions;
  v_now timestamptz := app.clock();
  v_done integer := 0;
begin
  for r in
    select * from app.redemptions
    where ((state = 'HELD' and answer_by <= v_now)
           or (state = 'CASH_GIVEN' and auto_complete_at <= v_now)
           or (state = 'CANCELLED_RETURNING' and return_at <= v_now))
      and (p_uid is null or redeemer_uid = p_uid or receiver_uid = p_uid)
    order by case state when 'HELD' then answer_by when 'CASH_GIVEN' then auto_complete_at else return_at end
    limit p_limit
    for update skip locked
  loop
    case r.state
      when 'HELD' then
        perform app.transition_redemption(r, 'EXPIRE', r.answer_by);
      when 'CASH_GIVEN' then
        perform app.transition_redemption(r, 'AUTO_COMPLETE', r.auto_complete_at);
      else
        perform app.transition_redemption(r, 'RETURN', r.return_at);
    end case;
    v_done := v_done + 1;
  end loop;
  return v_done;
end $$;

-- ================================================================ ops: redeemer side

-- As before, but the request now waits for the receiver's answer (answer_by) and has no
-- auto-complete time yet. ACTIVE_EXISTS covers HELD and CASH_GIVEN.
create or replace function app.op_create_redemption(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_partner_id text := app.arg_text(p_args, 'partnerId', 60);
  v_partner app.profiles;
  v_open text;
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
  select id into v_open from app.redemptions where redeemer_uid = p_user.uid and state in ('HELD', 'CASH_GIVEN');
  if v_open is not null then
    perform app.fail('ACTIVE_EXISTS', 'Finish your current redemption first.',
                     jsonb_build_object('redemptionId', v_open));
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
  r.answer_by := v_now + make_interval(mins => app.setting_int('receiver_answer_minutes'));
  insert into app.redemptions select (r).*;
  perform app.wallet_add(p_user.uid, p_available => -v_points, p_on_hold => v_points);
  perform app.sync_redemption_ledger(r);
  perform app.notify_redemption(r, 'CREATE', v_now);
  return app.redemption_json(r);
end $$;

-- My outgoing redemption the app should show, or null: an open one (HELD, CASH_GIVEN: the lock
-- screen) first, else the newest CANCELLED_RETURNING or DISPUTED.
create or replace function app.op_get_active_redemption(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce((
    select app.redemption_json(r) from app.redemptions r
    where r.redeemer_uid = p_user.uid and r.state in ('HELD', 'CASH_GIVEN', 'CANCELLED_RETURNING', 'DISPUTED')
    order by r.state in ('HELD', 'CASH_GIVEN') desc, r.created_at desc, r.id desc
    limit 1), 'null'::jsonb)
$$;

-- "I received the cash" (the slide): only once the receiver has tapped Give cash.
create or replace function app.op_confirm_cash_received(p_user app.profiles, p_args jsonb) returns jsonb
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
  if r.state = 'HELD' then
    perform app.fail('INVALID_STATE',
      'Wait for ' || (select app.display_name(x) from app.profiles x where x.uid = r.receiver_uid) || ' to give the cash.',
      '{"state":"HELD","reason":"WAITING_FOR_RECEIVER"}');
  end if;
  return app.redemption_json(app.transition_redemption(r, 'CONFIRM', app.clock()));
end $$;

-- Cancel request: only while HELD, and the points come back at once. Cancelling twice is harmless.
create or replace function app.op_cancel_redemption(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions := app.my_redemption(p_user, p_args ->> 'id');
begin
  if r.redeemer_uid <> p_user.uid then
    perform app.fail('INVALID_STATE', 'Only the person redeeming can cancel.', '{"reason":"NOT_REDEEMER"}');
  end if;
  if r.state = 'CANCELLED_RETURNING' or (r.state = 'RETURNED' and r.return_reason = 'CANCELLED') then
    return app.redemption_json(r);
  end if;
  if r.state = 'CASH_GIVEN' then
    perform app.fail('INVALID_STATE',
      (select app.display_name(x) from app.profiles x where x.uid = r.receiver_uid) ||
        ' has already given the cash. Confirm it, or tap "I didn''t get the cash".',
      '{"state":"CASH_GIVEN","reason":"CASH_GIVEN"}');
  end if;
  return app.redemption_json(app.transition_redemption(r, 'CANCEL', app.clock()));
end $$;

-- "I didn't get the cash": CASH_GIVEN → DISPUTED. The points freeze until Pantan decides
-- (admin_resolve_dispute). Asking twice is harmless.
create function app.op_report_cash_not_received(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions := app.my_redemption(p_user, p_args ->> 'id');
begin
  if r.redeemer_uid <> p_user.uid then
    perform app.fail('INVALID_STATE', 'Only the person redeeming can say this.', '{"reason":"NOT_REDEEMER"}');
  end if;
  if r.state = 'DISPUTED' and r.disputed_by = 'REDEEMER' then
    return app.redemption_json(r);
  end if;
  return app.redemption_json(app.transition_redemption(r, 'NO_CASH', app.clock()));
end $$;

-- ================================================================ ops: receiver side

-- The receiver's answer to a HELD request: { id, answer: 'GIVE_CASH' | 'DECLINE' }. Give cash starts
-- the auto-complete timer and asks the redeemer to slide; Decline returns the points at once.
-- Repeating the same answer is harmless.
create function app.op_answer_redemption(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_answer text := p_args ->> 'answer';
  r app.redemptions;
begin
  if v_answer is null or v_answer not in ('GIVE_CASH', 'DECLINE') then
    perform app.fail('VALIDATION', 'Give cash or decline?', '{"field":"answer"}');
  end if;
  r := app.my_redemption(p_user, p_args ->> 'id');
  if r.receiver_uid <> p_user.uid then
    perform app.fail('INVALID_STATE', 'Only the receiver answers a request.', '{"reason":"NOT_RECEIVER"}');
  end if;
  if (v_answer = 'GIVE_CASH' and r.state = 'CASH_GIVEN')
     or (v_answer = 'DECLINE' and r.state = 'RETURNED' and r.return_reason = 'DECLINED') then
    return app.redemption_json(r);
  end if;
  if r.state = 'RETURNED' and r.return_reason = 'EXPIRED' then
    perform app.fail('INVALID_STATE', 'This request expired before it was answered.',
                     '{"state":"RETURNED","reason":"EXPIRED"}');
  end if;
  if r.state = 'RETURNED' and r.return_reason = 'CANCELLED' then
    perform app.fail('INVALID_STATE',
      (select app.display_name(x) from app.profiles x where x.uid = r.redeemer_uid) || ' cancelled this request.',
      '{"state":"RETURNED","reason":"CANCELLED"}');
  end if;
  return app.redemption_json(app.transition_redemption(r, v_answer, app.clock()));
end $$;

-- IN PROGRESS = open (HELD, CASH_GIVEN); TODAY / EARLIER by creation day in India, each newest
-- first. EARLIER is capped at the latest 50.
create or replace function app.op_list_incoming_redemptions(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'inProgress', (select coalesce(jsonb_agg(app.redemption_json(r) order by r.created_at desc, r.id desc), '[]')
                   from app.redemptions r
                   where r.receiver_uid = p_user.uid and r.state in ('HELD', 'CASH_GIVEN')),
    'today', (select coalesce(jsonb_agg(app.redemption_json(r) order by r.created_at desc, r.id desc), '[]')
              from app.redemptions r
              where r.receiver_uid = p_user.uid and r.state not in ('HELD', 'CASH_GIVEN')
                and app.ist_date(r.created_at) = app.ist_date(app.clock())),
    'earlier', (select coalesce(jsonb_agg(e.j order by e.c desc, e.i desc), '[]')
                from (select app.redemption_json(r) as j, r.created_at as c, r.id as i
                      from app.redemptions r
                      where r.receiver_uid = p_user.uid and r.state not in ('HELD', 'CASH_GIVEN')
                        and app.ist_date(r.created_at) <> app.ist_date(app.clock())
                      order by r.created_at desc, r.id desc
                      limit 50) e))
$$;

-- As before; CASH_GIVEN counts toward today's and the week's totals, and `inProgress` is the newest
-- request waiting for his answer (HELD), else the newest waiting for the redeemer (CASH_GIVEN).
create or replace function app.op_get_my_qr(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  with counted as (
    select points, created_at from app.redemptions
    where receiver_uid = p_user.uid and state in ('HELD', 'CASH_GIVEN', 'COMPLETED', 'RESOLVED_RECEIVER')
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
                   where r.receiver_uid = p_user.uid and r.state in ('HELD', 'CASH_GIVEN')
                   order by r.state = 'HELD' desc, r.created_at desc, r.id desc limit 1)))
$$;

-- ================================================================ limits

-- Never gated by a flag: both finish something already started (ADR-0012 §4).
insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('answer_redemption',        'user', '{DEALER,DISTRIBUTOR}',  20, 300, null, null, false),
  ('report_cash_not_received', 'user', '{ELECTRICIAN,DEALER}', 10, 60,  null, null, false);
