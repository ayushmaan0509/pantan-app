-- Push notifications for every cash event (ADR-0018), extending ADR-0016's outbox and triggers.
--
--   app.redemptions ─┐
--                    ├─trigger──▶ app.push_outbox ──trigger──▶ pg_net ──▶ Edge Function `push` ──▶ FCM
--   app.claims ──────┘
--
-- - ADR-0016's three events are unchanged (same text, same screens). Added, read off the same state
--   changes of app.redemptions (so the handshake logic in 20261217000018_cash_handshake.sql stays
--   the one place that moves a redemption):
--     HELD → RETURNED (CANCELLED)          REDEMPTION_CANCELLED       → receiver
--     HELD → RETURNED (EXPIRED)            REDEMPTION_EXPIRED         → both
--     CASH_GIVEN → COMPLETED (REDEEMER)    REDEMPTION_COMPLETED       → both
--     CASH_GIVEN → COMPLETED (AUTO)        REDEMPTION_AUTO_COMPLETED  → both
--     CASH_GIVEN → DISPUTED                REDEMPTION_DISPUTED        → both
--     DISPUTED → RESOLVED_*                DISPUTE_RESOLVED           → both
--   and, on app.claims:
--     → PAID                               CLAIM_PAID                 → the distributor
--     → REJECTED                           CLAIM_REJECTED             → the distributor
-- - The timers (process_due_timers: expiry, auto-complete) and the admin's operations
--   (admin_resolve_dispute, admin_pay_claim, admin_reject_claim) change those same rows, so they
--   push too, whoever's request ran them.
-- - Pre-ADR-0014 paths (CANCELLED_RETURNING → RETURNED / DISPUTED) don't push: no new redemption
--   can take them.
-- - As ADR-0016: one row per person per event, none for a paused or closed recipient or one with no
--   device, and a failure only loses the push (a warning), never the operation.
--
-- Shapes are in supabase/CONTRACT-0018.md.

-- ================================================================ the outbox

-- A row is now for a redemption or for a claim, never both.
alter table app.push_outbox drop constraint push_outbox_event_check;
alter table app.push_outbox add constraint push_outbox_event_check check (event in (
  'REDEMPTION_REQUEST', 'CASH_GIVEN', 'REDEMPTION_DECLINED',
  'REDEMPTION_CANCELLED', 'REDEMPTION_EXPIRED', 'REDEMPTION_COMPLETED', 'REDEMPTION_AUTO_COMPLETED',
  'REDEMPTION_DISPUTED', 'DISPUTE_RESOLVED', 'CLAIM_PAID', 'CLAIM_REJECTED'));
alter table app.push_outbox
  alter column redemption_id drop not null,
  add column claim_id text,
  add constraint push_outbox_one_ref check (num_nonnulls(redemption_id, claim_id) = 1),
  add constraint push_outbox_claim_id_event_uid_key unique (claim_id, event, uid);

-- One push to one person, if he can get one: not paused or closed, and with at least one device
-- (older APKs never register, so they cost nothing). A second row for the same event and person
-- is dropped.
create function app.push_insert(p_to app.profiles, p_event text, p_redemption_id text, p_claim_id text,
                                p_title text, p_body text, p_data jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if p_to.uid is null or p_to.status in ('BLOCKED', 'TERMINATED')
     or not exists (select 1 from app.push_tokens t where t.uid = p_to.uid) then
    return;
  end if;
  insert into app.push_outbox (uid, event, redemption_id, claim_id, title, body, data, created_at)
  values (p_to.uid, p_event, p_redemption_id, p_claim_id, p_title, p_body, p_data, app.clock())
  on conflict do nothing;
end $$;

-- The pushes for one redemption event: the receiver's and/or the redeemer's (ADR-0018 "Events").
-- ⟨name⟩ is the redeemer, ⟨shop⟩ the receiver (app.display_name: the shop or business name for
-- dealers and distributors); amounts as the in-app notifications (₹1,200, 1,200 points).
-- Each push opens that redemption's screen for that side, the screen the app itself would show it
-- in for its state (apps/mobile redeemerRoute / receiver screenFor), so the app never bounces:
--   redeemer  waiting: RedeemWaiting | DealerSettleWaiting      done: RedeemDone | DealerSettleDone
--             returned: RedeemCancelled | DealerSettleCancelled  disputed/resolved: RedeemDisputed
--   receiver  open, completed or returned: DealerRequestDetail | DistRequestDetail
--             disputed/resolved: DealerReported | DistReported
-- Declined still opens Home (ADR-0016, unchanged).
create or replace function app.push_enqueue(r app.redemptions, p_event text) returns void
language plpgsql set search_path = '' as $$
declare
  v_redeemer app.profiles := app.profile_by_uid(r.redeemer_uid);
  v_receiver app.profiles := app.profile_by_uid(r.receiver_uid);
  e2d boolean := r.kind = 'E2D';
  pts text := app.group_in(r.points);
  cash text := app.inr(r.points);
  v_name text := app.display_name(v_redeemer);
  v_shop text := app.display_name(v_receiver);
  out_waiting text := case when e2d then 'RedeemWaiting' else 'DealerSettleWaiting' end;
  out_done text := case when e2d then 'RedeemDone' else 'DealerSettleDone' end;
  out_cancelled text := case when e2d then 'RedeemCancelled' else 'DealerSettleCancelled' end;
  out_disputed text := 'RedeemDisputed';
  in_detail text := case when e2d then 'DealerRequestDetail' else 'DistRequestDetail' end;
  in_reported text := case when e2d then 'DealerReported' else 'DistReported' end;
  -- The receiver's push and the redeemer's; a null title means none for that side.
  rx_title text;
  rx_body text;
  rx_screen text;
  rd_title text;
  rd_body text;
  rd_screen text;
begin
  case p_event
    -- ADR-0016, unchanged.
    when 'REDEMPTION_REQUEST' then
      rx_title := 'Cash Request';
      rx_body := v_name || ' wants to redeem ' || pts || ' points (' || cash || '). Open to give cash or decline.';
      rx_screen := in_detail;
    when 'CASH_GIVEN' then
      rd_title := 'Cash Given';
      rd_body := v_shop || ' is giving you ' || cash || '. Slide to confirm once you have the cash.';
      rd_screen := out_waiting;
    when 'REDEMPTION_DECLINED' then
      rd_title := 'Request Declined';
      rd_body := v_shop || ' declined your request. Your ' || pts || ' points are back.';
      rd_screen := 'Home';
    -- ADR-0018.
    when 'REDEMPTION_CANCELLED' then
      rx_title := 'Request Cancelled';
      rx_body := v_name || ' cancelled the ' || cash || ' cash request.';
      rx_screen := in_detail;
    when 'REDEMPTION_EXPIRED' then
      rd_title := 'Request Expired';
      rd_body := v_shop || ' didn''t answer in time. Your ' || pts || ' points are back.';
      rd_screen := out_cancelled;
      rx_title := 'Request Expired';
      rx_body := 'The ' || cash || ' request from ' || v_name || ' expired.';
      rx_screen := in_detail;
    when 'REDEMPTION_COMPLETED' then
      rx_title := 'Cash Confirmed';
      rx_body := v_name || ' confirmed receiving ' || cash || '. ' || pts || ' points added to your account.';
      rx_screen := in_detail;
      rd_title := 'Redemption Complete';
      rd_body := cash || ' received from ' || v_shop || '. ' || pts || ' points redeemed.';
      rd_screen := out_done;
    when 'REDEMPTION_AUTO_COMPLETED' then
      rx_title := 'Redemption Complete';
      rx_body := cash || ' to ' || v_name || ' completed automatically. ' || pts || ' points added.';
      rx_screen := in_detail;
      rd_title := 'Redemption Complete';
      rd_body := 'Your ' || cash || ' redemption with ' || v_shop || ' completed automatically.';
      rd_screen := out_done;
    when 'REDEMPTION_DISPUTED' then
      rx_title := 'Cash Disputed';
      rx_body := v_name || ' says the ' || cash || ' cash wasn''t received. Pantan will review it.';
      rx_screen := in_reported;
      rd_title := 'Dispute Raised';
      rd_body := 'Your report on ' || cash || ' with ' || v_shop || ' is with Pantan. Your points are held until it''s resolved.';
      rd_screen := out_disputed;
    when 'DISPUTE_RESOLVED' then
      rx_title := 'Dispute Resolved';
      rd_title := 'Dispute Resolved';
      if r.state = 'RESOLVED_RECEIVER' then
        rx_body := 'Resolved: ' || pts || ' points went to you.';
        rd_body := 'Resolved: ' || pts || ' points went to ' || v_shop || '.';
      else
        rx_body := 'Resolved: the ' || pts || ' points went back to ' || v_name || '.';
        rd_body := 'Resolved: the ' || pts || ' points went back to you.';
      end if;
      rx_screen := in_reported;
      rd_screen := out_disputed;
    else
      return;
  end case;
  if rx_title is not null then
    perform app.push_insert(v_receiver, p_event, r.id, null, rx_title, rx_body,
                            jsonb_build_object('kind', p_event, 'redemptionId', r.id, 'screen', rx_screen));
  end if;
  if rd_title is not null then
    perform app.push_insert(v_redeemer, p_event, r.id, null, rd_title, rd_body,
                            jsonb_build_object('kind', p_event, 'redemptionId', r.id, 'screen', rd_screen));
  end if;
end $$;

-- ================================================================ the triggers

-- The state changes that push (the triggers pantan_push_on_insert and pantan_push_on_state from
-- 20261221000025_push.sql call this). A failure here only loses the push.
create or replace function app.push_on_redemption() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_event text;
begin
  if tg_op = 'INSERT' then
    if new.state = 'HELD' then
      v_event := 'REDEMPTION_REQUEST';
    end if;
  elsif old.state = 'HELD' and new.state = 'CASH_GIVEN' then
    v_event := 'CASH_GIVEN';
  elsif old.state = 'HELD' and new.state = 'RETURNED' then
    v_event := case new.return_reason
      when 'DECLINED' then 'REDEMPTION_DECLINED'
      when 'CANCELLED' then 'REDEMPTION_CANCELLED'
      when 'EXPIRED' then 'REDEMPTION_EXPIRED' end;
  elsif old.state = 'CASH_GIVEN' and new.state = 'COMPLETED' then
    v_event := case when new.completed_by = 'AUTO' then 'REDEMPTION_AUTO_COMPLETED' else 'REDEMPTION_COMPLETED' end;
  elsif old.state = 'CASH_GIVEN' and new.state = 'DISPUTED' then
    v_event := 'REDEMPTION_DISPUTED';
  elsif old.state = 'DISPUTED' and new.state in ('RESOLVED_RECEIVER', 'RESOLVED_REDEEMER') then
    v_event := 'DISPUTE_RESOLVED';
  end if;
  if v_event is not null then
    begin
      perform app.push_enqueue(new, v_event);
    exception when others then
      raise warning 'pantan push: enqueue % for % failed: %', v_event, new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;

-- A distributor's claim paid or rejected by Pantan (ADR-0018 #10, #11). Opens the claim
-- (DistClaimDone). A failure here only loses the push.
create function app.push_on_claim() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_event text := case new.status when 'PAID' then 'CLAIM_PAID' when 'REJECTED' then 'CLAIM_REJECTED' end;
  v_reason text;
  v_title text;
  v_body text;
begin
  if v_event is null then
    return null;
  end if;
  begin
    if v_event = 'CLAIM_PAID' then
      v_title := 'Claim Paid';
      v_body := 'Pantan paid claim ' || new.id || ': ' || app.inr(new.points) || '.';
    else
      -- The admin's reason, without its own full stop (the sentence adds one).
      v_reason := rtrim(trim(coalesce(new.reject_reason, '')), '.');
      v_title := 'Claim Rejected';
      v_body := 'Claim ' || new.id || ' was rejected' ||
                case when v_reason <> '' then ': ' || v_reason else '' end ||
                '. Your ' || app.group_in(new.points) || ' points are back.';
    end if;
    perform app.push_insert(app.profile_by_uid(new.distributor_uid), v_event, null, new.id, v_title, v_body,
                            jsonb_build_object('kind', v_event, 'claimId', new.id, 'screen', 'DistClaimDone'));
  exception when others then
    raise warning 'pantan push: enqueue % for % failed: %', v_event, new.id, sqlerrm;
  end;
  return null;
end $$;

create trigger pantan_push_on_claim
  after update of status on app.claims
  for each row when (old.status is distinct from new.status and new.status in ('PAID', 'REJECTED'))
  execute function app.push_on_claim();

-- ================================================================ lock everything down

-- As in 20261221000025_push.sql: no API role can touch a table or call anything but public.api,
-- except the two checks Storage's policies call. The two svc_push_* functions are for the Edge
-- Function (service role) only.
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
