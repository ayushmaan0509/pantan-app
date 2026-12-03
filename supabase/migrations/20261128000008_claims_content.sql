-- Distributor claims (build spec §10.3), notifications, content and support tickets.
-- Port of the matching rules.ts and MockApi parts.

insert into app.settings (key, value, note) values
  ('offer_rules_text', '"[ADD OFFER TERMS]"', 'PLACEHOLDER: build spec §13, OfferDetail rules');

-- ================================================================ claims

-- SUBMITTED → UNDER_REVIEW → APPROVED → PAID, or REJECTED from any open status. Points are
-- reserved on submit, deducted on PAID and given back on REJECTED.
create function app.transition_claim(c app.claims, p_action text, p_at timestamptz,
                                     p_payment_ref text default null, p_reason text default null)
returns app.claims
language plpgsql set search_path = '' as $$
declare
  v_ok boolean := case p_action
    when 'REVIEW' then c.status = 'SUBMITTED'
    when 'APPROVE' then c.status in ('SUBMITTED', 'UNDER_REVIEW')
    when 'PAY' then c.status in ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED')
    when 'REJECT' then c.status in ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED')
    else false end;
begin
  if not v_ok then
    perform app.fail('INVALID_STATE', 'Claim ' || c.id || ' is ' || lower(c.status) || '.',
                     jsonb_build_object('state', c.status));
  end if;
  c.status := case p_action when 'REVIEW' then 'UNDER_REVIEW' when 'APPROVE' then 'APPROVED'
                            when 'PAY' then 'PAID' else 'REJECTED' end;
  if p_action <> 'PAY' or c.reviewed_at is null then
    c.reviewed_at := p_at;
  end if;
  if p_action = 'PAY' then
    c.paid_at := p_at;
    c.payment_ref := p_payment_ref;
    perform app.wallet_add(c.distributor_uid, p_in_claims => -c.points);
  elsif p_action = 'REJECT' then
    c.reject_reason := p_reason;
    perform app.wallet_add(c.distributor_uid, p_in_claims => -c.points, p_available => c.points);
  end if;
  update app.claims set status = c.status, reviewed_at = c.reviewed_at, paid_at = c.paid_at,
                        payment_ref = c.payment_ref, reject_reason = c.reject_reason
  where id = c.id;
  perform app.sync_claim_ledger(c);
  perform app.notify_claim(c, p_action, p_at);
  return c;
end $$;

create function app.op_create_claim(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_available bigint;
  v_points bigint;
  v_invoice jsonb := case when jsonb_typeof(p_args -> 'invoice') = 'object' then p_args -> 'invoice' end;
  c app.claims;
begin
  select available into v_available from app.wallets where uid = p_user.uid for update;
  v_points := app.arg_int(p_args, 'points', -1000000000, 1000000000);
  if v_points < 1 then
    perform app.fail('BELOW_MIN', 'Enter the points to claim.', '{"min":1}');
  end if;
  if v_points > v_available then
    perform app.fail('INSUFFICIENT', 'You have ' || v_available || ' points.',
                     jsonb_build_object('available', v_available));
  end if;
  if v_invoice is null and app.setting_bool('require_claim_invoice') then
    perform app.fail('VALIDATION', 'Attach your invoice.', '{"field":"invoice"}');
  end if;
  if v_invoice is not null then
    c.invoice_name := app.arg_text(v_invoice, 'name', 120);
    c.invoice_mime := app.arg_text(v_invoice, 'mimeType', 80);
    -- A Storage path the app uploaded to: only the distributor's own invoices folder.
    c.invoice_path := app.arg_text(v_invoice, 'path', 300);
    if c.invoice_path not like 'invoices/' || p_user.uid || '/%' then
      perform app.fail('VALIDATION', 'Upload the invoice first.', '{"field":"invoice"}');
    end if;
  end if;
  c.id := app.unique_id('CL-', 4, 'app.claims', 'id');
  c.distributor_uid := p_user.uid;
  c.points := v_points;
  c.status := 'SUBMITTED';
  c.created_at := app.clock();
  insert into app.claims select (c).*;
  perform app.wallet_add(p_user.uid, p_available => -v_points, p_in_claims => v_points);
  perform app.sync_claim_ledger(c);
  perform app.notify_claim(c, 'CREATE', c.created_at);
  return app.claim_json(c);
end $$;

-- Newest first, latest 100 (ADR-0009 §12).
create function app.op_list_claims(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(e.j order by e.c desc, e.i desc), '[]')
  from (select app.claim_json(c) as j, c.created_at as c, c.id as i from app.claims c
        where c.distributor_uid = p_user.uid
        order by c.created_at desc, c.id desc limit 100) e
$$;

create function app.op_get_claim(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  c app.claims;
begin
  select * into c from app.claims
  where id = upper(trim(coalesce(p_args ->> 'id', ''))) and distributor_uid = p_user.uid;
  if c.id is null then
    perform app.fail('NOT_FOUND', 'Claim not found.');
  end if;
  return app.claim_json(c);
end $$;

create function app.admin_claim(p_args jsonb) returns app.claims
language plpgsql set search_path = '' as $$
declare
  c app.claims;
begin
  select * into c from app.claims where id = upper(trim(coalesce(p_args ->> 'id', ''))) for update;
  if c.id is null then
    perform app.fail('NOT_FOUND', 'Claim not found.');
  end if;
  return c;
end $$;

create function app.op_admin_review_claim(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.claim_json(app.transition_claim(app.admin_claim(p_args), 'REVIEW', app.clock()))
$$;

create function app.op_admin_approve_claim(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.claim_json(app.transition_claim(app.admin_claim(p_args), 'APPROVE', app.clock()))
$$;

create function app.op_admin_pay_claim(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.claim_json(app.transition_claim(app.admin_claim(p_args), 'PAY', app.clock(),
                                             p_payment_ref => app.arg_text(p_args, 'paymentRef', 60)))
$$;

create function app.op_admin_reject_claim(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select app.claim_json(app.transition_claim(app.admin_claim(p_args), 'REJECT', app.clock(),
                                             p_reason => app.arg_text(p_args, 'reason', 300)))
$$;

-- ================================================================ notifications

-- Newest first. At most the latest 100 exist (the daily job trims the rest).
create function app.op_get_notifications(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(e.j order by e.c desc), '[]')
  from (select app.notification_json(n) as j, n.created_at as c from app.notifications n
        where n.uid = p_user.uid order by n.created_at desc limit 100) e
$$;

create function app.op_mark_all_notifications_read(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  update app.notifications set read = true where uid = p_user.uid and not read;
  select 'null'::jsonb;
$$;

create function app.op_mark_notification_read(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_id text := coalesce(p_args ->> 'id', '');
begin
  if v_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    update app.notifications set read = true where id = v_id::uuid and uid = p_user.uid;
  end if;
  return 'null'::jsonb;
end $$;

-- ================================================================ content

create function app.banners_json() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(
           jsonb_strip_nulls(b.data || jsonb_build_object('id', b.id, 'order', b.sort_order,
                                                          'endsAt', app.iso(o.ends_at)))
           order by b.sort_order), '[]')
  from app.banners b left join app.offers o on o.id = b.offer_id
$$;

create function app.op_get_home_banners(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select app.banners_json()
$$;

-- "Valid 20–30 Sep 2026" / "Valid 29 Oct – 8 Nov 2026" / across years (MockApi validRange),
-- in India time.
create function app.valid_range(p_start timestamptz, p_end timestamptz) returns text
language sql immutable set search_path = '' as $$
  select case
    when extract(year from a) <> extract(year from b)
      then 'Valid ' || to_char(a, 'FMDD Mon YYYY') || ' – ' || to_char(b, 'FMDD Mon YYYY')
    when extract(month from a) <> extract(month from b)
      then 'Valid ' || to_char(a, 'FMDD Mon') || ' – ' || to_char(b, 'FMDD Mon YYYY')
    else 'Valid ' || to_char(a, 'FMDD') || '–' || to_char(b, 'FMDD Mon YYYY') end
  from (select p_start at time zone 'Asia/Kolkata' as a, p_end at time zone 'Asia/Kolkata' as b) t
$$;

create function app.op_get_offers(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_banners jsonb := app.banners_json();
  v_hero jsonb := v_banners -> 0;
  v_hero_subtitle text;
begin
  select hero_subtitle into v_hero_subtitle from app.banners order by sort_order limit 1;
  -- No banners yet (e.g. before Pantan adds any offers): no hero.
  return jsonb_strip_nulls(jsonb_build_object(
    'hero', case when v_hero is not null then v_hero || jsonb_build_object(
      'subtitle', coalesce(v_hero_subtitle, v_hero ->> 'subtitle'),
      'endsAt', coalesce(v_hero ->> 'endsAt',
                         (select app.iso(max(ends_at)) from app.offers where type = 'MULTIPLIER'),
                         app.iso(app.clock())),
      'total', jsonb_array_length(v_banners),
      'index', 0) end,
    'offers', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                 'id', o.id, 'kind', o.card ->> 'kind', 'tag', o.card ->> 'tag', 'title', o.title,
                 'date', o.date_text, 'body', o.subtitle,
                 'progress', case when (o.card ->> 'showProgress')::boolean
                                       and p_user.role = 'ELECTRICIAN' and o.goal is not null then
                   (select jsonb_build_object('current', least(coalesce(cp.count, 0), o.goal),
                                              'goal', o.goal,
                                              'label', least(coalesce(cp.count, 0), o.goal) || '/' || o.goal || ' scans')
                    from (select 1) one
                    left join app.campaign_progress cp on cp.offer_id = o.id and cp.uid = p_user.uid) end,
                 'link', app.link('OfferDetail', jsonb_build_object('id', o.id)),
                 'linkLabel', o.card ->> 'linkLabel')) order by o.sort_order), '[]')
               from app.offers o where o.card is not null),
    'newProducts', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                      'id', o.id, 'title', o.title, 'date', o.date_text, 'body', o.subtitle,
                      'linkLabel', coalesce(o.link_label, ''), 'link', o.link,
                      'kind', coalesce(o.kind, 'switch'))) order by o.sort_order), '[]')
                    from app.offers o where o.type = 'NEW_PRODUCT'),
    'updates', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                  'id', o.id, 'title', o.title, 'date', o.date_text,
                  'isNew', coalesce(o.is_new, false), 'link', o.link)) order by o.sort_order), '[]')
                from app.offers o where o.type = 'ANNOUNCEMENT')));
end $$;

create function app.op_get_offer(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  o app.offers;
begin
  select * into o from app.offers where id = p_args ->> 'id';
  if o.detail is null then
    perform app.fail('NOT_FOUND', 'Offer not found.');
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'id', o.id, 'eyebrow', o.detail ->> 'eyebrow', 'title', o.detail ->> 'title',
    'subtitle', o.detail ->> 'subtitle',
    'endsAt', case when (o.detail ->> 'showEndsAt')::boolean then app.iso(o.ends_at) end,
    'validText', coalesce(o.detail ->> 'validText',
                          case when o.starts_at is not null and o.ends_at is not null
                               then app.valid_range(o.starts_at, o.ends_at) else '' end),
    'coinBig', o.detail ->> 'coinBig', 'coinSmall', o.detail ->> 'coinSmall',
    'rows', coalesce(o.detail -> 'rows', '[]'), 'steps', coalesce(o.detail -> 'steps', '[]'),
    'rules', (select value #>> '{}' from app.settings where key = 'offer_rules_text')));
end $$;

create function app.content_list(p_kind text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(data order by sort_order, id), '[]') from app.content where kind = p_kind
$$;

-- The product groups (ADR-0010 §4), in the CategoryPdf shape. The PDF fields appear once
-- Pantan uploads the group's catalogue.
create function app.op_get_categories(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', g.id, 'name', g.name, 'kind', g.kind, 'keywords', to_jsonb(g.keywords),
           'docId', g.doc_id, 'pages', g.pdf_pages, 'sizeMb', g.pdf_size_mb,
           'updatedAt', app.iso(g.updated_at),
           'productCount', (select count(*) from app.skus s where s.group_id = g.id and s.active),
           'series', (select coalesce(jsonb_agg(x.series order by x.first), '[]') from (
                        select s.series, min(s.sort_order) as first from app.skus s
                        where s.group_id = g.id and s.active and s.series is not null
                        group by s.series) x)))
         order by g.sort_order), '[]')
  from app.product_groups g
$$;

create function app.op_get_brochures(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select app.content_list('brochure')
$$;

create function app.op_get_downloads(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select app.content_list('download')
$$;

create function app.op_get_faqs(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select app.content_list('faq')
$$;

create function app.op_get_document(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_id text := coalesce(p_args ->> 'id', '');
  v_data jsonb;
begin
  -- Route-level aliases from the prototype's screen ids.
  v_id := coalesce(jsonb_build_object(
    'PdfSwitches', 'switches', 'PdfSockets', 'sockets', 'PdfMCBs', 'mcbs',
    'PdfAccessories', 'accessories', 'CatalogueBrochure', 'catalogue') ->> v_id, v_id);
  select data into v_data from app.content where kind = 'document' and id = v_id;
  if v_data is null then
    perform app.fail('NOT_FOUND', 'Document not found.');
  end if;
  return v_data;
end $$;

create function app.op_get_content(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_data jsonb;
begin
  select data into v_data from app.content where kind = 'block' and id = p_args ->> 'key';
  if v_data is null then
    perform app.fail('NOT_FOUND', 'Content not found.');
  end if;
  return v_data;
end $$;

create function app.op_get_product(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_id text := coalesce(p_args ->> 'id', '');
  s app.skus;
begin
  -- A model number ("P-101") or a product QR code ("PAN-XXXX-XXXX-XXXX").
  select * into s from app.skus where id = upper(trim(v_id)) or id = qr.sku_of(v_id) limit 1;
  if s.id is null or not s.active then
    perform app.fail('NOT_FOUND', 'Product not found.');
  end if;
  return app.product_json(s);
end $$;

create function app.op_get_products(p_user app.profiles, p_args jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(app.product_json(s) order by s.sort_order, s.id), '[]')
  from app.skus s where s.group_id = p_args ->> 'category' and s.active
$$;

-- ================================================================ catalogue admin (ADR-0010)

-- Points for a whole group. Null clears it (products without their own points stop earning).
create function app.op_admin_set_group_points(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_points integer;
begin
  if jsonb_typeof(p_args -> 'points') <> 'null' then
    v_points := app.arg_int(p_args, 'points', 0, 1000000);
  end if;
  update app.product_groups set default_points = v_points, updated_at = app.clock()
  where id = p_args ->> 'categoryId';
  if not found then
    perform app.fail('NOT_FOUND', 'Category not found.');
  end if;
  return (select c from jsonb_array_elements(app.op_get_categories(p_user, '{}')) c
          where c ->> 'id' = p_args ->> 'categoryId')
         || jsonb_build_object('defaultPoints', v_points);
end $$;

-- A product's own points (overriding its group), whether it's in the rewards programme, its
-- MRP, and whether it's listed at all. Omitted fields don't change; "points": null clears the
-- override.
create function app.op_admin_update_product(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s app.skus;
begin
  select * into s from app.skus where id = upper(trim(coalesce(p_args ->> 'productId', ''))) for update;
  if s.id is null then
    perform app.fail('NOT_FOUND', 'Product not found.');
  end if;
  if p_args ? 'points' then
    s.points := case when jsonb_typeof(p_args -> 'points') = 'null' then null
                     else app.arg_int(p_args, 'points', 0, 1000000) end;
  end if;
  if p_args ? 'mrp' then
    s.mrp := case when jsonb_typeof(p_args -> 'mrp') = 'null' then null
                  else app.arg_int(p_args, 'mrp', 0, 100000000) end;
  end if;
  if p_args ? 'earnsPoints' then
    s.earns_points := coalesce((p_args ->> 'earnsPoints')::boolean, true);
  end if;
  if p_args ? 'active' then
    s.active := coalesce((p_args ->> 'active')::boolean, true);
  end if;
  update app.skus set points = s.points, mrp = s.mrp, earns_points = s.earns_points, active = s.active
  where id = s.id;
  return app.product_json(s);
end $$;

-- QR label batches for printing (ADR-0010 §3).
create function app.op_admin_generate_qr_batch(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  return qr.issue_batch(upper(trim(coalesce(p_args ->> 'productId', ''))),
                        app.arg_int(p_args, 'count', 1, 2000)::integer,
                        coalesce(auth.jwt() ->> 'email', 'admin'));
end $$;

create function app.op_admin_get_qr_batch(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v jsonb := qr.batch_json(upper(trim(coalesce(p_args ->> 'batchId', ''))));
begin
  if v is null then
    perform app.fail('NOT_FOUND', 'Batch not found.');
  end if;
  return v;
end $$;

create function app.op_admin_void_qr_batch(p_user app.profiles, p_args jsonb) returns jsonb
language sql set search_path = '' as $$
  select qr.void_batch(coalesce(p_args ->> 'batchId', ''))
$$;

-- ================================================================ support

-- Anyone can report a problem, signed in or not; public.api limits how often. A photo needs
-- a signed-in user, because only they can upload to their own issues folder.
create function app.op_submit_issue(p_user app.profiles, p_args jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  t app.tickets;
begin
  t.category := app.arg_text(p_args, 'category', 60, false);
  if t.category is null then
    perform app.fail('VALIDATION', 'Choose what the problem is about.', '{"field":"category"}');
  end if;
  t.text := coalesce(app.arg_text(p_args, 'text', 1000, false), '');
  t.ref_id := app.arg_text(p_args, 'refId', 40, false);
  t.photo_path := app.arg_text(p_args, 'photoPath', 300, false);
  if t.photo_path is not null and (p_user.uid is null or t.photo_path not like 'issues/' || p_user.uid || '/%') then
    perform app.fail('VALIDATION', 'Upload the photo first.', '{"field":"photo"}');
  end if;
  t.id := app.unique_id('T-', 4, 'app.tickets', 'id');
  t.uid := p_user.uid;
  t.status := 'OPEN';
  t.created_at := app.clock();
  t.ip := case when p_user.uid is null then app.client_ip() end;
  insert into app.tickets select (t).*;
  return jsonb_build_object('ticketId', t.id);
end $$;
