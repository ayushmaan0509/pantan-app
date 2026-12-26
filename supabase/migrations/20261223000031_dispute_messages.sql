-- ADR-0023: messages inside a cash dispute. Each disputed redemption (E2D or D2S) gets one thread
-- that its redeemer, its receiver and the admin read and write.
--
--   - app.dispute_messages: one row per message. Authors REDEEMER, RECEIVER (the two people) and
--     ADMIN (Pantan). Text only, trimmed, 1–500 characters (the decision may be longer: see below).
--   - The two people write only while the redemption is DISPUTED, at most 100 messages each per
--     thread; after the decision (RESOLVED_*) the thread is read only for them. The admin can always
--     write on a disputed or resolved redemption.
--   - admin_resolve_dispute now also writes a DECISION message from Pantan: who got the points, then
--     the admin's note. It sends nothing extra (resolving already notifies and pushes both people).
--   - Notifications: an admin message → an in-app alert and a push (ADR-0016's outbox, new event
--     DISPUTE_MESSAGE) to both people; a person's message → an in-app alert to the other one.
--     Each opens that person's dispute screen.
--   - The panel's DisputeRow gains messageCount, lastMessageAt and lastMessageBy.
--
-- public.api is unchanged. Shapes, errors and limits are in supabase/CONTRACT-0023.md.

-- ================================================================ table

create table app.dispute_messages (
  id            bigint generated always as identity primary key,
  redemption_id text not null references app.redemptions (id) on delete cascade,
  author        text not null check (author in ('REDEEMER', 'RECEIVER', 'ADMIN')),
  -- MESSAGE: written by someone. DECISION: written by admin_resolve_dispute.
  kind          text not null default 'MESSAGE' check (kind in ('MESSAGE', 'DECISION')),
  -- The redeemer or receiver who wrote it; null for ADMIN.
  author_uid    uuid references app.profiles (uid),
  -- ADMIN only: the admin's auth user and email, shown in the panel, never in the app.
  admin_uid     uuid,
  admin_email   text check (length(admin_email) <= 254),
  -- Messages are 1–500 characters; a decision is a line about the points plus the note (300).
  body          text not null check (length(body) between 1 and 1000),
  created_at    timestamptz not null,
  check ((author = 'ADMIN') = (author_uid is null)),
  check (kind = 'MESSAGE' or author = 'ADMIN')
);

create index dispute_messages_by_redemption on app.dispute_messages (redemption_id, created_at, id);

-- ================================================================ shared pieces

-- The message text from the args: a string, \r dropped, three or more line breaks in a row (blank
-- lines with spaces included) become two, trimmed, 1–500 characters.
create function app.dispute_body(p_args jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text;
begin
  if jsonb_typeof(p_args -> 'body') is distinct from 'string' then
    perform app.fail('VALIDATION', 'Write a message.', '{"field":"body"}');
  end if;
  v := replace(p_args ->> 'body', E'\r', '');
  v := regexp_replace(v, '\n([ \t]*\n){2,}', E'\n\n', 'g');
  v := btrim(v, E' \t\n');
  if v = '' then
    perform app.fail('VALIDATION', 'Write a message.', '{"field":"body"}');
  end if;
  if length(v) > 500 then
    perform app.fail('VALIDATION', 'Use at most 500 characters.', '{"field":"body","max":500}');
  end if;
  return v;
end $$;

-- One line for an alert: spaces and line breaks collapsed, at most 120 characters.
create function app.dispute_snippet(p text) returns text
language sql immutable set search_path = '' as $$
  select case when length(s) > 120 then rtrim(left(s, 119)) || '…' else s end
  from (select btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')) as s) t
$$;

-- The screen a person sees the dispute on (apps/mobile redeemerRoute / receiver screenFor), the
-- same screens ADR-0018's dispute pushes open.
create function app.dispute_screen(r app.redemptions, p_redeemer boolean) returns text
language sql immutable set search_path = '' as $$
  select case when p_redeemer then 'RedeemDisputed'
              when r.kind = 'E2D' then 'DealerReported'
              else 'DistReported' end
$$;

-- The app's DisputeMessage, as `p_viewer` sees it: Pantan for the admin, the person's name
-- (app.display_name: the shop for dealers) otherwise, and whether he wrote it.
create function app.dispute_message_json(m app.dispute_messages, p_viewer uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', m.id::text, 'author', m.author,
    'mine', m.author_uid is not null and m.author_uid = p_viewer,
    'name', case when m.author = 'ADMIN' then 'Pantan'
                 else (select app.display_name(p) from app.profiles p where p.uid = m.author_uid) end,
    'body', m.body, 'createdAt', app.iso(m.created_at),
    'decision', case when m.kind = 'DECISION' then true end))
$$;

-- The app's DisputeThread: the newest 300 messages, oldest first. Only a DISPUTED redemption takes
-- new messages from its two people.
create function app.dispute_thread_json(r app.redemptions, p_viewer uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'redemptionId', r.id, 'state', r.state, 'canPost', r.state = 'DISPUTED',
    'messages', coalesce((select jsonb_agg(app.dispute_message_json(x.m, p_viewer) order by x.c, x.i)
                          from (select m, m.created_at as c, m.id as i from app.dispute_messages m
                                where m.redemption_id = r.id
                                order by m.created_at desc, m.id desc
                                limit 300) x), '[]'::jsonb))
$$;

-- The panel's DisputeMessage: the person (admin_party) or the admin's email.
create function app.admin_dispute_message_json(m app.dispute_messages) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id::text, 'author', m.author, 'kind', m.kind, 'body', m.body, 'createdAt', app.iso(m.created_at),
    'by', (select app.admin_party(p) from app.profiles p where p.uid = m.author_uid),
    'adminEmail', m.admin_email)
$$;

-- As in 20261217000018_cash_handshake.sql, plus the thread's size and its last message, so the
-- Disputes list shows them and "New reply" when a person wrote last.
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
    'receiver', (select app.admin_party(p) from app.profiles p where p.uid = r.receiver_uid),
    'messageCount', (select count(*) from app.dispute_messages m where m.redemption_id = r.id),
    'lastMessageAt', (select app.iso(m.created_at) from app.dispute_messages m where m.redemption_id = r.id
                      order by m.created_at desc, m.id desc limit 1),
    'lastMessageBy', (select m.author from app.dispute_messages m where m.redemption_id = r.id
                      order by m.created_at desc, m.id desc limit 1)))
$$;

-- The panel's thread: { dispute: DisputeRow, messages: DisputeMessage[] }, oldest first.
create function app.admin_dispute_thread_json(r app.redemptions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'dispute', app.admin_dispute_row(r),
    'messages', coalesce((select jsonb_agg(app.admin_dispute_message_json(m) order by m.created_at, m.id)
                          from app.dispute_messages m where m.redemption_id = r.id), '[]'::jsonb))
$$;

-- ================================================================ ops: the two people

-- { id } → DisputeThread. Only the redeemer or the receiver of that redemption: anyone else gets
-- NOT_FOUND, as get_redemption does. Any state: an undisputed redemption has an empty thread.
create function app.op_list_dispute_messages(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  r app.redemptions;
begin
  select * into r from app.redemptions
  where id = upper(trim(coalesce(p_args ->> 'id', ''))) and p_user.uid in (redeemer_uid, receiver_uid);
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Redemption not found.');
  end if;
  return app.dispute_thread_json(r, p_user.uid);
end $$;

-- { id, body } → DisputeThread. While DISPUTED only; at most 100 messages per person per thread.
-- The other person gets an in-app alert opening his dispute screen.
create function app.op_post_dispute_message(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions := app.my_redemption(p_user, p_args ->> 'id');
  v_body text;
  v_redeemer boolean := p_user.uid = r.redeemer_uid;
  v_other uuid;
  v_now timestamptz := app.clock();
begin
  if r.state in ('RESOLVED_RECEIVER', 'RESOLVED_REDEEMER') then
    perform app.fail('INVALID_STATE', 'This dispute is closed. Pantan has decided.',
                     jsonb_build_object('state', r.state, 'reason', 'RESOLVED'));
  end if;
  if r.state <> 'DISPUTED' then
    perform app.fail('INVALID_STATE', 'There''s no dispute on this redemption.', jsonb_build_object('state', r.state));
  end if;
  v_body := app.dispute_body(p_args);
  if (select count(*) from app.dispute_messages m where m.redemption_id = r.id and m.author_uid = p_user.uid) >= 100 then
    perform app.fail('LIMIT_REACHED', 'You''ve sent 100 messages on this dispute. Please call Pantan support.',
                     '{"reason":"DISPUTE_MESSAGES","limit":100}');
  end if;
  insert into app.dispute_messages (redemption_id, author, author_uid, body, created_at)
  values (r.id, case when v_redeemer then 'REDEEMER' else 'RECEIVER' end, p_user.uid, v_body, v_now);
  v_other := case when v_redeemer then r.receiver_uid else r.redeemer_uid end;
  perform app.notify(v_other, 'DISPUTE_MESSAGE', 'New Message',
                     app.display_name(p_user) || ' on ' || r.id || ': ' || app.dispute_snippet(v_body),
                     v_now, 'ink', 'chat', app.link(app.dispute_screen(r, not v_redeemer), jsonb_build_object('id', r.id)));
  return app.dispute_thread_json(r, p_user.uid);
end $$;

-- ================================================================ ops: the admin

-- { id } → { dispute, messages }. Any redemption.
create function app.op_admin_list_dispute_messages(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  r app.redemptions;
begin
  select * into r from app.redemptions where id = upper(trim(coalesce(p_args ->> 'id', '')));
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Redemption not found.');
  end if;
  return app.admin_dispute_thread_json(r);
end $$;

-- { id, body } → { dispute, messages }. On a disputed or resolved redemption. Both people get an
-- in-app alert, and a push (pantan_push_on_dispute_message), each opening his dispute screen.
create function app.op_admin_post_dispute_message(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions;
  v_body text;
  v_text text;
  v_now timestamptz := app.clock();
begin
  select * into r from app.redemptions where id = upper(trim(coalesce(p_args ->> 'id', ''))) for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Redemption not found.');
  end if;
  if r.state not in ('DISPUTED', 'RESOLVED_RECEIVER', 'RESOLVED_REDEEMER') then
    perform app.fail('INVALID_STATE', 'There''s no dispute on this redemption.', jsonb_build_object('state', r.state));
  end if;
  v_body := app.dispute_body(p_args);
  insert into app.dispute_messages (redemption_id, author, admin_uid, admin_email, body, created_at)
  values (r.id, 'ADMIN', auth.uid(), left(coalesce(auth.jwt() ->> 'email', 'admin'), 254), v_body, v_now);
  v_text := 'About ' || r.id || ': ' || app.dispute_snippet(v_body);
  perform app.notify(r.redeemer_uid, 'DISPUTE_MESSAGE', 'Message from Pantan', v_text, v_now, 'blue', 'chat',
                     app.link(app.dispute_screen(r, true), jsonb_build_object('id', r.id)));
  perform app.notify(r.receiver_uid, 'DISPUTE_MESSAGE', 'Message from Pantan', v_text, v_now, 'blue', 'chat',
                     app.link(app.dispute_screen(r, false), jsonb_build_object('id', r.id)));
  return app.admin_dispute_thread_json(r);
end $$;

-- As in 20261129000011_admin.sql (same arguments, checks and result), plus the decision message:
-- "Decision: the 400 points went to ABC Electricals." and, on the next line, the admin's note if
-- he wrote one. Both people read it in the thread (ADR-0023 §3).
create or replace function app.op_admin_resolve_dispute(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  r app.redemptions;
  v_to text := p_args ->> 'to';
  v_note text;
  v_body text;
begin
  if v_to is null or v_to not in ('RECEIVER', 'REDEEMER') then
    perform app.fail('VALIDATION', 'Resolve to RECEIVER or REDEEMER.', '{"field":"to"}');
  end if;
  v_note := app.arg_text(p_args, 'note', 300, false);
  select * into r from app.redemptions where id = upper(trim(coalesce(p_args ->> 'id', ''))) for update;
  if r.id is null then
    perform app.fail('NOT_FOUND', 'Redemption not found.');
  end if;
  r := app.transition_redemption(r, 'RESOLVE_' || v_to, app.clock());
  v_body := 'Decision: the ' || app.group_in(r.points) || ' points went ' ||
            case when v_to = 'RECEIVER'
                 then 'to ' || (select app.display_name(p) from app.profiles p where p.uid = r.receiver_uid)
                 else 'back to ' || (select app.display_name(p) from app.profiles p where p.uid = r.redeemer_uid) end
            || '.';
  if v_note is not null then
    v_body := v_body || E'\n' || v_note;
  end if;
  insert into app.dispute_messages (redemption_id, author, kind, admin_uid, admin_email, body, created_at)
  values (r.id, 'ADMIN', 'DECISION', auth.uid(), left(coalesce(auth.jwt() ->> 'email', 'admin'), 254), v_body, app.clock());
  return app.redemption_json(r);
end $$;

-- ================================================================ push (ADR-0016's outbox)

-- A row may now be for one dispute message, still exactly one thing. A message pushes once to
-- each person.
alter table app.push_outbox drop constraint push_outbox_event_check;
alter table app.push_outbox add constraint push_outbox_event_check check (event in (
  'REDEMPTION_REQUEST', 'CASH_GIVEN', 'REDEMPTION_DECLINED',
  'REDEMPTION_CANCELLED', 'REDEMPTION_EXPIRED', 'REDEMPTION_COMPLETED', 'REDEMPTION_AUTO_COMPLETED',
  'REDEMPTION_DISPUTED', 'DISPUTE_RESOLVED', 'CLAIM_PAID', 'CLAIM_REJECTED',
  'GIFT_DELIVERED', 'GIFT_REJECTED', 'DISPUTE_MESSAGE'));
alter table app.push_outbox
  add column dispute_message_id bigint,
  drop constraint push_outbox_one_ref,
  add constraint push_outbox_one_ref check (num_nonnulls(redemption_id, claim_id, gift_request_id, dispute_message_id) = 1),
  add constraint push_outbox_dispute_message_id_event_uid_key unique (dispute_message_id, event, uid);

-- An admin's message (not the decision, which DISPUTE_RESOLVED already covers): one push to each
-- person, the same words as the in-app alert, opening his dispute screen. As app.push_insert: none
-- for a paused or closed person or one with no device, and a failure only loses the push.
create function app.push_on_dispute_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r app.redemptions;
  v_uid uuid;
  v_to app.profiles;
  v_body text;
begin
  begin
    select * into r from app.redemptions where id = new.redemption_id;
    v_body := 'About ' || r.id || ': ' || app.dispute_snippet(new.body);
    foreach v_uid in array array[r.redeemer_uid, r.receiver_uid] loop
      v_to := app.profile_by_uid(v_uid);
      continue when v_to.uid is null or v_to.status in ('BLOCKED', 'TERMINATED')
                 or not exists (select 1 from app.push_tokens t where t.uid = v_to.uid);
      insert into app.push_outbox (uid, event, dispute_message_id, title, body, data, created_at)
      values (v_to.uid, 'DISPUTE_MESSAGE', new.id, 'Message from Pantan', v_body,
              jsonb_build_object('kind', 'DISPUTE_MESSAGE', 'redemptionId', r.id, 'messageId', new.id::text,
                                 'screen', app.dispute_screen(r, v_uid = r.redeemer_uid)),
              app.clock())
      on conflict do nothing;
    end loop;
  exception when others then
    raise warning 'pantan push: enqueue DISPUTE_MESSAGE for % failed: %', new.id, sqlerrm;
  end;
  return null;
end $$;

create trigger pantan_push_on_dispute_message
  after insert on app.dispute_messages
  for each row when (new.author = 'ADMIN' and new.kind = 'MESSAGE')
  execute function app.push_on_dispute_message();

-- ================================================================ limits

-- The two people: the redeemer or receiver of a redemption, any role. Not gated by a switch: like
-- report_cash_not_received, they finish something already started (ADR-0012 §4). The screen polls
-- the thread every 20 seconds while it's open. Reads aren't audited; the admin's message is.
insert into app.api_ops (op, access, roles, per_min, per_day, fail_codes, fail_per_hour, audit) values
  ('list_dispute_messages',       'user',  '{ELECTRICIAN,DEALER,DISTRIBUTOR}', 30, 1500, null, null, false),
  ('post_dispute_message',        'user',  '{ELECTRICIAN,DEALER,DISTRIBUTOR}', 10, 100,  null, null, false),
  ('admin_list_dispute_messages', 'admin', null,                                60, 3000, null, null, false),
  ('admin_post_dispute_message',  'admin', null,                                30, 500,  null, null, true);

-- ================================================================ lock everything down

-- As in 20261223000030_milestone_gifts.sql, plus row level security on the new table: no API role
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
