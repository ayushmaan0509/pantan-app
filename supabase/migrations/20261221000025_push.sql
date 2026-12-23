-- Push notifications for redemption requests (ADR-0016), through Firebase Cloud Messaging.
--
--   app.redemptions ──trigger──▶ app.push_outbox ──trigger──▶ pg_net ──▶ Edge Function `push` ──▶ FCM
--
-- - Three events push, each to one person (ADR-0016 "Which events send a push"):
--     a request is created (HELD)          → the receiver
--     the receiver taps Give cash          → the redeemer   (HELD → CASH_GIVEN)
--     the receiver taps Decline            → the redeemer   (HELD → RETURNED, DECLINED)
--   They are read off the redemption's own state changes, so the handshake logic
--   (20261217000018_cash_handshake.sql) stays the one place that moves a redemption.
-- - The outbox row is written in the same transaction as the change. Its after-insert trigger asks
--   pg_net to call the Edge Function; pg_net sends only after the transaction commits.
-- - The function's URL and the shared secret come from Supabase Vault (push_function_url,
--   push_hook_secret), never from the repo. Without Vault, pg_net or the secrets (the PGlite tests,
--   or before deploy) nothing is sent and nothing fails.
-- - Push is best effort: nothing here can fail or roll back the operation that caused it.
-- - Paused or closed users get no pushes; closing an account deletes its tokens.
--
-- Shapes, errors and deploy steps are in supabase/CONTRACT-0016.md.

-- pg_net, where the platform has it (Supabase does; PGlite doesn't).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    begin
      create extension if not exists pg_net;
    exception when others then
      raise warning 'pantan push: could not enable pg_net (%): pushes stay off until it is enabled', sqlerrm;
    end;
  end if;
end $$;

-- ================================================================ tables

-- FCM device tokens (ADR-0016 "Tokens"). A token belongs to one user at a time; a user keeps at
-- most 5, the least recently seen dropped first.
create table app.push_tokens (
  token        text primary key check (length(token) between 20 and 1024 and token !~ '\s'),
  uid          uuid not null references app.profiles (uid) on delete cascade,
  created_at   timestamptz not null,
  last_seen_at timestamptz not null
);

create index push_tokens_by_user on app.push_tokens (uid, last_seen_at desc);

-- One row per push to send: at most one per redemption event and person. The text is fixed when
-- the event happens, so the Edge Function only delivers it. Kept 7 days (job_daily).
create table app.push_outbox (
  id            bigint generated always as identity primary key,
  uid           uuid not null references app.profiles (uid) on delete cascade,
  event         text not null check (event in ('REDEMPTION_REQUEST', 'CASH_GIVEN', 'REDEMPTION_DECLINED')),
  redemption_id text not null,
  title         text not null,
  body          text not null,
  -- What the app needs to open the right screen on tap: { kind, redemptionId, screen }.
  data          jsonb not null,
  created_at    timestamptz not null,
  -- Set when the Edge Function picks the row up, so a row is never sent twice.
  claimed_at    timestamptz,
  -- At least one of his devices accepted it.
  sent_at       timestamptz,
  -- What went wrong, if anything (one line, for support).
  error         text check (length(error) <= 500),
  unique (redemption_id, event, uid)
);

create index push_outbox_created on app.push_outbox (created_at);

-- ================================================================ ops

-- register_push_token { token } → null. Registering a token he already has refreshes it; a token
-- another user registered moves to him (one phone, a new sign-in).
create function app.op_register_push_token(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_token text := app.arg_text(p_args, 'token', 1024);
  v_now timestamptz := app.clock();
begin
  if length(v_token) < 20 or v_token ~ '\s' then
    perform app.fail('VALIDATION', 'Invalid device token.', '{"field":"token"}');
  end if;
  insert into app.push_tokens as t (token, uid, created_at, last_seen_at)
  values (v_token, p_user.uid, v_now, v_now)
  on conflict (token) do update
    set uid = excluded.uid,
        last_seen_at = excluded.last_seen_at,
        created_at = case when t.uid = excluded.uid then t.created_at else excluded.created_at end;
  -- At most 5 per user: drop the least recently seen.
  delete from app.push_tokens t
  where t.uid = p_user.uid
    and t.token not in (select k.token from app.push_tokens k where k.uid = p_user.uid
                        order by k.last_seen_at desc, k.created_at desc, k.token limit 5);
  return 'null'::jsonb;
end $$;

-- unregister_push_token { token } → null (logout). Only his own token; an unknown one is ignored.
create function app.op_unregister_push_token(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_token text := app.arg_text(p_args, 'token', 1024);
begin
  delete from app.push_tokens where token = v_token and uid = p_user.uid;
  return 'null'::jsonb;
end $$;

-- ================================================================ the outbox

-- One push for a redemption event, if its recipient can get one: not paused or closed, and with
-- at least one device (older APKs never register, so they cost nothing).
create function app.push_enqueue(r app.redemptions, p_event text) returns void
language plpgsql set search_path = '' as $$
declare
  v_redeemer app.profiles := app.profile_by_uid(r.redeemer_uid);
  v_receiver app.profiles := app.profile_by_uid(r.receiver_uid);
  e2d boolean := r.kind = 'E2D';
  pts text := app.group_in(r.points);
  cash text := app.inr(r.points);
  v_to app.profiles;
  v_title text;
  v_body text;
  v_screen text;
begin
  v_to := case when p_event = 'REDEMPTION_REQUEST' then v_receiver else v_redeemer end;
  if v_to.uid is null or v_to.status in ('BLOCKED', 'TERMINATED')
     or not exists (select 1 from app.push_tokens t where t.uid = v_to.uid) then
    return;
  end if;
  -- Titles as the in-app alerts (ADR-0014 §5); bodies as ADR-0016. Screens: the receiver's
  -- request (as the in-app alert), the redeemer's waiting/lock screen, and Home.
  case p_event
    when 'REDEMPTION_REQUEST' then
      v_title := 'Cash Request';
      v_body := app.display_name(v_redeemer) || ' wants to redeem ' || pts || ' points (' || cash ||
                '). Open to give cash or decline.';
      v_screen := case when e2d then 'DealerRequestDetail' else 'DistRequestDetail' end;
    when 'CASH_GIVEN' then
      v_title := 'Cash Given';
      v_body := app.display_name(v_receiver) || ' is giving you ' || cash ||
                '. Slide to confirm once you have the cash.';
      v_screen := case when e2d then 'RedeemWaiting' else 'DealerSettleWaiting' end;
    when 'REDEMPTION_DECLINED' then
      v_title := 'Request Declined';
      v_body := app.display_name(v_receiver) || ' declined your request. Your ' || pts || ' points are back.';
      v_screen := 'Home';
  end case;
  insert into app.push_outbox (uid, event, redemption_id, title, body, data, created_at)
  values (v_to.uid, p_event, r.id, v_title, v_body,
          jsonb_build_object('kind', p_event, 'redemptionId', r.id, 'screen', v_screen), app.clock())
  on conflict (redemption_id, event, uid) do nothing;
end $$;

-- The three state changes that push. A failure here only loses the push.
create function app.push_on_redemption() returns trigger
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
  elsif old.state = 'HELD' and new.state = 'RETURNED' and new.return_reason = 'DECLINED' then
    v_event := 'REDEMPTION_DECLINED';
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

create trigger pantan_push_on_insert
  after insert on app.redemptions
  for each row execute function app.push_on_redemption();

create trigger pantan_push_on_state
  after update of state on app.redemptions
  for each row when (old.state is distinct from new.state)
  execute function app.push_on_redemption();

-- Calls the Edge Function through pg_net with the new row's id. The URL and the shared secret are
-- read from Vault here, so neither is in the repo. Missing Vault, pg_net or secrets: does nothing.
-- Never raises.
create function app.push_dispatch() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return null;
  end if;
  begin
    execute 'select max(decrypted_secret) filter (where name = $1),
                    max(decrypted_secret) filter (where name = $2)
             from vault.decrypted_secrets where name in ($1, $2)'
      into v_url, v_secret using 'push_function_url', 'push_hook_secret';
    if v_url is null or v_secret is null then
      return null;
    end if;
    execute 'select net.http_post(url => $1, body => $2, headers => $3, timeout_milliseconds => $4)'
      using v_url,
            jsonb_build_object('ids', jsonb_build_array(new.id)),
            jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
            5000;
  exception when others then
    raise warning 'pantan push: dispatch of % failed: %', new.id, sqlerrm;
  end;
  return null;
end $$;

create trigger pantan_push_dispatch
  after insert on app.push_outbox
  for each row execute function app.push_dispatch();

-- Closing an account deletes its devices (ADR-0016). Pausing keeps them: the outbox skips him.
create function app.push_forget_terminated() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from app.push_tokens where uid = new.uid;
  return null;
end $$;

create trigger pantan_push_forget_terminated
  after update of status on app.profiles
  for each row when (new.status = 'TERMINATED' and old.status is distinct from new.status)
  execute function app.push_forget_terminated();

-- ================================================================ for the Edge Function only

-- Picks up outbox rows by id (at most 20, not already picked up, under an hour old: a late
-- "answer within 15 minutes" push is useless) and returns what to send:
--   [{ id, title, body, data, tokens: string[] }]
-- A row whose recipient was paused or closed since is closed with an error instead.
create function public.svc_push_claim(p_ids bigint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := app.clock();
  v_ids bigint[];
  v_out jsonb;
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    return '[]'::jsonb;
  end if;
  with claimed as (
    update app.push_outbox o set claimed_at = v_now
    where o.id = any (p_ids[1:20]) and o.claimed_at is null
      and o.created_at > v_now - interval '1 hour'
    returning o.id
  )
  select array_agg(id) into v_ids from claimed;
  if v_ids is null then
    return '[]'::jsonb;
  end if;
  update app.push_outbox o set error = 'RECIPIENT_NOT_ACTIVE'
  from app.profiles p
  where o.id = any (v_ids) and p.uid = o.uid and p.status in ('BLOCKED', 'TERMINATED');
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'title', c.title, 'body', c.body, 'data', c.data,
           'tokens', coalesce((select jsonb_agg(t.token order by t.last_seen_at desc)
                               from app.push_tokens t where t.uid = c.uid), '[]'::jsonb))
           order by c.id), '[]'::jsonb)
  into v_out
  from app.push_outbox c
  where c.id = any (v_ids) and c.error is null;
  return v_out;
end $$;

-- Records how a row went: p_sent devices accepted it (sent_at when > 0), p_error a one-line
-- summary of failures, p_dead tokens FCM called invalid (UNREGISTERED / 404), which are deleted.
create function public.svc_push_result(p_id bigint, p_sent integer, p_error text, p_dead text[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
begin
  update app.push_outbox
  set sent_at = case when coalesce(p_sent, 0) > 0 then app.clock() end,
      error = left(nullif(trim(coalesce(p_error, '')), ''), 500)
  where id = p_id
  returning uid into v_uid;
  if v_uid is not null and p_dead is not null then
    delete from app.push_tokens where uid = v_uid and token = any (p_dead);
  end if;
end $$;

-- ================================================================ housekeeping

-- Daily: as in 20261129000011_admin.sql, plus a week of the push outbox (ADR-0016).
create or replace function app.job_daily() returns void
language plpgsql set search_path = '' as $$
begin
  delete from app.rate_limits where window_start < app.clock() - interval '2 days';
  -- Only the latest N notifications per user are kept.
  delete from app.notifications n
  using (select id, row_number() over (partition by uid order by created_at desc) as rn
         from app.notifications) ranked
  where n.id = ranked.id and ranked.rn > app.setting_int('notifications_kept');
  -- Sign-ups that verified an email but never finished registering.
  delete from auth.users u
  where u.created_at < app.clock() - interval '1 day'
    and not exists (select 1 from app.profiles p where p.uid = u.id)
    and coalesce(u.raw_app_meta_data ->> 'role', '') <> 'admin';
  -- A year of admin actions (ADR-0011 §5).
  delete from app.admin_audit where at < app.clock() - interval '1 year';
  -- A week of pushes (ADR-0016).
  delete from app.push_outbox where created_at < app.clock() - interval '7 days';
end $$;

-- ================================================================ limits

-- Any signed-in user, guests included, so a token registered while waiting for approval is
-- already there when the account becomes active.
insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('register_push_token',   'guest', null, 10, 30, null, null, false),
  ('unregister_push_token', 'guest', null, 10, 30, null, null, false);

-- ================================================================ lock everything down

-- As in 20261218000024_milestones.sql: no API role can touch a table or call anything but
-- public.api, except the two checks Storage's policies call. The two svc_push_* functions are
-- for the Edge Function (service role) only.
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
