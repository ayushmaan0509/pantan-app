-- Pause and terminate (ADR-0014 §3), part 1: the statuses and the checks that read them. The
-- admin operation, admin_set_user_status, is in 20261217000022_alerts_admin.sql; public.api's
-- answers to a paused or closed account are in 20261217000020_distributor_approval.sql.
--
-- - BLOCKED now means "paused by Pantan". Every operation is refused and sign-in says "Your account
--   is paused. Contact Pantan." Resume restores what he was before: ACTIVE, or PENDING_APPROVAL if
--   he was still waiting for approval (paused_from).
-- - TERMINATED is new and permanent. Points stay in the records but can never be used. Sign-in says
--   "This account has been closed."
-- - Neither status can take a cash request or be named at sign-up (dealer or distributor ID).
-- - Open items carry on under their own rules: the timers still run (job_timers).
-- - app.user_status_events keeps who paused, resumed or closed whom, and why, for the panel.

alter table app.profiles drop constraint profiles_status_check;
alter table app.profiles add constraint profiles_status_check
  check (status in ('ACTIVE', 'PENDING_APPROVAL', 'BLOCKED', 'TERMINATED'));

alter table app.profiles
  -- While BLOCKED: the status Resume restores. Null means ACTIVE.
  add column paused_from       text check (paused_from in ('ACTIVE', 'PENDING_APPROVAL')),
  -- When an admin last paused, resumed or closed the account.
  add column status_changed_at timestamptz;

create table app.user_status_events (
  id          bigint generated always as identity primary key,
  uid         uuid not null references app.profiles (uid) on delete cascade,
  at          timestamptz not null,
  action      text not null check (action in ('PAUSE', 'RESUME', 'TERMINATE')),
  from_status text not null check (length(from_status) <= 20),
  to_status   text not null check (length(to_status) <= 20),
  reason      text check (length(reason) <= 300),
  admin_email text check (length(admin_email) <= 254)
);
alter table app.user_status_events enable row level security;
create index user_status_events_by_user on app.user_status_events (uid, at desc, id desc);

-- Why someone can't be used as a partner right now: PENDING_APPROVAL, PAUSED or TERMINATED, or
-- null when ACTIVE.
create function app.status_reason(p app.profiles) returns text
language sql immutable set search_path = '' as $$
  select case p.status when 'PENDING_APPROVAL' then 'PENDING_APPROVAL' when 'BLOCKED' then 'PAUSED'
                       when 'TERMINATED' then 'TERMINATED' end
$$;

-- "This dealer …" / "<shop> …", for each reason.
create function app.not_active_message(p_who text, p_reason text) returns text
language sql immutable set search_path = '' as $$
  select case p_reason
    when 'PENDING_APPROVAL' then p_who || ' isn''t approved yet.'
    when 'PAUSED' then p_who || '''s account is paused.'
    when 'TERMINATED' then p_who || '''s account is closed.'
    else p_who || ' is not active.' end
$$;

-- ================================================================ partners

-- As in 20261128000007_redemptions.sql, except that a dealer or distributor who exists but isn't
-- ACTIVE (awaiting approval, paused or closed) now answers NOT_ACTIVE, with meta.reason
-- PENDING_APPROVAL | PAUSED | TERMINATED and a message naming him, instead of INVALID ("not a
-- Pantan QR"). Order: role, exists, active, linked distributor (NOT_LINKED), taking redemptions
-- (PAUSED).
create or replace function app.assert_partner(p_redeemer app.profiles, p_partner app.profiles, p_expect text)
returns void
language plpgsql stable set search_path = '' as $$
declare
  v_want text := case p_redeemer.role when 'ELECTRICIAN' then 'DEALER'
                                      when 'DEALER' then 'DISTRIBUTOR' end;
  v_linked app.profiles;
  v_reason text;
begin
  if v_want is null then
    perform app.fail('WRONG_ROLE', 'Distributors claim their points from Pantan instead.');
  end if;
  if p_expect is not null and p_expect <> v_want then
    perform app.fail('WRONG_ROLE', case when v_want = 'DEALER'
                                        then 'Electricians redeem at a dealer counter.'
                                        else 'Dealers redeem with their distributor.' end);
  end if;
  if p_partner.uid is null or p_partner.role <> v_want then
    perform app.fail('INVALID', case when v_want = 'DEALER' then 'This is not a Pantan dealer QR.'
                                     else 'This is not a Pantan distributor QR.' end);
  end if;
  if p_partner.status <> 'ACTIVE' then
    v_reason := app.status_reason(p_partner);
    perform app.fail('NOT_ACTIVE',
      app.not_active_message(app.display_name(p_partner), v_reason) || ' ' ||
        case when v_reason = 'TERMINATED' then 'Choose another ' || lower(v_want) || '.'
             else 'They can''t take cash requests right now.' end,
      jsonb_build_object('reason', v_reason, 'partner', app.partner_summary(p_partner)));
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

-- As in 20261201000016_dealer_approval.sql, with the reason in meta.reason and the message: a
-- dealer awaiting his distributor, paused or closed can't be named at an electrician's sign-up.
create or replace function app.find_dealer(p_raw text) returns app.profiles
language plpgsql stable set search_path = '' as $$
declare
  v_parsed record := app.parse_qr(p_raw);
  d app.profiles;
begin
  if p_raw is null then
    perform app.fail('VALIDATION', 'Enter your dealer''s ID.', '{"field":"dealerId"}');
  end if;
  if v_parsed.kind = 'DEALER' then
    select * into d from app.profiles where public_id = v_parsed.id and role = 'DEALER';
  end if;
  if d.uid is null then
    perform app.fail('NOT_FOUND', 'No dealer found with this ID.');
  end if;
  if d.status <> 'ACTIVE' then
    perform app.fail('NOT_ACTIVE', app.not_active_message('This dealer', app.status_reason(d)) ||
                     ' Choose another dealer.', jsonb_build_object('reason', app.status_reason(d)));
  end if;
  return d;
end $$;

-- ================================================================ approvals don't unpause

-- As in 20261201000016_dealer_approval.sql, except that approving an electrician who was paused
-- while he waited keeps him paused: Resume will then make him ACTIVE.
create or replace function app.decide_electrician_request(r app.electrician_requests, p_approve boolean,
                                                          p_reason text, p_by text)
returns app.electrician_requests
language plpgsql set search_path = '' as $$
declare
  v_now timestamptz := app.clock();
  v_shop text := (select app.display_name(d) from app.profiles d where d.uid = r.dealer_uid);
begin
  if r.status <> 'PENDING' then
    perform app.fail('INVALID_STATE', 'This request is ' || lower(r.status) || '.',
                     jsonb_build_object('state', r.status));
  end if;
  r.status := case when p_approve then 'APPROVED' else 'REJECTED' end;
  r.decided_at := v_now;
  r.decided_by := p_by;
  r.reject_reason := case when p_approve then null else p_reason end;
  update app.electrician_requests
  set status = r.status, decided_at = r.decided_at, decided_by = r.decided_by, reject_reason = r.reject_reason
  where id = r.id;
  if p_approve then
    update app.profiles set status = 'ACTIVE' where uid = r.electrician_uid and status = 'PENDING_APPROVAL';
    update app.profiles set paused_from = 'ACTIVE'
    where uid = r.electrician_uid and status = 'BLOCKED' and paused_from = 'PENDING_APPROVAL';
    perform app.notify(r.electrician_uid, 'ELECTRICIAN_APPROVED', 'You''re approved',
      v_shop || ' approved your account. You can now scan products and earn points.',
      v_now, 'green', 'shieldCheck', app.link('Main'));
  else
    perform app.notify(r.electrician_uid, 'ELECTRICIAN_REJECTED', 'Request Not Approved',
      v_shop || ' didn''t approve your request.' ||
        coalesce(' Reason: ' || p_reason, '') || ' You can choose another dealer.',
      v_now, 'red', 'close', app.link('Main'));
  end if;
  return r;
end $$;

-- As in 20261128000005_accounts.sql, except that an applicant paused while he waited stays paused
-- (Resume then makes him ACTIVE), and a closed account can't be approved.
create or replace function app.op_admin_approve_distributor(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_app app.distributor_applications;
  v_ds text;
  p app.profiles;
  v_now timestamptz := app.clock();
begin
  select * into v_app from app.distributor_applications
  where id = upper(trim(coalesce(p_args ->> 'applicationId', ''))) for update;
  if v_app.id is null then
    perform app.fail('NOT_FOUND', 'No application found with this ID.');
  end if;
  if v_app.status <> 'PENDING' then
    perform app.fail('INVALID_STATE', 'Application ' || v_app.id || ' is ' || v_app.status || '.',
                     jsonb_build_object('state', v_app.status));
  end if;
  select * into p from app.profiles where uid = v_app.uid for update;
  if p.status = 'TERMINATED' then
    perform app.fail('INVALID_STATE', 'This account is closed.', '{"state":"TERMINATED"}');
  end if;
  v_ds := app.unique_id('DS-', 4, 'app.profiles', 'public_id');
  update app.distributor_applications
  set status = 'APPROVED', reviewed_at = v_now, reviewed_by = coalesce(auth.jwt() ->> 'email', 'admin'),
      distributor_id = v_ds
  where id = v_app.id;
  update app.profiles
  set status = case when status = 'BLOCKED' then 'BLOCKED' else 'ACTIVE' end,
      paused_from = case when status = 'BLOCKED' then 'ACTIVE' end,
      public_id = v_ds, issued_at = v_now, taking_redemptions = true
  where uid = v_app.uid
  returning * into p;
  perform app.notify(p.uid, 'DISTRIBUTOR_APPROVED', 'You''re approved',
    'Pantan has issued your Distributor ID ' || v_ds || '. Share it with your dealers.',
    v_now, 'green', 'shieldCheck', app.link('DistHome'));
  return app.application_status(v_app.id);
end $$;
