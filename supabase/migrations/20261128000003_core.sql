-- Pantan Rewards backend: shared views and writes.
--
-- Ports of apps/mobile/src/api/mock/rules.ts and notifications.ts. Each JSON builder returns
-- exactly the shape of its type in apps/mobile/src/api/types.ts; optional fields are left out
-- rather than null, like the mock. Copy (ledger titles, notification text) is verbatim.

-- ================================================================ people

-- Electricians are people; dealers and distributors are shown by business name.
create function app.display_name(p app.profiles) returns text
language sql immutable set search_path = '' as $$
  select case when p.role = 'ELECTRICIAN' then p.name else coalesce(p.business_name, p.name) end
$$;

-- Dealer: "Burrabazar, Kolkata". Distributor and electrician: city.
create function app.location_of(p app.profiles) returns text
language sql immutable set search_path = '' as $$
  select case when p.role = 'DEALER' then coalesce(p.locality, p.city) else p.city end
$$;

create function app.session_json(p app.profiles) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('uid', p.uid, 'role', p.role, 'status', p.status,
                            'publicId', p.public_id, 'displayName', app.display_name(p))
$$;

create function app.partner_summary(p app.profiles) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'uid', p.uid, 'role', p.role, 'publicId', p.public_id,
           'name', app.display_name(p), 'ownerName', p.name, 'location', app.location_of(p),
           'serviceAreas', case when p.role = 'DISTRIBUTOR'
                                then to_jsonb(coalesce(p.service_areas, '{}'::text[])) end))
         || jsonb_build_object('takingRedemptions', p.taking_redemptions is distinct from false)
$$;

create function app.party_ref(p app.profiles) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'uid', p.uid, 'role', p.role, 'publicId', p.public_id, 'name', app.display_name(p),
    'mobile', case when p.role = 'ELECTRICIAN' then p.mobile end,
    'location', app.location_of(p)))
$$;

create function app.profile_by_uid(p_uid uuid) returns app.profiles
language sql stable set search_path = '' as $$
  select * from app.profiles where uid = p_uid
$$;

create function app.profile_json(p app.profiles) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'uid', p.uid, 'role', p.role, 'status', p.status, 'publicId', p.public_id,
    'name', p.name, 'businessName', p.business_name, 'username', p.username,
    'email', p.email, 'mobile', p.mobile, 'mobileVerified', p.mobile_verified_at is not null,
    'city', p.city, 'state', p.state, 'pincode', p.pincode, 'address', p.address,
    'locality', p.locality, 'gstin', p.gstin, 'serviceAreas', to_jsonb(p.service_areas),
    'language', p.language, 'photoUri', p.photo_path,
    'linkedDistributor', (select app.partner_summary(d) from app.profiles d
                          where d.uid = p.linked_distributor_uid),
    'takingRedemptions', case when p.role <> 'ELECTRICIAN'
                              then p.taking_redemptions is distinct from false end,
    'bankLast4', p.bank_last4, 'issuedAt', app.iso(p.issued_at),
    'applicationId', p.application_id, 'createdAt', app.iso(p.created_at)))
$$;

-- ================================================================ catalogue (ADR-0010 §2)

-- Points a scan of this product earns: its override, else its group's default. Null when
-- Pantan hasn't set either, or when the product is taken out of the programme.
create function app.sku_points(s app.skus) returns integer
language sql stable set search_path = '' as $$
  select case when s.earns_points
              then coalesce(s.points, (select g.default_points from app.product_groups g where g.id = s.group_id)) end
$$;

-- ================================================================ wallets and ledger

-- Points credited today in India: scans, bonuses and received redemptions (§8 PointsCard).
create function app.today_earned(p_uid uuid) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(points), 0)::bigint from app.ledger
  where uid = p_uid and not struck
    and type in ('SCAN_CREDIT', 'BONUS', 'REDEEM_CREDIT')
    and created_at >= (app.ist_date(app.clock())::timestamp at time zone 'Asia/Kolkata')
$$;

create function app.wallet_json(p_uid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'available', coalesce(w.available, 0), 'onHold', coalesce(w.on_hold, 0),
    'frozen', coalesce(w.frozen, 0), 'inClaims', coalesce(w.in_claims, 0),
    'todayEarned', app.today_earned(p_uid), 'lifetimeEarned', coalesce(w.lifetime_earned, 0))
  from (select 1) one left join app.wallets w on w.uid = p_uid
$$;

-- Adds to the wallet's buckets. A bucket going negative violates a CHECK constraint: that is a
-- rules bug, so it aborts the whole request rather than returning a business error.
create function app.wallet_add(
  p_uid uuid, p_available bigint default 0, p_on_hold bigint default 0,
  p_frozen bigint default 0, p_in_claims bigint default 0, p_lifetime bigint default 0)
returns void
language plpgsql set search_path = '' as $$
begin
  update app.wallets set
    available = available + p_available,
    on_hold = on_hold + p_on_hold,
    frozen = frozen + p_frozen,
    in_claims = in_claims + p_in_claims,
    lifetime_earned = lifetime_earned + p_lifetime,
    updated_at = app.clock()
  where uid = p_uid;
  if not found then
    raise exception 'No wallet for %', p_uid;
  end if;
end $$;

create function app.ledger_json(l app.ledger) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', l.id, 'type', l.type, 'points', l.points, 'title', l.title, 'subtitle', l.subtitle,
    'status', l.status, 'struck', l.struck, 'icon', l.icon, 'refType', l.ref_type,
    'refId', l.ref_id, 'createdAt', app.iso(l.created_at)))
$$;

create function app.ledger_upsert(l app.ledger) returns void
language sql set search_path = '' as $$
  insert into app.ledger select (l).*
  on conflict (id) do update set
    type = excluded.type, points = excluded.points, title = excluded.title,
    subtitle = excluded.subtitle, status = excluded.status, struck = excluded.struck,
    icon = excluded.icon, created_at = excluded.created_at
$$;

-- ================================================================ notifications

create function app.link(p_screen text, p_params jsonb default null) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_params is null then jsonb_build_object('screen', p_screen)
              else jsonb_build_object('screen', p_screen, 'params', p_params) end
$$;

create function app.notify(
  p_uid uuid, p_type text, p_title text, p_body text, p_at timestamptz,
  p_tone text, p_icon text, p_link jsonb default null)
returns void
language sql set search_path = '' as $$
  insert into app.notifications (uid, type, title, body, tone, icon, deep_link, created_at)
  values (p_uid, p_type, p_title, p_body, p_tone, p_icon, p_link, p_at)
$$;

create function app.notification_json(n app.notifications) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', n.id, 'type', n.type, 'title', n.title, 'body', n.body,
    'createdAt', app.iso(n.created_at), 'read', n.read, 'tone', n.tone, 'icon', n.icon,
    'deepLink', n.deep_link))
$$;

-- ================================================================ redemptions

create function app.redemption_json(r app.redemptions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'kind', r.kind,
    'redeemer', (select app.party_ref(p) from app.profiles p where p.uid = r.redeemer_uid),
    'receiver', (select app.party_ref(p) from app.profiles p where p.uid = r.receiver_uid),
    'points', r.points, 'state', r.state,
    'createdAt', app.iso(r.created_at), 'autoCompleteAt', app.iso(r.auto_complete_at),
    'completedAt', app.iso(r.completed_at), 'completedBy', r.completed_by,
    'cancelledAt', app.iso(r.cancelled_at), 'returnAt', app.iso(r.return_at),
    'reportDeadline', app.iso(r.report_deadline), 'reportedAt', app.iso(r.reported_at),
    'resolvedAt', app.iso(r.resolved_at), 'resolution', r.resolution))
$$;

-- Rewrites both parties' ledger rows for a redemption so they reflect its current state
-- (rules.ts redemptionLedgerViews / syncRedemptionLedger). The redeemer always has one
-- REDEEM_DEBIT row; the receiver gets a row once the redemption leaves HELD.
create function app.sync_redemption_ledger(r app.redemptions) returns void
language plpgsql set search_path = '' as $$
declare
  v_redeemer app.profiles := app.profile_by_uid(r.redeemer_uid);
  v_receiver app.profiles := app.profile_by_uid(r.receiver_uid);
  p bigint := r.points;
  e2d boolean := r.kind = 'E2D';
  rx text := app.display_name(v_receiver);
  v_from text := app.display_name(v_redeemer);
  cash text := app.inr(r.points);
  redeemed text;
  o app.ledger;
  i app.ledger;
begin
  redeemed := case when e2d then 'Reward Redeemed' else 'Redeemed with ' || rx end;
  o := row('led_' || r.id || '_out', r.redeemer_uid, 'REDEEM_DEBIT', -p, null, null, null, false,
           'redeem', 'REDEMPTION', r.id, r.created_at)::app.ledger;
  case r.state
    when 'HELD' then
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
      o.title := 'Redemption Cancelled';
      o.subtitle := rx || ' · Reported by ' || case when e2d then 'dealer' else 'distributor' end || ' · under review';
      o.status := 'review';
    when 'RETURNED' then
      o.title := 'Redemption Cancelled';
      o.subtitle := rx || ' · Cancelled by you · points returned';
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
    when 'HELD' then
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
      -- The receiver's cancelled row shows the amount struck through but never counts (memo).
      i.type := 'REDEEM_CANCELLED';
      i.title := 'Request Cancelled';
      i.created_at := coalesce(r.cancelled_at, r.created_at);
      case r.state
        when 'DISPUTED' then
          i.subtitle := v_from || ' · Reported to Pantan';
          i.status := 'review';
        when 'RESOLVED_REDEEMER' then
          i.subtitle := v_from || ' · Points returned after review';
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

-- Notifications for one redemption event, addressed to each party (notifications.ts
-- redemptionNotices; build spec §11.5).
create function app.notify_redemption(r app.redemptions, p_event text, p_at timestamptz)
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
  -- Route names per side (REDEEMER_ROUTES / RECEIVER_ROUTES).
  out_done text := case when e2d then 'RedeemDone' else 'DealerSettleDone' end;
  out_cancelled text := case when e2d then 'RedeemCancelled' else 'DealerSettleCancelled' end;
  out_disputed text := case when e2d then 'RedeemDisputed' else 'DealerHistory' end;
  out_history text := case when e2d then 'History' else 'DealerHistory' end;
  in_detail text := case when e2d then 'DealerRequestDetail' else 'DistRequestDetail' end;
  in_cancel text := case when e2d then 'DealerCancelNotice' else 'DistCancelNotice' end;
  in_history text := case when e2d then 'DealerHistory' else 'DistHistory' end;
  auto boolean := p_event = 'AUTO_COMPLETE';
begin
  case p_event
    when 'CREATE' then
      perform app.notify(r.receiver_uid, 'REDEMPTION_STARTED', 'Redemption Started',
        v_from || ' is redeeming ' || pts || ' points. Give ' || cash ||
          case when e2d then ' cash at the counter.' else ' cash.' end,
        p_at, 'amber', 'clock', app.link(in_detail, id));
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
    when 'CANCEL' then
      perform app.notify(r.redeemer_uid, 'REDEMPTION_CANCELLED', 'Redemption Cancelled',
        'You cancelled your ' || cash || ' redemption at ' || rx || '. ' || pts ||
          ' points come back to you in ' || app.setting_int('cancel_return_hours') || ' hours.',
        p_at, 'ink', 'undo', app.link(out_cancelled, id));
      perform app.notify(r.receiver_uid, 'REDEMPTION_CANCELLED', 'Redemption Cancelled',
        case when e2d then v_from || ' cancelled his ' || cash || ' redemption. Gave him cash? Tap to report it.'
             else v_from || ' cancelled their ' || cash || ' redemption. Gave them cash? Tap to report it.' end,
        p_at, 'ink', 'undo', app.link(in_cancel, id));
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

-- ================================================================ claims

create function app.claim_json(c app.claims) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', c.id, 'points', c.points, 'amount', c.points * app.setting_int('point_value_inr'),
    'invoice', case when c.invoice_name is not null
                    then jsonb_build_object('name', c.invoice_name, 'mimeType', c.invoice_mime) end,
    'status', c.status, 'createdAt', app.iso(c.created_at),
    'reviewedAt', app.iso(c.reviewed_at), 'paidAt', app.iso(c.paid_at),
    'paymentRef', c.payment_ref, 'rejectReason', c.reject_reason))
$$;

-- rules.ts claimLedgerView / syncClaimLedger.
create function app.sync_claim_ledger(c app.claims) returns void
language plpgsql set search_path = '' as $$
declare
  l app.ledger := row('led_' || c.id, c.distributor_uid, 'CLAIM_DEBIT', -c.points, 'Claim to Pantan',
                      null, null, false, 'claim', 'CLAIM', c.id, c.created_at)::app.ledger;
begin
  case c.status
    when 'SUBMITTED', 'UNDER_REVIEW' then
      l.subtitle := c.id || ' · Under review';
      l.status := 'pending';
    when 'APPROVED' then
      l.subtitle := c.id || ' · Approved';
      l.status := 'approved';
    when 'PAID' then
      l.subtitle := c.id || ' · Paid to bank';
      l.status := 'paid';
    when 'REJECTED' then
      l.subtitle := c.id || ' · Rejected';
      l.status := 'rejected';
      l.struck := true;
  end case;
  perform app.ledger_upsert(l);
end $$;

-- notifications.ts claimNotices.
create function app.notify_claim(c app.claims, p_event text, p_at timestamptz) returns void
language plpgsql set search_path = '' as $$
declare
  amount text := app.inr(c.points);
begin
  case p_event
    when 'CREATE' then
      perform app.notify(c.distributor_uid, 'CLAIM_UNDER_REVIEW', 'Claim Under Review',
        'Pantan is reviewing your claim ' || c.id || ' for ' || amount || '.',
        p_at, 'amber', 'history', app.link('DistHistory'));
    when 'PAY' then
      perform app.notify(c.distributor_uid, 'CLAIM_PAID', 'Claim Paid',
        'Pantan paid ' || amount || ' for claim ' || c.id || ' to your bank account.',
        p_at, 'green', 'check', app.link('DistHistory'));
    when 'REJECT' then
      perform app.notify(c.distributor_uid, 'CLAIM_REJECTED', 'Claim Rejected',
        'Pantan rejected claim ' || c.id || '. ' || app.group_in(c.points) || ' points are back in your account.',
        p_at, 'red', 'close', app.link('DistHistory'));
    else
      null;
  end case;
end $$;
